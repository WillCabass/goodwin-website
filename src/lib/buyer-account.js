// Buyer accounts on the public site (Zillow / Rightmove "My account"):
//   sign in with Google (same Google app as the CMS, same callback URL) or a one-time email link (needs SMTP)
//   favourites are kept on the server and merged with the browser's list, so they follow the buyer to the phone
//   saved searches and price-drop alerts made with the same email show up on /account
//   recently viewed = this browser's listing views (first-party visitor id from src/lib/insights.js)
// The first sign-in creates a CRM lead (kind "account") so an agent sees who registered.
// Login lives in a signed cookie (gw_b, 180 days), not in the session, so it survives deploys.
const crypto = require('crypto');
const { db, getSettings } = require('../db');
const { esc } = require('./util');

db.exec(`
CREATE TABLE IF NOT EXISTS buyers (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT, phone TEXT, photo TEXT, lang TEXT DEFAULT 'en',
  provider TEXT, lead_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')), last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS buyer_favs (
  buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (buyer_id, listing_id)
);
CREATE TABLE IF NOT EXISTS buyer_vids (
  buyer_id INTEGER NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  vid TEXT NOT NULL,
  PRIMARY KEY (buyer_id, vid)
);
CREATE TABLE IF NOT EXISTS buyer_links (
  token TEXT PRIMARY KEY, email TEXT NOT NULL, lang TEXT, back TEXT,
  created_at TEXT DEFAULT (datetime('now')), used INTEGER DEFAULT 0
);
`);
db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES ('buyer_accounts','1')`).run();
// public agent profile (/agents/<ref_code>): short bio and job title per language, on/off per person
{
  const u = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  for (const [c, t] of [['bio_en', 'TEXT'], ['bio_ru', 'TEXT'], ['title_en', 'TEXT'], ['title_ru', 'TEXT'], ['public_profile', 'INTEGER DEFAULT 1']]) if (!u.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${t}`);
}

const SECRET = () => process.env.SESSION_SECRET || getSettings().mcp_token || 'change-me-in-production';
const COOKIE = 'gw_b';
const sign = id => `${id}.${crypto.createHmac('sha256', SECRET()).update('buyer:' + id).digest('base64url').slice(0, 32)}`;

function current(req) {
  const v = req.cookies && req.cookies[COOKIE];
  if (!v) return null;
  const id = parseInt(String(v).split('.')[0], 10);
  if (!id || sign(id) !== v) return null;
  return db.prepare('SELECT * FROM buyers WHERE id=?').get(id) || null;
}
function setCookie(res, id) {
  res.cookie(COOKIE, sign(id), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 180 * 864e5 });
}
function logout(res) { res.clearCookie(COOKIE); }

function enabled(s = getSettings()) { return s.buyer_accounts !== '0'; }
function methods(s = getSettings()) {
  const google = require('./oauth').provider('google', s);
  return { google: !!(google && google.enabled), email: !!(s.smtp_host && s.smtp_from) };
}

// find or create; first time → CRM lead
function upsert({ email, name, photo, provider, lang }, req) {
  email = String(email || '').toLowerCase().trim();
  let b = db.prepare('SELECT * FROM buyers WHERE email=?').get(email);
  if (!b) {
    const id = db.prepare('INSERT INTO buyers (email, name, photo, provider, lang) VALUES (?,?,?,?,?)').run(email, name || null, photo || null, provider || null, lang === 'ru' ? 'ru' : 'en').lastInsertRowid;
    b = db.prepare('SELECT * FROM buyers WHERE id=?').get(id);
    try {
      const info = db.prepare(`INSERT INTO leads (kind, name, email, message, page_url, lang, utm_source, utm_medium) VALUES ('account', ?, ?, ?, ?, ?, 'website', 'account')`)
        .run(name || email.split('@')[0], email, `Registered on the website (${provider || 'email'}).`, '/account', b.lang);
      const leadId = Number(info.lastInsertRowid);
      db.prepare('UPDATE buyers SET lead_id=? WHERE id=?').run(leadId, b.id);
      if (req) try { require('./insights').linkLead(req, leadId); } catch { /* no visitor id */ }
      require('./crm').onCreated(leadId, 'website').catch(() => {}).then(() => require('./notify').forwardLead(db.prepare('SELECT * FROM leads WHERE id=?').get(leadId))).catch(() => {});
    } catch (e) { console.warn('[account] lead: ' + e.message); }
  } else if ((!b.name && name) || (!b.photo && photo)) {
    db.prepare('UPDATE buyers SET name=COALESCE(name, ?), photo=COALESCE(photo, ?) WHERE id=?').run(name || null, photo || null, b.id);
  }
  db.prepare(`UPDATE buyers SET last_login_at=datetime('now') WHERE id=?`).run(b.id);
  if (req && req.cookies && req.cookies.gw_vid) db.prepare('INSERT OR IGNORE INTO buyer_vids (buyer_id, vid) VALUES (?,?)').run(b.id, String(req.cookies.gw_vid).slice(0, 64));
  return b;
}

// ---------- email link ----------
async function sendLink(email, lang, baseUrl, back) {
  email = String(email || '').toLowerCase().trim().slice(0, 120);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw Object.assign(new Error(lang === 'ru' ? 'Проверьте email' : 'Please check the email'), { status: 400 });
  const recent = db.prepare(`SELECT COUNT(*) n FROM buyer_links WHERE email=? AND created_at > datetime('now','-1 hour')`).get(email).n;
  if (recent >= 5) throw Object.assign(new Error(lang === 'ru' ? 'Слишком много попыток, попробуйте через час' : 'Too many attempts, try again in an hour'), { status: 429 });
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO buyer_links (token, email, lang, back) VALUES (?,?,?,?)').run(token, email, lang, back || null);
  const { transport, from, s } = require('./alerts').mailer();
  const R = lang === 'ru';
  const url = `${baseUrl.replace(/\/$/, '')}${R ? '/ru' : ''}/account/login/${token}`;
  await transport.sendMail({
    from, to: email, subject: R ? `Вход на сайт ${s.company_name}` : `Sign in to ${s.company_name}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0F1D24;max-width:520px">
<p>${R ? 'Нажмите кнопку, чтобы войти. Ссылка действует 30 минут.' : 'Press the button to sign in. The link works for 30 minutes.'}</p>
<p><a href="${esc(url)}" style="display:inline-block;background:#E2643F;color:#fff;padding:12px 22px;border-radius:24px;text-decoration:none;font-weight:bold">${R ? 'Войти' : 'Sign in'}</a></p>
<p style="color:#5B6B70;font-size:13px">${R ? 'Если вы не запрашивали вход, просто удалите это письмо.' : 'If you did not ask to sign in, just delete this email.'}</p>
<p style="color:#5B6B70;font-size:13px">${esc(s.company_name)} · ${esc(s.phone || '')}</p></div>`,
  });
}
function useLink(token) {
  const r = db.prepare(`SELECT * FROM buyer_links WHERE token=? AND used=0 AND created_at > datetime('now','-30 minutes')`).get(String(token || ''));
  if (!r) return null;
  db.prepare('UPDATE buyer_links SET used=1 WHERE token=?').run(r.token);
  db.prepare(`DELETE FROM buyer_links WHERE created_at < datetime('now','-2 days')`).run();
  return r;
}

// ---------- favourites ----------
function favIds(buyerId) {
  return db.prepare('SELECT listing_id FROM buyer_favs WHERE buyer_id=? ORDER BY created_at DESC').all(buyerId).map(r => r.listing_id);
}
function setFav(buyerId, listingId, on) {
  if (on) db.prepare('INSERT OR IGNORE INTO buyer_favs (buyer_id, listing_id) VALUES (?,?)').run(buyerId, listingId);
  else db.prepare('DELETE FROM buyer_favs WHERE buyer_id=? AND listing_id=?').run(buyerId, listingId);
}
// browser list + server list → union (browser order first), saved on the server
function mergeFavs(buyerId, ids) {
  const valid = db.prepare('SELECT id FROM listings WHERE id=?');
  for (const id of [].concat(ids || []).map(Number).filter(Boolean).slice(0, 200)) if (valid.get(id)) setFav(buyerId, id, true);
  return favIds(buyerId);
}

// ---------- account page data ----------
function overview(b) {
  const alerts = db.prepare(`SELECT id, token, label, url, channel, status, frequency, created_at FROM saved_searches WHERE email=? AND status IN ('pending','active','paused') ORDER BY id DESC`).all(b.email);
  const vids = db.prepare('SELECT vid FROM buyer_vids WHERE buyer_id=?').all(b.id).map(r => r.vid);
  let viewed = [];
  if (vids.length) {
    viewed = db.prepare(`SELECT listing_id, MAX(created_at) at FROM visit_events WHERE type='view' AND listing_id IS NOT NULL AND vid IN (${vids.map(() => '?').join(',')})
      GROUP BY listing_id ORDER BY at DESC LIMIT 12`).all(...vids).map(r => r.listing_id);
  }
  return { favs: favIds(b.id), alerts, viewed };
}

module.exports = { current, setCookie, logout, enabled, methods, upsert, sendLink, useLink, favIds, setFav, mergeFavs, overview };
