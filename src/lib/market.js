// Market data for areas and projects (Property Finder / Bayut style "price trends").
// Built only from the listings on this site: median sale price per m², median rent, gross rental yield
// (median rent × 12 ÷ median sale price for the same kind of units) and the number of listings.
// A snapshot is saved once a day (table market_snapshots), so the trend chart grows month by month.
const { db, getSettings } = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS market_snapshots (
  day TEXT NOT NULL, scope TEXT NOT NULL, ref INTEGER NOT NULL,
  ppsqm INTEGER, rent INTEGER, rent_ppsqm REAL, yield REAL, n_sale INTEGER, n_rent INTEGER,
  PRIMARY KEY (day, scope, ref)
);
`);
// projects: foreign quota note shown on the project page
{
  const cols = db.prepare('PRAGMA table_info(projects)').all().map(c => c.name);
  if (!cols.includes('foreign_quota')) db.exec('ALTER TABLE projects ADD COLUMN foreign_quota TEXT');
}
db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('market_on', '1')`).run();
db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('sold_show_price', '1')`).run();

function median(a) {
  a = a.filter(x => x > 0).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
const LIVE = `status IN ('published','reserved') AND type <> 'land'`;
function rowsFor(scope, ref) {
  const where = scope === 'area' ? 'area_id=?' : scope === 'project' ? 'project_id=?' : '1=1';
  return db.prepare(`SELECT deal, price_sale, price_rent, area_sqm FROM listings WHERE ${LIVE} AND ${where}`).all(...(scope === 'all' ? [] : [ref]));
}
function compute(scope, ref) {
  const rows = rowsFor(scope, ref);
  const sale = rows.filter(r => ['sale', 'both'].includes(r.deal) && r.price_sale);
  const rent = rows.filter(r => ['rent', 'both'].includes(r.deal) && r.price_rent);
  const ppsqm = median(sale.filter(r => r.area_sqm > 10).map(r => r.price_sale / r.area_sqm));
  const rentPpsqm = median(rent.filter(r => r.area_sqm > 10).map(r => r.price_rent / r.area_sqm));
  // yield only when both sides have enough units to compare
  const nS = sale.filter(r => r.area_sqm > 10).length, nR = rent.filter(r => r.area_sqm > 10).length;
  const yld = ppsqm && rentPpsqm && nS >= 2 && nR >= 2 ? Math.round(rentPpsqm * 12 / ppsqm * 1000) / 10 : null;
  return {
    ppsqm: ppsqm ? Math.round(ppsqm) : null, rent: median(rent.map(r => r.price_rent)), rent_ppsqm: rentPpsqm,
    yield: yld && yld > 0.5 && yld < 25 ? yld : null, n_sale: sale.length, n_rent: rent.length,
  };
}

// ---------- daily snapshot ----------
const today = () => new Date().toISOString().slice(0, 10);
function snapshot(force = false) {
  const day = today();
  if (!force && db.prepare('SELECT 1 FROM market_snapshots WHERE day=? LIMIT 1').get(day)) return 0;
  const ins = db.prepare(`INSERT OR REPLACE INTO market_snapshots (day,scope,ref,ppsqm,rent,rent_ppsqm,yield,n_sale,n_rent) VALUES (@day,@scope,@ref,@ppsqm,@rent,@rent_ppsqm,@yield,@n_sale,@n_rent)`);
  let n = 0;
  db.transaction(() => {
    const put = (scope, ref) => { const c = compute(scope, ref); if (c.n_sale || c.n_rent) { ins.run({ day, scope, ref, ...c }); n++; } };
    put('all', 0);
    for (const a of db.prepare('SELECT id FROM areas').all()) put('area', a.id);
    for (const p of db.prepare(`SELECT DISTINCT project_id id FROM listings WHERE project_id IS NOT NULL AND ${LIVE}`).all()) put('project', p.id);
  })();
  cache.clear();
  return n;
}
// monthly series: the last snapshot of every month, oldest first (max 24 points)
function series(scope, ref) {
  return db.prepare(`SELECT substr(day,1,7) m, ppsqm, rent, yield FROM market_snapshots s
    WHERE scope=? AND ref=? AND day = (SELECT MAX(day) FROM market_snapshots x WHERE x.scope=s.scope AND x.ref=s.ref AND substr(x.day,1,7)=substr(s.day,1,7))
    ORDER BY day DESC LIMIT 24`).all(scope, ref).reverse();
}

// ---------- for pages ----------
const cache = new Map();
function stats(scope, ref) {
  const k = scope + ':' + ref, hit = cache.get(k);
  if (hit && hit.at > Date.now() - 10 * 60e3) return hit.v;
  const now = compute(scope, ref);
  const ser = series(scope, ref);
  let change = null;
  if (ser.length >= 2 && ser[0].ppsqm && now.ppsqm) change = { pct: Math.round((now.ppsqm / ser[0].ppsqm - 1) * 1000) / 10, since: ser[0].m };
  const v = (now.n_sale || now.n_rent) ? { ...now, series: ser, change } : null;
  cache.set(k, { at: Date.now(), v });
  return v;
}
// city-wide numbers to compare with
function cityStats() { return stats('all', 0); }

// SVG polyline points for a tiny chart (width w, height h) from a series of numbers
function spark(values, w = 280, h = 64) {
  const v = values.filter(x => x > 0);
  if (v.length < 2) return null;
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  return v.map((x, i) => `${Math.round(i / (v.length - 1) * w)},${Math.round(h - 6 - (x - min) / span * (h - 12))}`).join(' ');
}

let timer;
function start() {
  if (timer) return;
  const run = () => { try { snapshot(); } catch (e) { console.warn('[market] ' + e.message); } };
  setTimeout(run, 30e3).unref?.();
  timer = setInterval(run, 3 * 3600e3); timer.unref?.();
}

module.exports = { compute, snapshot, series, stats, cityStats, spark, start, median };
