// Trust and price data on the listing page, borrowed from the big portals:
//   price history   every price change is kept by a DB trigger (admin, import, sync, MCP — any path),
//                   a sale price going down fills price_old, so the "Price drop" badge and collection work by themselves
//   verified        an agent confirms the listing is real and available (listings.verified_at); the badge shows
//                   for verify_days days (Bayut TruCheck / Property Finder "Verified")
//   fair price      price per m² against the median of the same project, or of the same area + type
//                   (Property Finder TruEstimate / Zestimate, but only from our own listings)
//   nearby          distance and travel time to beaches, malls, hospitals, airports (Rightmove / Realtor.com)
// Settings (Admin → Settings → Listing page): verify_days, fair_price_on, fair_badge_pct, price_drop_auto, nearby_on, poi_json.
const { db, getSettings } = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS listing_price_history (
  id INTEGER PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  price_sale INTEGER, price_rent INTEGER,
  changed_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_lph_listing ON listing_price_history(listing_id, changed_at);
CREATE TRIGGER IF NOT EXISTS trg_lph_ins AFTER INSERT ON listings BEGIN
  INSERT INTO listing_price_history (listing_id, price_sale, price_rent) VALUES (NEW.id, NEW.price_sale, NEW.price_rent);
END;
CREATE TRIGGER IF NOT EXISTS trg_lph_upd AFTER UPDATE OF price_sale, price_rent ON listings
  WHEN NEW.price_sale IS NOT OLD.price_sale OR NEW.price_rent IS NOT OLD.price_rent BEGIN
  INSERT INTO listing_price_history (listing_id, price_sale, price_rent) VALUES (NEW.id, NEW.price_sale, NEW.price_rent);
  UPDATE listings SET price_old = OLD.price_sale
    WHERE id = NEW.id AND NEW.price_sale > 0 AND OLD.price_sale > NEW.price_sale
      AND (price_old IS NULL OR price_old < OLD.price_sale)
      AND COALESCE((SELECT value FROM settings WHERE key = 'price_drop_auto'), '1') <> '0';
  UPDATE listings SET price_old = NULL WHERE id = NEW.id AND price_old IS NOT NULL AND NEW.price_sale >= price_old;
END;
`);
{
  const cols = db.prepare('PRAGMA table_info(listings)').all().map(c => c.name);
  if (!cols.includes('verified_at')) db.exec('ALTER TABLE listings ADD COLUMN verified_at TEXT');
  if (!cols.includes('verified_by')) db.exec('ALTER TABLE listings ADD COLUMN verified_by INTEGER');
}
// first run: one starting point per listing, dated when it went on the site
db.exec(`INSERT INTO listing_price_history (listing_id, price_sale, price_rent, changed_at)
  SELECT l.id, l.price_sale, l.price_rent, COALESCE(l.published_at, l.created_at, datetime('now')) FROM listings l
  WHERE NOT EXISTS (SELECT 1 FROM listing_price_history h WHERE h.listing_id = l.id)`);

for (const [k, v] of Object.entries({ verify_days: '30', fair_price_on: '1', fair_badge_pct: '10', fair_min_count: '3', price_drop_auto: '1', nearby_on: '1', poi_json: '' }))
  db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)').run(k, v);

// ---------- price history ----------
// Rows oldest → newest, only real changes of the price this listing shows (sale or rent).
function priceHistory(l) {
  const col = l.deal === 'rent' ? 'price_rent' : 'price_sale';
  const rows = db.prepare(`SELECT ${col} AS price, changed_at FROM listing_price_history WHERE listing_id=? ORDER BY datetime(changed_at), id`).all(l.id);
  const out = [];
  for (const r of rows) {
    if (!r.price) continue;
    const prev = out[out.length - 1];
    if (prev && prev.price === r.price) continue;
    out.push({ price: r.price, at: r.changed_at, pct: prev ? Math.round((r.price - prev.price) / prev.price * 1000) / 10 : null });
  }
  return out;
}

// ---------- verified ----------
function verified(l, S = getSettings()) {
  if (!l.verified_at) return null;
  const days = Math.max(1, parseInt(S.verify_days, 10) || 30);
  const age = (Date.now() - new Date(String(l.verified_at).replace(' ', 'T') + (/Z|[+-]\d\d:?\d\d$/.test(l.verified_at) ? '' : 'Z')).getTime()) / 864e5;
  return age <= days ? { at: l.verified_at, days: Math.floor(age) } : null;
}
function markVerified(id, userId) {
  db.prepare(`UPDATE listings SET verified_at = datetime('now'), verified_by = ? WHERE id = ?`).run(userId || null, id);
}
// listings that are on the site but were not checked within verify_days (Admin → Listings → "Needs check")
function staleSql(S = getSettings()) {
  const days = Math.max(1, parseInt(S.verify_days, 10) || 30);
  return `(l.verified_at IS NULL OR datetime(l.verified_at) < datetime('now', '-${days} days'))`;
}

// ---------- fair price ----------
let fairCache = { at: 0, project: new Map(), area: new Map() };
function median(a) {
  if (!a.length) return null;
  a.sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function buildFair() {
  if (Date.now() - fairCache.at < 10 * 60 * 1000) return fairCache;
  const rows = db.prepare(`SELECT project_id, area_id, type, price_sale, area_sqm FROM listings
    WHERE status IN ('published','reserved','sold') AND deal IN ('sale','both') AND type <> 'land' AND price_sale > 0 AND area_sqm >= 15`).all();
  const g = (map, key, v) => { if (!map.has(key)) map.set(key, []); map.get(key).push(v); };
  const P = new Map(), A = new Map();
  for (const r of rows) {
    const v = r.price_sale / r.area_sqm;
    if (r.project_id) g(P, r.project_id, v);
    if (r.area_id) g(A, r.area_id + ':' + r.type, v);
  }
  const fin = m => new Map([...m].map(([k, a]) => [k, { median: Math.round(median(a)), n: a.length }]));
  fairCache = { at: Date.now(), project: fin(P), area: fin(A) };
  return fairCache;
}
// → { ppsqm, median, n, pct (negative = cheaper), basis: 'project'|'area' } or null
function fairPrice(l, S = getSettings()) {
  if (S.fair_price_on === '0' || l.deal === 'rent' || l.type === 'land' || !l.price_sale || !l.area_sqm || l.area_sqm < 15) return null;
  const minN = Math.max(2, parseInt(S.fair_min_count, 10) || 3);
  const c = buildFair();
  let basis = 'project', m = l.project_id ? c.project.get(l.project_id) : null;
  if (!m || m.n < minN) { basis = 'area'; m = l.area_id ? c.area.get(l.area_id + ':' + l.type) : null; }
  if (!m || m.n < minN + (basis === 'area' ? 2 : 0)) return null;
  const ppsqm = Math.round(l.price_sale / l.area_sqm);
  return { ppsqm, median: m.median, n: m.n, pct: Math.round((ppsqm - m.median) / m.median * 100), basis };
}
// card badge "Good price": at least fair_badge_pct % below the median
function goodPrice(l, S = getSettings()) {
  const f = fairPrice(l, S);
  const pct = Math.max(1, parseInt(S.fair_badge_pct, 10) || 10);
  return f && f.pct <= -pct ? f : null;
}

// ---------- nearby ----------
const CAT_ICON = { beach: '🏖', mall: '🛍', hospital: '🏥', school: '🎓', airport: '✈', nightlife: '🌃', market: '🛒', transport: '🚌' };
function poiList(S = getSettings()) {
  if (S.poi_json && S.poi_json.trim()) {
    try { const a = JSON.parse(S.poi_json); if (Array.isArray(a)) return a.filter(p => p && p.lat && p.lng && (p.name_en || p.name)); } catch { /* fall back to defaults */ }
  }
  return require('../content/poi');
}
function km(a, b, c, d) {
  const R = 6371, r = x => x * Math.PI / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// nearest place of every category (+ every airport), with straight-line km and rough walk / drive minutes
function nearby(l, S = getSettings()) {
  if (S.nearby_on === '0' || !l.lat || !l.lng) return [];
  const all = poiList(S).map(p => {
    const dist = km(+l.lat, +l.lng, +p.lat, +p.lng);
    const road = dist * 1.3;
    const drive = Math.max(2, Math.round(road / (road > 25 ? 70 : 28) * 60 + (road > 25 ? 0 : 3)));
    return { ...p, cat: p.cat || 'other', icon: CAT_ICON[p.cat] || '📍', km: Math.round(dist * 10) / 10, walk: road <= 2 ? Math.max(1, Math.round(road / 4.8 * 60)) : null, drive };
  }).sort((a, b) => a.km - b.km);
  const seen = new Set(), out = [];
  for (const p of all) {
    if (p.cat === 'airport' || !seen.has(p.cat)) { out.push(p); seen.add(p.cat); }
  }
  return out.sort((a, b) => (a.cat === 'airport') - (b.cat === 'airport') || a.km - b.km).slice(0, 10);
}

module.exports = { priceHistory, verified, markVerified, staleSql, fairPrice, goodPrice, nearby, poiList, CAT_ICON };
