// Domain & SSL (Admin → SEO → Domain & SSL).
// Certificates are issued and renewed automatically by the hosting (Render) or by Caddy (Let's Encrypt);
// the CMS checks them and controls the redirects Google cares about:
//   seo_force_https   — http:// → https:// (301)          (Render/Caddy already do it; harmless to keep on)
//   seo_main_host     — every other host name (www / onrender.com) → 301 to the BASE_URL host
//   seo_hsts          — Strict-Transport-Security header
const tls = require('tls');
const { getSettings } = require('../db');

const mainHost = () => { try { return new URL(process.env.BASE_URL).host.toLowerCase(); } catch { return ''; } };

function middleware(req, res, next) {
  const s = getSettings();
  if (req.path === '/healthz' || req.path.startsWith('/api/') || process.env.SEO_REDIRECTS_OFF) return next(); // env escape hatch
  const host = String(req.get('host') || '').toLowerCase();
  const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host);
  const proto = String(req.get('x-forwarded-proto') || req.protocol).split(',')[0].trim();
  const main = mainHost();
  if (!local && s.seo_main_host === '1' && main && host && host !== main && !require('./crm-host').is(host)) return res.redirect(301, `https://${main}${req.originalUrl}`);
  if (!local && s.seo_force_https === '1' && proto === 'http') return res.redirect(301, `https://${host}${req.originalUrl}`);
  if (!local && s.seo_hsts === '1' && proto === 'https') res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

// Certificate of a host: issuer, dates, names, valid?
function cert(host) {
  return new Promise(resolve => {
    const sock = tls.connect({ host, port: 443, servername: host, timeout: 8000 }, () => {
      const c = sock.getPeerCertificate();
      const out = { ok: sock.authorized, error: sock.authorized ? null : String(sock.authorizationError || ''),
        issuer: (c.issuer && (c.issuer.O || c.issuer.CN)) || '', subject: c.subject && c.subject.CN, names: String(c.subjectaltname || '').replace(/DNS:/g, ''),
        from: c.valid_from, to: c.valid_to, daysLeft: c.valid_to ? Math.floor((new Date(c.valid_to) - Date.now()) / 864e5) : null };
      sock.end(); resolve(out);
    });
    sock.on('error', e => resolve({ ok: false, error: e.code === 'ENOTFOUND' ? 'Domain does not resolve (DNS)' : e.message }));
    sock.on('timeout', () => { sock.destroy(); resolve({ ok: false, error: 'Timeout — the server does not answer on port 443' }); });
  });
}
async function head(url) {
  try {
    const r = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000) });
    return { status: r.status, location: r.headers.get('location') || '', hsts: r.headers.get('strict-transport-security') || '' };
  } catch (e) { return { error: e.cause && e.cause.code === 'ENOTFOUND' ? 'Domain does not resolve (DNS)' : (e.cause && e.cause.message) || e.message }; }
}
// Full check of the main domain + its www / non-www twin.
async function check(host) {
  host = String(host || mainHost()).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!host) return null;
  const twin = host.startsWith('www.') ? host.slice(4) : 'www.' + host;
  const [c, http, https, twinHttps] = await Promise.all([cert(host), head(`http://${host}/`), head(`https://${host}/`), head(`https://${twin}/`)]);
  const httpToHttps = http.status >= 300 && http.status < 400 && /^https:/i.test(http.location);
  const twinOk = twinHttps.error ? null : (twinHttps.status >= 300 && twinHttps.status < 400 && new URL(twinHttps.location, `https://${twin}`).host === host);
  return { host, twin, cert: c, http, https, twinHttps, httpToHttps, twinOk, at: new Date().toISOString() };
}

module.exports = { middleware, check, cert, mainHost };
