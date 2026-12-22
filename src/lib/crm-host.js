// CRM on its own sub-domain (e.g. crm.netrunners.dev), like a separate site.
//   CRM_HOST=crm.example.com   — the CRM host name (env). Any host name that starts with "crm." also counts.
// On the CRM host: "/" opens the CRM, sign-in pages and static files work, everything else (site, admin) goes to the
// main host (BASE_URL). On the main host: /crm/* moves to the CRM host once CRM_HOST is set (so links keep working).
// res.locals.adminBase = https://<main host> on the CRM host, used by the big "Back to website admin" button.
const { mainHost } = require('./domain');

const crmHost = () => String(process.env.CRM_HOST || '').toLowerCase().trim();
const hostOf = req => String(req.get('host') || '').toLowerCase();
const is = host => !!host && (host === crmHost() || /^crm\./.test(host));
const ALLOW = /^\/(crm|admin\/(login|logout|auth|lang|security|invite)|api\/crm-channels|healthz|css|js|fonts|img|uploads|vendor)(\/|$)|^\/[^/]+\.(png|ico|svg|webmanifest|txt)$/;

function middleware(req, res, next) {
  const host = hostOf(req), main = mainHost();
  if (is(host)) {
    res.locals.adminBase = main ? `https://${main}` : '';
    res.set('X-Robots-Tag', 'noindex, nofollow');
    if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
    if (req.path === '/' || req.path === '/admin' || req.path === '/admin/') return res.redirect(req.path === '/' ? '/crm' : (main ? `https://${main}/admin` : '/crm'));
    if (ALLOW.test(req.path) || !main) return next();
    return res.redirect(302, `https://${main}${req.originalUrl}`);
  }
  const ch = crmHost();
  if (ch && ch !== host && (req.method === 'GET' || req.method === 'HEAD') && /^\/crm(\/|$)/.test(req.path) && !/^(localhost|127\.)/.test(host)) {
    return res.redirect(302, `https://${ch}${req.originalUrl}`);
  }
  next();
}

module.exports = { middleware, is, crmHost };
