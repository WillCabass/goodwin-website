// Visitor behaviour + site speed, collected on our own server (no cookies banner needed beyond a first-party id).
//
//   visitors      one row per browser (cookie gw_vid, 1 year): first/last seen, number of visits (30-min gap), linked lead
//   visit_events  visit | view (listing page) | fav | unfav | contact (WhatsApp/LINE/phone click) | lead
//   perf_hourly   requests per hour: count, total ms, slow (>2 s), server errors (5xx)
//
// Used by the dashboard (src/lib/dashboard.js): hot leads, "viewed but nobody writes", traffic and speed anomalies.
// Old events are deleted after 180 days. Bots and the CMS itself are not tracked.
const crypto = require('crypto');
const { db } = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS visitors (
  vid TEXT PRIMARY KEY,
  first_at TEXT DEFAULT (datetime('now')), last_at TEXT DEFAULT (datetime('now')),
  visits INTEGER NOT NULL DEFAULT 1, lead_id INTEGER
);
CREATE TABLE IF NOT EXISTS visit_events (
  id INTEGER PRIMARY KEY,
  vid TEXT NOT NULL, type TEXT NOT NULL, listing_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_visit_events_vid ON visit_events(vid, created_at);
CREATE INDEX IF NOT EXISTS ix_visit_events_listing ON visit_events(listing_id, created_at);
CREATE INDEX IF NOT EXISTS ix_visit_events_type ON visit_events(type, created_at);
CREATE TABLE IF NOT EXISTS perf_hourly (
  hour TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, ms INTEGER NOT NULL DEFAULT 0,
  slow INTEGER NOT NULL DEFAULT 0, err INTEGER NOT NULL DEFAULT 0
);
`);
{
  const cols = db.prepare('PRAGMA table_info(leads)').all().map(c => c.name);
  if (!cols.includes('visitor_id')) db.exec('ALTER TABLE leads ADD COLUMN visitor_id TEXT');
}

const COOKIE = 'gw_vid';
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|node-fetch|axios|lighthouse|headless|monitor|uptime/i;
const SKIP = /^\/(admin|api|media|feeds|uploads|vendor|mcp|healthz|css|js|img|fonts|favicon|robots|sitemap)/;
const isBot = req => BOT.test(req.get('user-agent') || '') || !req.get('user-agent');

const ev = db.prepare('INSERT INTO visit_events (vid, type, listing_id) VALUES (?,?,?)');
const getV = db.prepare('SELECT vid, last_at FROM visitors WHERE vid=?');

// Public pages: give the browser an id and count visits
function middleware(req, res, next) {
  if (req.method !== 'GET' || SKIP.test(req.path) || /\.\w{2,5}$/.test(req.path) || isBot(req)) return next();
  let vid = req.cookies && req.cookies[COOKIE];
  if (!/^[\w-]{16,32}$/.test(vid || '')) {
    vid = crypto.randomBytes(12).toString('base64url');
    res.cookie(COOKIE, vid, { maxAge: 365 * 864e5, httpOnly: true, sameSite: 'lax' });
  }
  req.vid = vid;
  try {
    const v = getV.get(vid);
    if (!v) { db.prepare('INSERT INTO visitors (vid) VALUES (?)').run(vid); ev.run(vid, 'visit', null); }
    else if (Date.now() - Date.parse(v.last_at.replace(' ', 'T') + 'Z') > 30 * 60e3) {
      db.prepare(`UPDATE visitors SET visits=visits+1, last_at=datetime('now') WHERE vid=?`).run(vid); ev.run(vid, 'visit', null);
      require('./crm-tasks').onReturn(vid, v.last_at); // a client with a lead is back → Telegram to their agent
    } else db.prepare(`UPDATE visitors SET last_at=datetime('now') WHERE vid=?`).run(vid);
  } catch (e) { console.error('insights:', e.message); }
  next();
}

function record(vid, type, listingId = null) {
  if (!vid || !/^[\w-]{16,32}$/.test(vid)) return;
  try { ev.run(vid, type, Number(listingId) || null); } catch (e) { console.error('insights:', e.message); }
}
// listing page opened (called from routes/public.js)
const view = (req, listingId) => req.vid && record(req.vid, 'view', listingId);

// browser beacons: favourites and messenger clicks (POST /api/track)
const TYPES = new Set(['fav', 'unfav', 'contact']);
function beacon(req, res) {
  const b = req.body || {};
  if (!isBot(req) && TYPES.has(b.t)) record(req.cookies && req.cookies[COOKIE], b.t, b.id);
  res.status(204).end();
}

// a lead was sent from this browser
function linkLead(req, leadId) {
  const vid = req.cookies && req.cookies[COOKIE];
  if (!vid || !/^[\w-]{16,32}$/.test(vid)) return;
  try {
    db.prepare('UPDATE leads SET visitor_id=? WHERE id=?').run(vid, leadId);
    db.prepare('UPDATE visitors SET lead_id=COALESCE(lead_id, ?) WHERE vid=?').run(leadId, vid);
    record(vid, 'lead', db.prepare('SELECT listing_id FROM leads WHERE id=?').get(leadId)?.listing_id);
  } catch (e) { console.error('insights:', e.message); }
}

// ---------- site speed ----------
let bucket = null;
const flushStmt = db.prepare(`INSERT INTO perf_hourly (hour, n, ms, slow, err) VALUES (@hour,@n,@ms,@slow,@err)
  ON CONFLICT(hour) DO UPDATE SET n=n+@n, ms=ms+@ms, slow=slow+@slow, err=err+@err`);
function flush() {
  if (!bucket || !bucket.n) return;
  try { flushStmt.run(bucket); } catch (e) { console.error('insights perf:', e.message); }
  bucket = null;
}
function perf(req, res, next) {
  if (/^\/(uploads|css|js|img|fonts|vendor|healthz|media)\b/.test(req.path) || /\.\w{2,5}$/.test(req.path)) return next();
  const t0 = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const hour = new Date().toISOString().slice(0, 13).replace('T', ' ') + ':00';
    if (bucket && bucket.hour !== hour) flush();
    if (!bucket) bucket = { hour, n: 0, ms: 0, slow: 0, err: 0 };
    bucket.n++; bucket.ms += Math.round(ms); if (ms > 2000) bucket.slow++; if (res.statusCode >= 500) bucket.err++;
  });
  next();
}

function cleanup() {
  try {
    db.prepare(`DELETE FROM visit_events WHERE created_at < datetime('now','-180 days')`).run();
    db.prepare(`DELETE FROM perf_hourly WHERE hour < datetime('now','-60 days')`).run();
  } catch (e) { console.error('insights cleanup:', e.message); }
}
function start() {
  setInterval(flush, 60e3).unref();
  setInterval(cleanup, 6 * 3600e3).unref();
  cleanup();
}

module.exports = { middleware, perf, view, beacon, linkLead, record, flush, start, COOKIE };
