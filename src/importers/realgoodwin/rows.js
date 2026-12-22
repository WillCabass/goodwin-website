// realgoodwin.com item (from scrape.js) → row for the CMS tables. Shared by the one-off import
// (src/import-realgoodwin.js) and the daily sync (src/lib/rg-sync.js), so both write the same values.
const { slugify } = require('../../lib/util');
const { projectName, developerName, listingTitle } = require('../../lib/names');
const { classifyArea } = require('./areas');
const { htmlToText, mapListingFeatures, mapProjectFeatures } = require('./map');

const TYPE = { Condo: 'condo', House: 'house', Villa: 'villa', Townhouse: 'townhouse', Commercial: 'commercial', Land: 'land' };
const STAGE = { COMPLETED: 'ready', UNDER_CONSTRUCTION: 'under_construction', OFF_PLAN: 'off_plan', PRE_LAUNCH: 'off_plan' };
const PHOTO_QUERY = '?w=1920&q=90'; // Nestopa image proxy: largest size it serves
const toSqlDate = s => (s ? s.replace('T', ' ').replace(/\.\d+Z$|Z$/, '') : null);
const lastSeg = u => decodeURIComponent(String(u).split('/').pop());

// ctx: { areaId: {slug: id}, projectId: (sourceId) => local id | null, projectName: (sourceId) => name | null }
function listingRow(s, ctx) {
  const deal = s.for_sale && s.for_rent ? 'both' : s.for_rent ? 'rent' : 'sale';
  const status = s.not_available ? (deal === 'rent' ? 'rented' : 'sold') : 'published';
  const f = mapListingFeatures(s.features);
  const area = classifyArea(s);
  const slug = s.old_url ? lastSeg(s.old_url) : `${slugify(s.title.en)}-${s.source_id}`;
  const project = s.project_id && ctx.projectName ? ctx.projectName(s.project_id) : null; // replaces junk titles ("removed")
  const descEn = htmlToText(s.description_html.en);
  const notes = [`Imported from realgoodwin.com #${s.source_id}`, `Old location: ${s.location.map(l => l.name).join(', ')}`];
  if (s.address) notes.push(`Address: ${s.address}`);
  if (s.unit_number) notes.push(`Unit: ${s.unit_number}`);
  if (s.price_short_term) notes.push(`Short-term price: ${s.price_short_term}`);
  if (s.condition) notes.push(`Condition: ${s.condition}`);
  if (s.garages) notes.push(`Garages: ${s.garages}`);
  if (f.unmapped.length) notes.push(`Other features: ${f.unmapped.join(', ')}`);
  return {
    area,
    photos: s.photos.map(p => p.url + PHOTO_QUERY),
    row: {
      ref: s.ref || `RG${s.source_id}`, slug, deal, type: TYPE[s.type] || 'condo', status,
      title_en: listingTitle(s.title.en, project) || `${s.type || 'Property'} in Pattaya`, title_ru: s.title.ru && s.title.ru !== s.title.en ? listingTitle(s.title.ru, project) : null,
      description_en: descEn, description_ru: htmlToText(s.description_html.ru),
      price_sale: s.price_sale || null, price_rent: s.price_rent || null,
      bedrooms: s.bedrooms ?? 0, bathrooms: s.bathrooms ?? 1,
      area_sqm: s.interior_sqm || null, land_sqm: s.land_sqm || null,
      floor: /^\d+$/.test(String(s.floor || '')) ? Number(s.floor) : null,
      ownership: s.ownership === 'LEASEHOLD' ? 'leasehold' : s.quota === 'THAI' ? 'thai' : 'foreign',
      view: f.view, amenities: JSON.stringify(f.amenities),
      area_id: ctx.areaId[area] || null,
      project_id: s.project_id ? ctx.projectId(s.project_id) : null,
      lat: s.lat, lng: s.lng, featured: s.featured ? 1 : 0,
      meta_description: descEn ? descEn.replace(/\s+/g, ' ').slice(0, 160) : null,
      internal_note: notes.join('\n'),
      created_at: toSqlDate(s.created_at), updated_at: toSqlDate(s.updated_at), published_at: toSqlDate(s.created_at),
    },
  };
}

function projectRow(p, ctx) {
  const slug = p.old_url ? lastSeg(p.old_url) : `${slugify(p.name)}-${p.source_id}`;
  return {
    photos: p.photos.map(u => u + PHOTO_QUERY),
    row: {
      slug, name: projectName(p.name) || slug, area_id: ctx.areaId[classifyArea(p)] || null, developer: developerName(p.developer),
      stage: STAGE[p.completion_stage] || 'ready', completion_year: p.completion_year || null,
      floors: p.floors || null, units: p.units || null, price_from: p.price_from || null,
      facilities: JSON.stringify(mapProjectFeatures(p.features)),
      description_en: htmlToText(p.description_html.en), description_ru: htmlToText(p.description_html.ru),
      lat: p.lat, lng: p.lng, featured: p.featured ? 1 : 0,
    },
  };
}

module.exports = { listingRow, projectRow, PHOTO_QUERY, TYPE, STAGE, toSqlDate };
