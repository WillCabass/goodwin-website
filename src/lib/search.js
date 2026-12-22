// Listing search used by public pages, the map API and the admin list.
const { db } = require('../db');
const { toInt, arr } = require('./util');

// Map search: "Draw area" sends ?poly=lat,lng;lat,lng;… (Zillow / Rightmove style). in_poly() is a SQLite function.
function parsePoly(v) {
  const pts = String(v || '').split(';').map(s => s.split(',').map(Number)).filter(p => p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
  return pts.length >= 3 && pts.length <= 200 ? pts : null;
}
const polyCache = new Map();
db.function('in_poly', { deterministic: true }, (lat, lng, poly) => {
  if (lat == null || lng == null) return 0;
  let pts = polyCache.get(poly);
  if (!pts) { pts = parsePoly(poly) || []; if (polyCache.size > 200) polyCache.clear(); polyCache.set(poly, pts); }
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [yi, xi] = pts[i], [yj, xj] = pts[j];
    if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? 1 : 0;
});

const PUBLIC_STATUSES = ['published', 'reserved'];

const SORTS = {
  new: 'COALESCE(l.published_at, l.created_at) DESC',
  closed: 'COALESCE(l.updated_at, l.created_at) DESC',
  price_asc: 'price_main ASC',
  price_desc: 'price_main DESC',
  size: 'l.area_sqm DESC',
};

// f: { deal, type[], area[], project, pmin, pmax, beds[], ownership[], view[], q, collection, pet, sort, page, per }
function buildWhere(f, opts = {}) {
  const where = [];
  const p = {};
  if (opts.gone) where.push(`l.status IN ('sold','rented')`); // /sold archive
  else if (!opts.admin) where.push(`l.status IN (${PUBLIC_STATUSES.map(s => `'${s}'`).join(',')})`);
  else if (f.status) { where.push('l.status = @status'); p.status = f.status; }

  if (f.deal === 'sale') where.push(`l.deal IN ('sale','both')`);
  if (f.deal === 'rent') where.push(`l.deal IN ('rent','both')`);

  const types = arr(f.type).filter(Boolean);
  if (types.length) { where.push(`l.type IN (${types.map((_, i) => '@type' + i).join(',')})`); types.forEach((t, i) => p['type' + i] = t); }

  const areas = arr(f.area).filter(Boolean);
  if (areas.length) { where.push(`a.slug IN (${areas.map((_, i) => '@area' + i).join(',')})`); areas.forEach((t, i) => p['area' + i] = t); }

  if (f.project) { where.push('pr.slug = @project'); p.project = f.project; }
  if (f.agent) { where.push('l.agent_id = @agent'); p.agent = toInt(f.agent); }

  const priceCol = f.deal === 'rent' ? 'l.price_rent' : 'l.price_sale';
  const pmin = toInt(f.pmin), pmax = toInt(f.pmax);
  if (pmin) { where.push(`${priceCol} >= @pmin`); p.pmin = pmin; }
  if (pmax) { where.push(`${priceCol} <= @pmax`); p.pmax = pmax; }

  const beds = arr(f.beds).filter(v => v !== '' && v != null).map(Number);
  if (beds.length) {
    const parts = beds.map((b, i) => { p['beds' + i] = b; return b >= 4 ? `l.bedrooms >= @beds${i}` : `l.bedrooms = @beds${i}`; });
    where.push('(' + parts.join(' OR ') + ')');
  }
  const own = arr(f.ownership).filter(Boolean);
  if (own.length) { where.push(`l.ownership IN (${own.map((_, i) => '@own' + i).join(',')})`); own.forEach((t, i) => p['own' + i] = t); }
  const views = arr(f.view).filter(Boolean);
  if (views.length) { where.push(`l.view IN (${views.map((_, i) => '@view' + i).join(',')})`); views.forEach((t, i) => p['view' + i] = t); }
  const smin = toInt(f.smin);
  if (smin) { where.push('l.area_sqm >= @smin'); p.smin = smin; }
  if (f.pet) where.push('l.pet_friendly = 1');
  const poly = parsePoly(f.poly);
  if (poly) {
    const la = poly.map(p => p[0]), ln = poly.map(p => p[1]);
    Object.assign(p, { plat0: Math.min(...la), plat1: Math.max(...la), plng0: Math.min(...ln), plng1: Math.max(...ln), poly: poly.map(x => x.join(',')).join(';') });
    where.push('l.lat BETWEEN @plat0 AND @plat1 AND l.lng BETWEEN @plng0 AND @plng1 AND in_poly(l.lat, l.lng, @poly) = 1');
  }
  if (f.check === 'stale') { where.push(`l.status IN ('published','reserved') AND ` + require('./listing-extras').staleSql()); }
  if (f.verified) where.push(`l.verified_at IS NOT NULL AND ` + require('./listing-extras').staleSql().replace(/^\(/, '(NOT (').replace(/\)$/, '))'));

  if (f.q) {
    where.push(`(l.ref LIKE @q OR l.title_en LIKE @q OR l.title_ru LIKE @q OR pr.name LIKE @q OR a.name_en LIKE @q)`);
    p.q = '%' + String(f.q).trim() + '%';
  }

  switch (f.collection) {
    case 'hot': where.push('l.hot = 1'); break;
    case 'price-drop': where.push('l.price_old IS NOT NULL AND l.price_old > l.price_sale'); break;
    case 'high-yield': where.push('l.rental_yield >= 6'); break;
    case 'sea-view': where.push(`l.view = 'sea'`); break;
    case 'exclusive': where.push('l.exclusive = 1'); break;
    case 'under-3m': where.push(`l.price_sale <= 3000000 AND l.deal IN ('sale','both')`); break;
    case 'featured': where.push('l.featured = 1'); break;
  }
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', params: p, priceCol };
}

const BASE = `
  FROM listings l
  LEFT JOIN areas a ON a.id = l.area_id
  LEFT JOIN projects pr ON pr.id = l.project_id
`;
const COLS = `
  l.*, a.slug AS area_slug, a.name_en AS area_name_en, a.name_ru AS area_name_ru, a.name_th AS area_name_th,
  pr.slug AS project_slug, pr.name AS project_name,
  (SELECT file FROM listing_photos ph WHERE ph.listing_id = l.id ORDER BY sort, id LIMIT 1) AS cover,
  (SELECT COUNT(*) FROM listing_photos ph WHERE ph.listing_id = l.id) AS photo_count
`;

function search(f = {}, opts = {}) {
  const { sql, params, priceCol } = buildWhere(f, opts);
  const per = Math.min(toInt(f.per) || 24, opts.maxPer || 200);
  const page = Math.max(toInt(f.page) || 1, 1);
  const sortKey = SORTS[f.sort] ? f.sort : 'new';
  const order = (f.featuredFirst && sortKey === 'new' ? 'l.featured DESC, ' : '') + SORTS[sortKey];
  const total = db.prepare(`SELECT COUNT(*) AS n ${BASE} ${sql}`).get(params).n;
  const rows = db.prepare(`SELECT ${COLS}, COALESCE(${priceCol}, l.price_sale, l.price_rent) AS price_main ${BASE} ${sql} ORDER BY ${order} LIMIT ${per} OFFSET ${(page - 1) * per}`).all(params);
  return { rows, total, page, per, pages: Math.max(1, Math.ceil(total / per)), sort: sortKey };
}

// Collections shown in menus: only those that currently have listings (cached for a minute).
const COLLECTIONS = ['hot', 'price-drop', 'high-yield', 'sea-view', 'under-3m', 'exclusive'];
let liveCache = { at: 0, list: COLLECTIONS };
function liveCollections() {
  if (Date.now() - liveCache.at < 60 * 1000) return liveCache.list;
  const list = COLLECTIONS.filter(c => {
    const { sql, params } = buildWhere({ collection: c });
    return db.prepare(`SELECT 1 ${BASE} ${sql} LIMIT 1`).get(params);
  });
  liveCache = { at: Date.now(), list };
  return list;
}

function getListing(where, param) {
  return db.prepare(`SELECT ${COLS} ${BASE} WHERE ${where}`).get(param);
}

function marketStats() {
  return db.prepare(`
    SELECT a.slug, a.name_en, a.name_ru, a.name_th,
      SUM(CASE WHEN l.deal IN ('sale','both') THEN 1 ELSE 0 END) AS n_sale,
      SUM(CASE WHEN l.deal IN ('rent','both') THEN 1 ELSE 0 END) AS n_rent,
      GROUP_CONCAT(CASE WHEN l.deal IN ('sale','both') THEN l.price_sale END) AS sale_prices,
      GROUP_CONCAT(CASE WHEN l.deal IN ('rent','both') THEN l.price_rent END) AS rent_prices,
      AVG(l.rental_yield) AS avg_yield
    FROM areas a LEFT JOIN listings l ON l.area_id = a.id AND l.status IN ('published','reserved')
    GROUP BY a.id ORDER BY a.sort, a.name_en
  `).all().map(r => ({
    ...r,
    median_sale: median(r.sale_prices), median_rent: median(r.rent_prices),
  }));
}
function median(csv) {
  if (!csv) return null;
  const a = String(csv).split(',').map(Number).filter(Boolean).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
}

module.exports = { parsePoly, search, getListing, liveCollections, marketStats, buildWhere, BASE, COLS };
