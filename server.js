// Goodwin Properties — listings website + self-hosted CMS.
// Run: npm install && npm run seed && npm start   →  http://localhost:3000  (admin: /admin)
const path = require('path');
const express = require('express');
const session = require('express-session');
const cookieParser = require('cookie-parser');

const { getSettings, db: DB, DATA_DIR } = require('./src/db');
const security = require('./src/lib/security');
const { T, LANGS, LANG_META, siteLangs, tr, CURRENCIES, DICT, d, loc } = require('./src/i18n');
const { money, esc, json } = require('./src/lib/util');
const { src, srcset: imgSet } = require('./src/lib/images');
const { asset, fontsHead } = require('./src/lib/assets');
const { UPLOAD_DIR } = require('./src/lib/images');
const redirects = require('./src/lib/redirects');
const { attachSeo } = require('./src/lib/seo-page');
const { splitLang } = require('./src/lib/seo');
const { liveCollections } = require('./src/lib/search');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(security.headers); // nosniff, clickjacking, referrer policy, no-store for admin
// Staging/dev copies (e.g. dev.realgoodwin.com) must not be indexed: set NOINDEX=1
const NOINDEX = /^(1|true|yes)$/i.test(process.env.NOINDEX || '');
if (NOINDEX) app.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });
app.use(require('./src/lib/insights').perf); // dashboard: site speed per hour
// Render health check + uptime monitors: also proves the database answers
app.get('/healthz', (req, res) => {
  try { DB.prepare('SELECT 1').get(); res.set('Cache-Control', 'no-store').type('text/plain').send('ok'); }
  catch (e) { console.error('[healthz]', e.message); res.status(503).type('text/plain').send('database unavailable'); }
});
redirects.seedOnce();
redirects.thaiOnce(); // old realgoodwin.com Thai URLs → /th/ pages
redirects.articlesOnce(); // old blog articles → guide / areas / search instead of the home page
require('./src/content/areas-th').fillOnce(); // Thai texts of the shipped district pages
require('./src/lib/listing-extras'); // price history trigger + verified column, before anything writes listings
require('./src/lib/names').normalizeOnce(DB); // project / developer / title spelling, once per site
app.use(require('./src/lib/crm-host').middleware); // CRM on its own sub-domain (CRM_HOST)
app.use(require('./src/lib/domain').middleware); // Admin → SEO → Domain & SSL: main host, https, HSTS
app.use(redirects.middleware); // Admin → SEO → Redirects, plus trailing-slash cleanup
app.use('/api/alerts', require('./src/routes/alerts-api')); // saved searches + Telegram/LINE webhooks (own body parsers)
app.use('/api/crm-channels', require('./src/routes/crm-channels-api')); // CRM chats: Messenger / Instagram / WhatsApp / TikTok leads (raw body)

app.use(security.sameOrigin); // CSRF: admin/account POSTs only from our own pages
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
const jsonBody = express.json({ limit: '1mb' });
app.use((req, res, next) => (req.path === '/admin/ai/autofill' ? next() : jsonBody(req, res, next))); // autofill carries photos, parses its own body (12 MB)
app.use(cookieParser());
app.use(require('./src/lib/ui-i18n').middleware); // translates interface text of HTML pages when res.locals.uiLang ≠ en (site /th/, CMS in RU/TH)
app.use(require('./src/lib/insights').middleware); // dashboard: first-party visitor id, visits (hot leads, traffic anomalies)
// Redesign preview (views/v2): ?design=new / ?design=old
app.use(require('./src/lib/design').designSwitch);
app.all('/mcp', require('./src/mcp').handle); // MCP server for Claude (token auth) — Admin → SEO → Claude & MCP
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));
// CSS/JS/fonts linked through asset() carry ?v=<content hash>: browsers keep them for a year and
// fetch a new copy only when the file changes. Unversioned URLs keep the short 1 h cache.
const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR, { maxAge: '1h', setHeaders: (res, file) => {
  if (res.req && res.req.query && res.req.query.v) res.set('Cache-Control', 'public, max-age=31536000, immutable');
  else if (/[\\/]fonts[\\/]/.test(file)) res.set('Cache-Control', 'public, max-age=2592000');
} }));
app.use('/vendor/markercluster', express.static(path.join(__dirname, 'node_modules', 'leaflet.markercluster', 'dist'), { maxAge: '30d' }));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist'), { maxAge: '30d' }));
app.use(require('./src/lib/pwa')); // admin and CRM on the phone's home screen: manifest + icons
app.use(session({
  secret: security.sessionSecret(DATA_DIR),
  store: new security.SqliteStore(DB), // survives restarts and deploys
  resave: false, saveUninitialized: false, rolling: true, // rolling: admin idle timeout / 'Keep me signed in' are re-sent each request
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 1000 * 60 * 60 * 12 },
}));

// Shared template helpers
app.use((req, res, next) => {
  const settings = getSettings();
  const cur = CURRENCIES[req.cookies.cur] ? req.cookies.cur : (CURRENCIES[settings.default_currency] ? settings.default_currency : 'THB');
  Object.assign(res.locals, {
    settings, cur, CURRENCIES, LANGS, esc, json, img: src, asset, imgSet, fontsHead, TYPES: Object.keys(DICT.type), AMENITIES: Object.keys(DICT.amenity),
    money: (v, o) => money(v, cur, settings, o),
    cardTitle: require('./src/lib/names').cardTitle, nUnits: require('./src/lib/names').units, similarUnits: require('./src/lib/names').similarUnits, // "Condo · 1 bedroom · Project", "5 units"
    baseUrl: process.env.BASE_URL || `${req.protocol}://${req.get('host')}`,
    path: req.path, query: req.query,
    liveCollections: liveCollections(),
    analytics: require('./src/lib/analytics').publicConfig(), // Admin → Analytics (tags + conversions)
    brand: require('./src/lib/brand').get(settings), brandCss: where => require('./src/lib/brand').css(settings, where), // Settings → Brand (white-label)
    market: require('./src/lib/market'), // price trends for areas and projects
    chatBots: require('./src/lib/bots').html,
    aiWidget: require('./src/lib/assistant').widgetConfig, // Admin → AI → AI bots (built-in Claude assistant) // Admin → AI → Chat bots (widgets injected before </body>)
  });
  next();
});

// Buyer tools: saved-search channels for the "Get alerts" buttons, price in any currency
app.use((req, res, next) => {
  res.locals.alertChannels = require('./src/lib/alerts').channels(res.locals.settings);
  res.locals.intl = require('./src/lib/integrations').intlConfig(res.locals.settings); // cookie consent, video viewings, WeChat/Baidu
  res.locals.moneyIn = (v, c, o) => money(v, c, res.locals.settings, o);
  // listing trust badges: "Verified" and "Good price" (src/lib/listing-extras.js)
  const LX = require('./src/lib/listing-extras');
  res.locals.buyer = require('./src/lib/buyer-account').current(req); // signed-in site visitor (/account)
  res.locals.lx = { verified: l => LX.verified(l, res.locals.settings), goodPrice: l => LX.goodPrice(l, res.locals.settings) };
  next();
});
app.use(require('./src/routes/integrations-public')); // /cal/<token>.ics, /feeds/leads.csv (Admin → Integrations)
app.use(require('./src/routes/feeds')); // Admin → Marketing: /feeds/<key>/… (Meta, Google, portals) and /media/… JPEG + share previews
app.use('/api', require('./src/routes/api'));
app.use('/admin', require('./src/routes/admin'));
app.use('/crm', require('./src/routes/crm-app')); // standalone Kommo-style CRM for agents (same data and sign-in as /admin)
app.use('/', require('./src/routes/seo'));
// Public site: English at "/", Russian at "/ru/", Thai at "/th/" (Admin → Settings → Languages switches them on/off)
function langLocals(res, lang) {
  res.locals.lang = lang;
  res.locals.t = T[lang];
  res.locals.tr = (en, ru, th) => tr(lang, en, ru, th);
  res.locals.LANG_META = LANG_META;
  res.locals.LANGS = siteLangs(res.locals.settings); // switcher, hreflang
  res.locals.uiLang = lang; // ui-i18n: interface strings without a translation in the template
}
for (const lang of LANGS.slice().reverse()) {
  const prefix = lang === 'en' ? '' : '/' + lang;
  app.use(prefix || '/', (req, res, next) => {
    if (!siteLangs(res.locals.settings).includes(lang)) return res.redirect(302, (req.originalUrl.slice(prefix.length) || '/'));
    langLocals(res, lang);
    res.locals.d = (g, k, plural) => d(g, k, lang, plural);
    res.locals.loc = (o, f) => loc(o, f, lang);
    res.locals.u = (p = '/') => (prefix + p).replace(/\/+$/, '') || '/';
    // same page in another language
    const rest = req.originalUrl.replace(new RegExp('^' + prefix), '') || '/';
    res.locals.altUrl = (l) => ((l === 'en' ? '' : '/' + l) + rest).replace(/\/(\?|$)/, '$1') || '/';
    attachSeo(req, res);
    next();
  }, require('./src/routes/public'), require('./src/routes/buyers'), require('./src/routes/account')); // account: buyer login, favourites; /agents profiles // buyers: /tools, PDF, alert confirm/unsubscribe
}

app.use((req, res) => {
  res.status(404);
  const sp = splitLang(req.path, siteLangs(res.locals.settings));
  if (!res.locals.t || res.locals.lang !== sp.lang) {
    const lang = sp.lang, prefix = lang === 'en' ? '' : '/' + lang;
    langLocals(res, lang);
    Object.assign(res.locals, { d: (g, k, p) => d(g, k, lang, p), loc: (o, f) => loc(o, f, lang), u: (p = '/') => (prefix + p).replace(/\/+$/, '') || '/', altUrl: l => (l === 'en' ? '/' : '/' + l) });
  }
  req.seoPath = sp.path;
  attachSeo(req, res);
  res.render('404', { title: tr(res.locals.lang, 'Page not found', 'Страница не найдена', 'ไม่พบหน้านี้'), robots: 'noindex, follow' });
});
app.use(security.errorHandler); // 400/413 for bad bodies, 500 with a ref id (also in the log)
process.on('unhandledRejection', e => console.error('[unhandledRejection]', e));

require('./src/lib/demo-photos').fillDemoPhotos(); // stand-in portraits for the seeded demo agents (once)
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Goodwin site on http://localhost:${PORT}  (admin: /admin)`));
// JOBS=0 (tests, one-off scripts): don't start schedulers
if (process.env.JOBS !== '0') {
// background jobs: daily currency rates, saved-search alerts every 15 minutes (Admin → Buyer tools)
require('./src/lib/fx').start();
require('./src/lib/alerts').start();
require('./src/lib/autopost').start();
require('./src/lib/insights').start(); // flush site-speed stats, delete old visit events
require('./src/lib/adspend').start(); // dashboard: daily ad spend from Meta / Google Ads
require('./src/lib/tg-notify').start();
require('./src/lib/crm-tasks').start();
require('./src/lib/deals'); require('./src/lib/inbox'); require('./src/lib/owner-report'); // DB columns/tables for deals, inbox, owner report
require('./src/lib/market').start(); // daily market snapshot (price per m², rent, yield) for the trend charts // CRM tasks: due reminders, email steps of follow-up plans // CRM → Telegram: unanswered-lead reminders + daily summary // Admin → Marketing → Autoposting (checks every minute)
require('./src/lib/rg-sync').startScheduler(); // daily sync with realgoodwin.com — Admin → Listings → Sync
require('./src/lib/backup').start(); // nightly database copy in DATA_DIR/backups (npm run backup / restore)
}
