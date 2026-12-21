// Collects every listing and project from realgoodwin.com (Nestopa / Next.js) into one JSON file,
// plus the list of old URLs for 301 redirects. Reads only public pages and sitemaps.
//
// Usage: node src/importers/realgoodwin/scrape.js [--out data/import/realgoodwin.json] [--delay 400]
// Then:  node src/import-realgoodwin.js  (writes into the CMS database)
// In code: require('./scrape').scrape({ delay, log }) → same object as the JSON file (used by the daily sync).
const fs = require('fs');
const path = require('path');
const { parse, resolve, findWithKey } = require('./rsc');

const BASE = 'https://realgoodwin.com';
let DELAY = 400;
let progress = (msg) => process.stdout.write(msg);
const UA = 'Mozilla/5.0 (compatible; GoodwinMigration/1.0; +https://realgoodwin.com)';

const sleep = ms => new Promise(r => setTimeout(r, ms));
let requests = 0;
async function get(url, tries = 4) {
  for (let a = 1; ; a++) {
    try {
      await sleep(DELAY);
      requests++;
      const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en' }, signal: AbortSignal.timeout(45000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) {
      if (a >= tries) throw new Error(`${url}: ${e.message}`);
      await sleep(1500 * a);
    }
  }
}

// ---------- sitemaps: old URLs (en/ru/th) for redirects ----------
async function sitemap(name) {
  const xml = await get(`${BASE}/seo/sitemap/${name}.xml`);
  const out = [];
  for (const block of (xml || '').split('<url>').slice(1)) {
    const loc = (block.match(/<loc>([^<]+)<\/loc>/) || [])[1];
    if (!loc) continue;
    const alt = {};
    for (const m of block.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)) alt[m[1]] = m[2];
    out.push({ loc, alt });
  }
  return out;
}
const idFromUrl = u => Number((decodeURIComponent(u).match(/-(\d+)\/?$/) || [])[1]) || null;

// ---------- paginated search pages ----------
async function crawlSearch(pathname, label) {
  const items = new Map();
  let config = null, total = null;
  for (let page = 1; page < 500; page++) {
    const html = await get(`${BASE}${pathname}${page > 1 ? `?page=${page}` : ''}`);
    if (!html) break;
    const rws = parse(html);
    let found = 0;
    for (const row of Object.values(rws)) {
      for (const holder of findWithKey(row, 'pageLoadResults')) {
        const res = resolve(holder, rws);
        config = config || res.searchConfig;
        total = res.pageLoadResults.totalCount;
        for (const it of res.pageLoadResults.results || []) { items.set(it.id, it); found++; }
      }
    }
    progress(`\r${label}: page ${page}, ${items.size}/${total ?? '?'}   `);
    if (!found || (total != null && items.size >= total)) break;
  }
  progress('\n');
  return { items, config, total };
}

const tr = (list, lang, field) => {
  const x = (list || []).find(t => t.language === lang);
  return x ? x[field] : null;
};
const locName = l => (l && l.LocationTranslation && l.LocationTranslation[0]) || null;

async function scrape(opts = {}) {
  if (opts.delay != null) DELAY = Number(opts.delay);
  if (opts.log) progress = opts.log;
  requests = 0;
  const started = Date.now();
  const [smProps, smProjects] = [await sitemap('properties'), await sitemap('projects')];
  progress(`sitemap: ${smProps.length} properties, ${smProjects.length} projects\n`);

  const sale = await crawlSearch('/for-sale/properties', 'for sale');
  const rent = await crawlSearch('/for-rent/properties', 'for rent');
  const proj = await crawlSearch('/projects', 'projects');

  // dictionaries
  const propertyTypes = {};
  for (const t of sale.config.propertyTypes || []) propertyTypes[t.propertyTypeId] = t.name;
  const features = {};
  for (const g of sale.config.categories || []) {
    const group = tr(g.PropertyFeatureGroupTranslations, 'en', 'value');
    for (const f of g.PropertyFeatures || []) features[f.id] = { name: tr(f.PropertyFeatureTranslations, 'en', 'value'), group };
  }
  const projectTypes = {};
  for (const t of proj.config.projectTypes || []) projectTypes[t.projectTypeId ?? t.id] = t.name;
  const projectFeatures = {};
  for (const g of proj.config.categories || []) {
    const group = tr(g.ProjectFeatureGroupTranslations || g.PropertyFeatureGroupTranslations, 'en', 'value');
    for (const f of g.ProjectFeatures || g.PropertyFeatures || []) projectFeatures[f.id] = { name: tr(f.ProjectFeatureTranslations || f.PropertyFeatureTranslations, 'en', 'value'), group };
  }

  const urlsById = new Map(smProps.map(u => [idFromUrl(u.loc), u]));
  const projUrlsById = new Map(smProjects.map(u => [idFromUrl(u.loc), u]));

  const all = new Map();
  for (const [id, it] of sale.items) all.set(id, { it, forSale: true, forRent: false });
  for (const [id, it] of rent.items) {
    const x = all.get(id);
    if (x) x.forRent = true; else all.set(id, { it, forSale: false, forRent: true });
  }

  const listings = [...all.values()].map(({ it, forSale, forRent }) => {
    const pct = it.PropertyContentTranslation || [];
    const url = urlsById.get(it.id);
    return {
      source_id: it.id,
      ref: it.reference,
      type: propertyTypes[it.propertyTypeId] || String(it.propertyTypeId),
      for_sale: forSale, for_rent: forRent,
      status: it.status, not_available: !!it.notAvailable, is_poa: !!it.isPoa, featured: !!it.featured,
      title: { en: tr(pct, 'en', 'title'), ru: tr(pct, 'ru', 'title'), th: tr(pct, 'th', 'title') },
      description_html: { en: tr(pct, 'en', 'description'), ru: tr(pct, 'ru', 'description'), th: tr(pct, 'th', 'description') },
      price_sale: it.priceSale, price_rent: it.priceRent, price_short_term: it.priceShortTerm,
      bedrooms: it.bedrooms, bathrooms: it.bathrooms, garages: it.garages,
      interior_sqm: it.interiorSize, land_sqm: it.landSize,
      floor: it.floor, unit_number: it.unitNumber,
      quota: it.quotaType, ownership: it.ownership, condition: it.condition,
      address: it.streetAddress, lat: it.gpsLat, lng: it.gpsLon,
      location: [it.Location1, it.Location2, it.Location3, it.Location4].map(locName).filter(Boolean).map(l => ({ name: l.name, slug: l.slug, full_slug: l.fullSlug })),
      project_id: it.projectId,
      features: (it.PropertyFeatures || []).map(f => (features[f.propertyFeatureId] || {}).name || String(f.propertyFeatureId)),
      photos: (it.PropertyMedia || []).filter(m => m.type === 'PHOTO').sort((a, b) => a.order - b.order)
        .map(m => ({ url: `https://sites-img.nestopa.com/img${m.filePath}`, label: m.label })),
      videos: (it.PropertyMedia || []).filter(m => m.type !== 'PHOTO').map(m => ({ type: m.type, path: m.filePath, name: m.name })),
      created_at: it.createdAt, updated_at: it.updatedAt,
      old_url: url ? url.loc : null, old_urls: url ? url.alt : {},
    };
  });

  const projects = [...proj.items.values()].map(p => {
    const t = p.ProjectContentTranslation || [];
    const url = projUrlsById.get(p.id);
    return {
      source_id: p.id,
      name: tr(t, 'en', 'title'), name_th: tr(t, 'th', 'title'),
      description_html: { en: tr(t, 'en', 'description'), ru: tr(t, 'ru', 'description'), th: tr(t, 'th', 'description') },
      type: projectTypes[p.projectTypeId] || p.projectTypeId,
      developer: p.developer, buildings: p.buildings, floors: p.floors, units: p.units,
      price_from: p.startPriceSale, completion_stage: p.completionStage, completion_year: p.completionYear,
      address: p.streetAddress, lat: p.gpsLat, lng: p.gpsLon, land_sqm: p.landSize,
      location: [p.Location1, p.Location2, p.Location3, p.Location4].map(locName).filter(Boolean).map(l => ({ name: l.name, slug: l.slug, full_slug: l.fullSlug })),
      features: (p.ProjectFeatures || []).map(f => (projectFeatures[f.projectFeatureId] || {}).name || String(f.projectFeatureId)),
      photos: (p.ProjectMedia || []).filter(m => m.type === 'PHOTO').sort((a, b) => a.order - b.order).map(m => `https://sites-img.nestopa.com/img${m.filePath}`),
      status: p.status, featured: !!p.featured,
      old_url: url ? url.loc : null, old_urls: url ? url.alt : {},
    };
  });

  // URLs that are in the sitemap but not in search results (e.g. sold / hidden) still need redirects.
  const seen = new Set(listings.map(l => l.source_id));
  const orphanProperties = smProps.filter(u => !seen.has(idFromUrl(u.loc))).map(u => ({ source_id: idFromUrl(u.loc), old_url: u.loc, old_urls: u.alt }));
  const seenP = new Set(projects.map(p => p.source_id));
  const orphanProjects = smProjects.filter(u => !seenP.has(idFromUrl(u.loc))).map(u => ({ source_id: idFromUrl(u.loc), old_url: u.loc, old_urls: u.alt }));

  // other indexable pages (search landings, blog, static) — for the redirect map
  const otherPages = [];
  for (const name of ['static-pages', 'property-search', 'blog-posts', 'blog-categories']) {
    for (const u of await sitemap(name)) otherPages.push({ sitemap: name, loc: u.loc, alt: u.alt });
  }

  const out = {
    source: BASE, scraped_at: new Date().toISOString(),
    counts: { listings: listings.length, for_sale: sale.total, for_rent: rent.total, projects: projects.length, orphan_properties: orphanProperties.length, orphan_projects: orphanProjects.length, other_pages: otherPages.length },
    dictionaries: { propertyTypes, features, projectTypes, projectFeatures },
    listings, projects, orphanProperties, orphanProjects, otherPages,
  };
  out.counts.requests = requests;
  out.counts.seconds = Math.round((Date.now() - started) / 1000);
  return out;
}

module.exports = { scrape };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
  const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data');
  const OUT = opt('out', path.join(DATA_DIR, 'import', 'realgoodwin.json'));
  scrape({ delay: Number(opt('delay', 400)) }).then(out => {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
    console.log(`done in ${out.counts.seconds}s, ${out.counts.requests} requests →`, OUT);
    console.log(out.counts);
  }).catch(e => { console.error(e); process.exit(1); });
}
