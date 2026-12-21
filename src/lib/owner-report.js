// Owner report: a private link the agent sends to the property owner — how their listing performs
// (views, saves, requests, viewings), its price history and how the price compares with the market.
const crypto = require('crypto');
const { db, getSettings } = require('../db');

const cols = db.prepare('PRAGMA table_info(listings)').all().map(c => c.name);
if (!cols.includes('owner_token')) db.exec('ALTER TABLE listings ADD COLUMN owner_token TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ix_listings_owner_token ON listings(owner_token)');

function link(id, reset = false) {
  const l = db.prepare('SELECT id, owner_token FROM listings WHERE id=?').get(id);
  if (!l) return null;
  if (l.owner_token && !reset) return l.owner_token;
  const t = crypto.randomBytes(12).toString('base64url');
  db.prepare('UPDATE listings SET owner_token=? WHERE id=?').run(t, id);
  return t;
}
function off(id) { db.prepare('UPDATE listings SET owner_token=NULL WHERE id=?').run(id); }

function report(token) {
  if (!/^[\w-]{12,40}$/.test(String(token || ''))) return null;
  const l = db.prepare(`SELECT l.*, a.name_en AS area_en, a.name_ru AS area_ru, p.name AS project_name, u.name AS agent_name, u.phone AS agent_phone, u.email AS agent_email,
      (SELECT file FROM listing_photos ph WHERE ph.listing_id=l.id ORDER BY sort, id LIMIT 1) AS photo
    FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN projects p ON p.id=l.project_id LEFT JOIN users u ON u.id=l.agent_id
    WHERE l.owner_token=?`).get(token);
  if (!l) return null;
  const ev = db.prepare(`SELECT type, COUNT(*) n, COUNT(DISTINCT vid) v FROM visit_events WHERE listing_id=? AND created_at >= datetime('now', ?) GROUP BY type`);
  const pack = since => Object.fromEntries(ev.all(l.id, since).map(r => [r.type, r]));
  const d30 = pack('-30 days'), d7 = pack('-7 days');
  // weekly unique viewers for the last 12 weeks
  const weekly = db.prepare(`SELECT strftime('%Y-%W', created_at) w, COUNT(DISTINCT vid) n FROM visit_events WHERE listing_id=? AND type='view' AND created_at >= datetime('now','-84 days') GROUP BY w ORDER BY w`).all(l.id);
  const leads = db.prepare(`SELECT COUNT(*) n, SUM(viewing_at IS NOT NULL) viewings, SUM(created_at >= datetime('now','-30 days')) n30,
      SUM(viewing_at IS NOT NULL AND viewing_at >= datetime('now','-30 days')) v30 FROM leads WHERE listing_id=? AND status <> 'spam'`).get(l.id);
  const upcoming = db.prepare(`SELECT viewing_at FROM leads WHERE listing_id=? AND viewing_at >= datetime('now') AND status <> 'spam' ORDER BY viewing_at LIMIT 5`).all(l.id);
  const X = require('./listing-extras');
  const history = X.priceHistory(l);
  const fair = X.fairPrice(l);
  const since = l.published_at || l.created_at;
  const days = since ? Math.max(0, Math.floor((Date.now() - new Date(String(since).replace(' ', 'T') + (/Z$/.test(since) ? '' : 'Z'))) / 864e5)) : null;
  // similar on the market now: same project, else same area + type, same deal and ±1 bedroom
  const sim = db.prepare(`SELECT COUNT(*) n, MIN(price_sale) min_sale, MAX(price_sale) max_sale, MIN(price_rent) min_rent, MAX(price_rent) max_rent FROM listings
    WHERE status='published' AND id <> @id AND type=@type AND ${l.project_id ? 'project_id=@project_id' : 'area_id=@area_id'} AND ABS(COALESCE(bedrooms,0) - COALESCE(@bedrooms,0)) <= 1`).get(l);
  const S = getSettings();
  return {
    l, days, history, fair, sim, upcoming,
    views30: d30.view ? d30.view.v : 0, views7: d7.view ? d7.view.v : 0, viewsAll: l.views || 0,
    favs30: Math.max(0, (d30.fav ? d30.fav.n : 0) - (d30.unfav ? d30.unfav.n : 0)), contacts30: d30.contact ? d30.contact.n : 0,
    leads, weekly, company: S.company_name || '', phone: S.phone || S.company_phone || '',
  };
}

module.exports = { link, off, report };
