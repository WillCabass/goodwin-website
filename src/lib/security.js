// Web security basics shared by the whole app: response headers, CSRF origin check, brute-force
// limiter for sign-in, session secret and a SQLite session store (logins survive restarts/deploys).
// Covered by test/security.test.js.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const session = require('express-session');

// ---------- headers ----------
// No CSP yet: the site injects third-party tags (GA/GTM, Meta, chat widgets) chosen in the admin,
// so a strict policy would break them. frame-ancestors still blocks clickjacking.
function headers(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "frame-ancestors 'self'",
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  });
  // admin and buyer account pages hold private data: never keep them in shared/back-forward caches
  if (/^\/(admin|crm|account|ru\/account|api\/account)(\/|$)/.test(req.path)) res.set('Cache-Control', 'no-store');
  next();
}

// ---------- CSRF ----------
// Session cookies are SameSite=Lax already; on top of that every state-changing request to the
// admin and buyer account must come from our own pages. Browsers always send Origin on POST
// (or at least Referer); requests with neither are non-browser clients, which carry no cookies
// of a victim. Token APIs (CRM, bots, MCP, Telegram/LINE webhooks) are outside these paths.
const GUARDED = /^\/(admin|crm|account|ru\/account|api\/account)(\/|$)/;
function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !GUARDED.test(req.path)) return next();
  const src = req.get('origin') || req.get('referer');
  if (!src || src === 'null') return src === 'null' ? deny(res) : next();
  let host;
  try { host = new URL(src).host; } catch { return deny(res); }
  const own = new Set([req.get('host'), req.get('x-forwarded-host')].filter(Boolean));
  if (process.env.BASE_URL) try { own.add(new URL(process.env.BASE_URL).host); } catch { /* ignore */ }
  return own.has(host) ? next() : deny(res);
}
function deny(res) { res.status(403).type('text/plain').send('Forbidden: request did not come from this site. Reload the page and try again.'); }

// ---------- brute force ----------
// Counts failed sign-ins (HTTP 401) per IP; after `max` failures in `windowMs` the IP gets 429
// for the rest of the window, even with the right password.
function loginLimiter({ max = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const fails = new Map();
  setInterval(() => { const now = Date.now(); for (const [ip, a] of fails) if (!a.some(t => now - t < windowMs)) fails.delete(ip); }, windowMs).unref();
  return (req, res, next) => {
    if (req.method !== 'POST') return next();
    const now = Date.now();
    const list = (fails.get(req.ip) || []).filter(t => now - t < windowMs);
    if (list.length >= max) {
      res.set('Retry-After', String(Math.ceil((windowMs - (now - list[0])) / 1000)));
      return res.status(429).type('text/plain').send('Too many sign-in attempts. Wait 15 minutes and try again.');
    }
    res.on('finish', () => { if (res.statusCode === 401) { list.push(Date.now()); fails.set(req.ip, list); } });
    next();
  };
}

// ---------- session ----------
// SESSION_SECRET from env; otherwise a random one kept next to the database (never the old
// hard-coded default, which would let anyone forge an admin session cookie).
function sessionSecret(dataDir) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(dataDir, '.session-secret');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch { /* create */ }
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  console.warn('SESSION_SECRET is not set: generated one in ' + f);
  return s;
}

// Sessions in SQLite: admins stay signed in across deploys, memory does not grow with bots.
class SqliteStore extends session.Store {
  constructor(db) {
    super();
    db.exec('CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expires INTEGER NOT NULL)');
    db.exec('CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires)');
    this.q = {
      get: db.prepare('SELECT sess FROM sessions WHERE sid=? AND expires>?'),
      set: db.prepare('INSERT INTO sessions (sid, sess, expires) VALUES (?,?,?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess, expires=excluded.expires'),
      del: db.prepare('DELETE FROM sessions WHERE sid=?'),
      touch: db.prepare('UPDATE sessions SET expires=? WHERE sid=?'),
      gc: db.prepare('DELETE FROM sessions WHERE expires<=?'),
    };
    this.q.gc.run(Date.now());
    setInterval(() => this.q.gc.run(Date.now()), 3600e3).unref();
  }
  exp(sess) { const e = sess && sess.cookie && sess.cookie.expires; return e ? new Date(e).getTime() : Date.now() + 864e5; }
  get(sid, cb) { try { const r = this.q.get.get(sid, Date.now()); cb(null, r ? JSON.parse(r.sess) : null); } catch (e) { cb(e); } }
  set(sid, sess, cb) { try { this.q.set.run(sid, JSON.stringify(sess), this.exp(sess)); cb && cb(null); } catch (e) { cb && cb(e); } }
  destroy(sid, cb) { try { this.q.del.run(sid); cb && cb(null); } catch (e) { cb && cb(e); } }
  touch(sid, sess, cb) { try { this.q.touch.run(this.exp(sess), sid); cb && cb(null); } catch (e) { cb && cb(e); } }
}

// ---------- errors ----------
// Body-parser errors keep their status (400 bad JSON, 413 too large); everything else is a 500
// with a short id that is also in the log, so a user's screenshot can be matched to the trace.
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  const status = Number(err.status || err.statusCode) >= 400 && Number(err.status || err.statusCode) < 600 ? Number(err.status || err.statusCode) : 500;
  const id = crypto.randomBytes(4).toString('hex');
  if (status >= 500) console.error(`[error ${id}] ${req.method} ${req.originalUrl}\n`, err);
  else console.warn(`[${status}] ${req.method} ${req.originalUrl}: ${err.message}`);
  if (res.headersSent) return next(err);
  const msg = status === 413 ? 'Request is too large' : status === 400 ? 'Bad request' : status >= 500 ? `Server error (ref ${id})` : 'Error';
  res.status(status);
  if (req.path.startsWith('/api/') || (req.get('accept') || '').includes('application/json')) return res.json({ ok: false, error: msg });
  res.type('text/plain').send(msg);
}

module.exports = { headers, sameOrigin, loginLimiter, sessionSecret, SqliteStore, errorHandler };
