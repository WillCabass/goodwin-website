// Listing feeds for ads and portals. All URLs contain a secret key: /feeds/<key>/<file>.
//   meta-home-listings.xml  Meta (Facebook/Instagram) catalogue, type "Home listings" — Advantage+ catalogue ads / dynamic retargeting
//   catalog.xml             universal product feed (RSS 2.0 + g: fields) — Meta "Products" catalogue, TikTok, Pinterest, Criteo, Merchant-style tools
//   google-real-estate.csv  Google Ads → Tools → Shared library → Business data → "Real estate" feed (dynamic remarketing, Display / PMax)
//   portal/<name>.xml       DDproperty, FazWaz, Hipflat, other portals — Kyero v3 XML with Thailand extras
// IDs everywhere = listing ref, the same id the site sends in pixel / GA4 events, so retargeting matches.
const M = require('./marketing');
const { getSettings } = require('../db');
const { DICT } = require('../i18n');
const { plain } = require('./seo');

const PATTAYA = { lat: 12.9236, lng: 100.8825 };
const x = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const tag = (name, v, attrs = '') => (v === null || v === undefined || v === '' ? '' : `<${name}${attrs}>${x(v)}</${name}>`);
const num = v => (v == null || v === '' ? '' : String(Math.round(Number(v) * 100) / 100));
const priceStr = (v, cur = 'THB') => (v ? `${Math.round(v)} ${cur}` : '');
const META_TYPE = { condo: 'condo', house: 'house', villa: 'house', townhouse: 'townhouse', land: 'land', commercial: 'other' };
const lang2 = l => (l === 'ru' ? 'ru' : 'en');

function ctx(req, lang = 'en') {
  const base = M.publicBase(req);
  const c = M.config();
  return { base, lang: lang2(lang), c, S: getSettings(), utm: c.utm };
}
function urlFor(l, k, source) {
  return M.listingUrl(l, k.lang, k.base, k.utm ? { source, medium: 'cpc', campaign: 'catalog' } : null);
}
const coords = l => ({ lat: l.lat || PATTAYA.lat, lng: l.lng || PATTAYA.lng });
const describe = (l, lang, max = 4900) => plain(M.descrOf(l, lang), max) || `${M.titleOf(l, lang)}. ${M.factsLine(l, lang)}.`;

// ---------- Meta: Home listings ----------
function metaHomeListings(req, { lang = 'en', deal = '' } = {}) {
  const k = ctx(req, lang);
  const rows = M.feedListings().filter(l => !deal || (deal === 'rent' ? M.isRent(l) : !M.isRent(l)));
  const items = rows.map(l => {
    const rent = M.isRent(l);
    const { lat, lng } = coords(l);
    const imgs = M.photosOf(l.id, 20).map(p => `<image><url>${x(M.photoJpg(k.base, p.id))}</url></image>`).join('');
    return `<listing>
${tag('home_listing_id', l.ref)}${tag('name', M.titleOf(l, k.lang))}
${tag('availability', l.status === 'reserved' ? 'sale_pending' : rent ? 'for_rent' : 'for_sale')}
${tag('description', describe(l, k.lang))}
<address format="simple"><component name="addr1">${x([l.project_name, M.areaName(l, 'en')].filter(Boolean).join(', '))}</component><component name="city">Pattaya</component><component name="region">Chon Buri</component><component name="country">Thailand</component><component name="postal_code">20150</component></address>
${tag('latitude', lat)}${tag('longitude', lng)}${tag('neighborhood', M.areaName(l, 'en'))}
${imgs}
${tag('listing_type', rent ? 'for_rent_by_agent' : 'for_sale_by_agent')}
${tag('num_beds', l.type === 'land' ? '' : l.bedrooms ?? 0)}${tag('num_baths', l.type === 'land' ? '' : Math.max(1, l.bathrooms || 1))}
${tag('price', priceStr(M.mainPrice(l)))}${tag('property_type', META_TYPE[l.type] || 'other')}
${tag('url', urlFor(l, k, 'facebook'))}${tag('year_built', l.project_year)}
${tag('area_size', l.area_sqm ? Math.round(l.area_sqm) : l.land_sqm ? Math.round(l.land_sqm) : '')}${l.area_sqm || l.land_sqm ? '<area_unit>sq_m</area_unit>' : ''}
</listing>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<listings>
<title>${x(k.S.company_name)} — listings (${k.lang.toUpperCase()})</title>
<link rel="self" href="${x(k.base + req.originalUrl)}"/>
${items.join('\n')}
</listings>
`;
}

// ---------- universal product feed (RSS 2.0 + g:) ----------
function productCatalog(req, { lang = 'en' } = {}) {
  const k = ctx(req, lang);
  const items = M.feedListings().map(l => {
    const rent = M.isRent(l);
    const ph = M.photosOf(l.id, 11);
    const price = M.mainPrice(l);
    const bucket = !price ? '' : rent ? (price < 20000 ? 'rent <20k' : price < 50000 ? 'rent 20-50k' : 'rent 50k+') : (price < 3e6 ? 'sale <3M' : price < 10e6 ? 'sale 3-10M' : 'sale 10M+');
    return `<item>
${tag('g:id', l.ref)}${tag('g:title', M.titleOf(l, k.lang).slice(0, 150))}
${tag('g:description', describe(l, k.lang, 4900))}
${tag('g:link', urlFor(l, k, 'catalog'))}
${ph[0] ? tag('g:image_link', M.photoJpg(k.base, ph[0].id)) : ''}${ph.slice(1).map(p => tag('g:additional_image_link', M.photoJpg(k.base, p.id))).join('')}
${tag('g:availability', 'in stock')}${tag('g:condition', l.project_year && l.project_year >= new Date().getFullYear() ? 'new' : 'used')}
${!rent && l.price_old > l.price_sale ? tag('g:price', priceStr(l.price_old)) + tag('g:sale_price', priceStr(l.price_sale)) : tag('g:price', priceStr(price))}
${tag('g:brand', k.S.company_name)}${tag('g:product_type', [M.typeName(l.type, 'en'), rent ? 'Rent' : 'Sale', M.areaName(l, 'en')].join(' > '))}
${tag('g:custom_label_0', rent ? 'rent' : 'sale')}${tag('g:custom_label_1', M.areaName(l, 'en'))}${tag('g:custom_label_2', l.type)}${tag('g:custom_label_3', bucket)}${tag('g:custom_label_4', l.exclusive ? 'exclusive' : l.featured ? 'featured' : '')}
</item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${x(k.S.company_name)}</title><link>${x(k.base)}</link><description>Property listings (${k.lang.toUpperCase()})</description>
${items.join('\n')}
</channel>
</rss>
`;
}
// ---------- Google Ads: Real estate business data feed (CSV) ----------
const csv = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function googleRealEstate(req, { lang = 'en' } = {}) {
  const k = ctx(req, lang);
  const R = k.lang === 'ru';
  const head = ['Listing ID', 'Listing name', 'Final URL', 'Image URL', 'City name', 'Description', 'Price', 'Formatted price', 'Property type', 'Listing type', 'Contextual keywords', 'Address', 'Similar Listing IDs'];
  const rows = M.feedListings();
  const out = [head.join(',')];
  for (const l of rows) {
    const rent = M.isRent(l);
    const ph = M.photosOf(l.id, 1)[0];
    const short = `${l.type === 'land' ? '' : l.bedrooms ? l.bedrooms + (R ? 'сп ' : 'BR ') : (R ? 'Студия ' : 'Studio ')}${M.typeName(l.type, k.lang)} ${M.areaName(l, k.lang)}`.trim();
    const similar = rows.filter(o => o.id !== l.id && o.type === l.type && o.area_id === l.area_id && M.isRent(o) === rent).slice(0, 5).map(o => o.ref).join(',');
    out.push([
      l.ref, short.slice(0, 25), urlFor(l, k, 'google'), ph ? M.photoJpg(k.base, ph.id) : '', 'Pattaya',
      (() => { const f = M.factsLine(l, k.lang).split(' · '); let o = ''; for (const part of f) { const n = o ? o + ' · ' + part : part; if (n.length > 25) break; o = n; } return o; })(), M.mainPrice(l) ? `${M.mainPrice(l)}.00 THB` : '', M.priceLabel(l, k.lang, k.S),
      M.typeName(l.type, k.lang), rent ? (R ? 'Аренда' : 'For rent') : (R ? 'Продажа' : 'For sale'),
      [M.typeName(l.type, 'en'), M.areaName(l, 'en'), rent ? 'rent' : 'for sale', 'Pattaya', l.project_name].filter(Boolean).join(';'),
      [l.project_name, M.areaName(l, 'en'), 'Pattaya, Chon Buri, Thailand'].filter(Boolean).join(', '), similar,
    ].map(csv).join(','));
  }
  return '\uFEFF' + out.join('\r\n') + '\r\n';
}

// ---------- portals: Kyero v3 XML + Thailand extras ----------
const KYERO_TYPE = { condo: 'apartment', house: 'house', villa: 'villa', townhouse: 'town house', land: 'land', commercial: 'commercial' };
function portalXml(req, name) {
  const k = ctx(req, 'en');
  const p = k.c.portals[name] || k.c.portals.generic;
  const rows = M.feedListings({ scope: p.scope || 'all' });
  const items = rows.map(l => {
    const rent = M.isRent(l);
    const { lat, lng } = coords(l);
    const am = (() => { try { return JSON.parse(l.amenities || '[]'); } catch { return []; } })();
    const imgs = M.photosOf(l.id, 30).map((ph, i) => `<image id="${i + 1}"><url>${x(M.photoJpg(k.base, ph.id))}</url></image>`).join('');
    const both = l.deal === 'both' && l.price_sale && l.price_rent;
    return `<property>
${tag('id', l.ref)}${tag('date', String(l.updated_at || l.created_at || '').replace('T', ' ').slice(0, 19))}${tag('ref', l.ref)}
${tag('price', M.mainPrice(l))}<currency>THB</currency>${tag('price_freq', rent ? 'month' : 'sale')}${both ? tag('rent_price', l.price_rent) : ''}
${tag('new_build', l.project_year && l.project_year >= new Date().getFullYear() ? 1 : 0)}${tag('type', KYERO_TYPE[l.type] || l.type)}
<town>Pattaya</town><province>Chon Buri</province><country>Thailand</country>${tag('location_detail', M.areaName(l, 'en'))}${tag('project', l.project_name)}
<location>${tag('latitude', lat)}${tag('longitude', lng)}</location>
${tag('beds', l.type === 'land' ? '' : l.bedrooms ?? 0)}${tag('baths', l.type === 'land' ? '' : l.bathrooms)}${tag('pool', am.includes('pool') || am.includes('private_pool') ? 1 : 0)}
<surface_area>${tag('built', l.area_sqm ? Math.round(l.area_sqm) : '')}${tag('plot', l.land_sqm ? Math.round(l.land_sqm) : '')}</surface_area>
${tag('floor', l.floor)}${tag('floors_total', l.floors_total)}${tag('ownership', l.ownership)}${tag('furnished', l.furnished)}${tag('view', l.view)}${tag('pet_friendly', l.pet_friendly ? 1 : 0)}
${tag('status', l.status === 'reserved' ? 'reserved' : 'available')}${tag('exclusive', l.exclusive ? 1 : 0)}
<title>${tag('en', M.titleOf(l, 'en'))}${l.title_ru ? tag('ru', l.title_ru) : ''}</title>
<url>${tag('en', M.listingUrl(l, 'en', k.base))}${tag('ru', M.listingUrl(l, 'ru', k.base))}</url>
<desc>${tag('en', describe(l, 'en', 20000))}${l.description_ru ? tag('ru', plain(l.description_ru, 20000)) : ''}</desc>
<features>${am.map(a => tag('feature', DICT.amenity?.[a]?.en || a)).join('')}</features>
<images>${imgs}</images>
${p.agent_id ? tag('agent_id', p.agent_id) : ''}<contact>${tag('name', l.agent_name || k.S.company_name)}${tag('phone', l.agent_phone || k.S.phone)}${tag('email', l.agent_email || k.S.email)}</contact>
</property>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<root>
<kyero><feed_version>3</feed_version></kyero>
<agent>${tag('name', k.S.company_name)}${tag('email', k.S.email)}${tag('tel', k.S.phone)}${tag('url', k.base)}${p.agent_id ? tag('id', p.agent_id) : ''}</agent>
${items.join('\n')}
</root>
`;
}

// sizes for the admin overview
function counts() {
  const all = M.feedListings();
  const c = M.config();
  return {
    all: all.length, sale: all.filter(l => !M.isRent(l)).length, rent: all.filter(l => M.isRent(l)).length,
    noPhoto: all.filter(l => !M.photosOf(l.id, 1).length).length,
    noCoords: all.filter(l => !l.lat || !l.lng).length,
    portals: Object.fromEntries(Object.keys(M.PORTALS).map(n => [n, M.feedListings({ scope: c.portals[n].scope }).length])),
  };
}

module.exports = { metaHomeListings, productCatalog, googleRealEstate, portalXml, counts };
