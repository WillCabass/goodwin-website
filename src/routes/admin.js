// CMS: listings, projects, areas, leads, team, settings.
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { db, getSettings, setSetting } = require('../db');
const { DICT, T, d } = require('../i18n');
const { search } = require('../lib/search');
const { processImage, removeImage } = require('../lib/images');
const { slugify, toInt, toFloat, arr, json } = require('../lib/util');
const oauth = require('../lib/oauth');
const security = require('./admin-security');
const perms = require('../lib/perms');
const { need, needScope } = perms;
const redirects = require('../lib/redirects');
const { LANGS } = require('../i18n');

// SEO fields shared by listings and projects (validated JSON-LD)
function seoFields(b, titleCols) {
  const v = {};
  for (const c of [...titleCols, 'h1_en', 'h1_ru', 'canonical', 'og_image', 'schema_json']) v[c] = String(b[c] ?? '').trim() || null;
  if (v.schema_json) { try { JSON.parse(v.schema_json); } catch { v.schema_json = null; } }
  v.noindex = b.noindex ? 1 : 0;
  return v;
}
// Thai (and other added-language) columns: change only when the form sent the field, so older forms / API keep the text
function sentOnly(b, existing, cols, conv = v => (String(v ?? '').trim() || null)) {
  const v = {};
  for (const c of cols) { if (c in b) v[c] = conv(b[c]); else if (existing && c in existing) v[c] = existing[c]; }
  return v;
}
// page moved: 301 from the old URL in every language
function movedAll(oldPath, newPath, note) {
  try { db.prepare('UPDATE seo_pages SET path=? WHERE path=?').run(newPath, oldPath); } catch {} // keep manual SEO
  for (const l of LANGS) {
    const pre = l === 'en' ? '' : '/' + l;
    redirects.moved(pre + oldPath, pre + newPath, note);
  }
}

const router = express.Router();

// Slug unique within a table: "name", "name-2", "name-3"…
function uniqueSlug(table, base, id) {
  base = base || 'item';
  let slug = base, n = 1;
  while (db.prepare(`SELECT id FROM ${table} WHERE slug=? AND id IS NOT ?`).get(slug, id ?? null)) slug = `${base}-${++n}`;
  return slug;
}
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 40 } });

router.use(require('./admin-languages').uiLang); // CMS interface language (account menu → Language; Settings → Languages)
router.use((req, res, next) => {
  Object.assign(res.locals, { lang: 'en', t: T.en, d: (g, k, p) => d(g, k, 'en', p), DICT, me: req.session.user, flash: req.session.flash });
  delete req.session.flash;
  next();
});
const flash = (req, msg) => { req.session.flash = msg; };
const analytics = require('../lib/analytics');

// ---------- Auth ----------
router.use((req, res, next) => { res.locals.loginProviders = oauth.loginButtons(); next(); });
// Brute-force brake: 8 wrong passwords per IP+email in 15 minutes → wait.
const loginFails = new Map();
const failKey = (req, email) => `${req.ip}|${email}`;
const recentFails = k => (loginFails.get(k) || []).filter(t => Date.now() - t < 15 * 60e3);
router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/admin');
  const error = req.session.loginError || null, notice = req.session.loginNotice || null;
  delete req.session.loginError; delete req.session.loginNotice;
  res.render('admin/login', { title: 'Login', error, notice, email: '' });
});
// brute force: 10 failed passwords or 2FA codes per IP → 15 min pause (covers /login/2fa too)
router.use('/login', require('../lib/security').loginLimiter());
router.post('/login', (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const k = failKey(req, email), fails = recentFails(k);
  const fail = (status, error, kevin) => res.status(status).render('admin/login', { title: 'Login', error, kevin, notice: null, email, remember: !!req.body.remember });
  if (fails.length >= 8) return fail(429, 'Too many wrong passwords. Wait 15 minutes or reset your password.');
  const u = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email);
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) {
    fails.push(Date.now()); loginFails.set(k, fails);
    if (loginFails.size > 5000) loginFails.clear();
    return fail(401, 'Wrong email or password', true); // easter egg line under the error (user's wish)
  }
  loginFails.delete(k);
  req.loginRemember = !!req.body.remember;
  security.completeLogin(req, res, u); // asks for the 2FA code when it is on
});
router.use(security.login); // /login/2fa
router.use(require('./admin-users').invite); // /invite/:token — accept an invitation
// Sign in / sign up with Google, LINE, Microsoft (see src/lib/oauth.js)
router.get('/auth/:provider', (req, res) => {
  const url = oauth.startUrl(req, req.params.provider);
  if (!url) {
    const p = oauth.provider(req.params.provider);
    if (p) req.session.loginError = `${p.label} sign-in isn't switched on yet. An admin turns it on in Users → Sign-in options.`;
    return res.redirect('/admin/login');
  }
  req.session.loginRemember = req.query.remember === '1';
  req.session.save(() => res.redirect(url));
});
router.get('/auth/:provider/callback', async (req, res) => {
  const buyer = req.session.oauth && req.session.oauth.purpose === 'buyer';
  try {
    const g = await oauth.finish(req, req.params.provider);
    if (g.purpose === 'buyer') { // a site visitor signing in to /account
      const BA = require('../lib/buyer-account');
      const b = BA.upsert({ email: g.email, name: g.name, photo: g.picture, provider: g.provider, lang: g.lang }, req);
      BA.setCookie(res, b.id);
      return res.redirect((g.lang === 'ru' ? '/ru' : '') + (g.back && /^\/[a-z0-9/_-]*$/i.test(g.back) ? g.back : '/account') + '?signed=1');
    }
    const r = oauth.resolveUser(g);
    if (r.pending) {
      req.session.loginNotice = 'Your access request was received. An admin has to activate your account in Team before you can sign in.';
      return res.redirect('/admin/login');
    }
    security.completeLogin(req, res, r.user);
  } catch (e) {
    if (!(e instanceof oauth.AuthError)) console.error(e);
    req.session.loginError = e instanceof oauth.AuthError ? e.message : 'Sign-in failed';
    if (buyer) return res.redirect('/account?error=' + encodeURIComponent(req.session.loginError));
    res.redirect('/admin/login');
  }
});
router.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/admin/login')));

router.use((req, res, next) => {
  if (!req.session.user) return res.redirect('/admin/login');
  res.locals.me = req.session.user;
  // auto sign-out after inactivity: Settings → General → "Keep me signed in" (rolling)
  const hrs = req.session.remember ? 720 : Math.min(720, Math.max(1, parseInt(getSettings().session_hours, 10) || 12));
  req.session.cookie.maxAge = hrs * 3600 * 1000;
  res.locals.newLeads = db.prepare(`SELECT COUNT(*) n FROM leads WHERE status='new'`).get().n;
  next();
});
router.use(security.enforce); // Sign-in options → “Require two-step sign-in”
// Rights of the signed-in user (Admin → Users → Roles & rights), fresh from the DB on every request
router.use((req, res, next) => {
  req.perms = perms.of(req.me);
  Object.assign(req.session.user, { name: req.me.name, email: req.me.email, role: req.me.role });
  res.locals.perms = req.perms;
  res.locals.can = k => !!req.perms[k] && req.perms[k] !== 'none';
  res.locals.roleName = perms.role(req.me.role)?.name || req.me.role;
  if (req.perms.leads === 'own') res.locals.newLeads = db.prepare(`SELECT COUNT(*) n FROM leads WHERE status='new' AND assigned_to=?`).get(req.me.id).n;
  else if (req.perms.leads === 'none') res.locals.newLeads = 0;
  next();
});
// Basic / Pro view (src/lib/admin-mode.js): personal choice, changes the menus only, never the rights
const mode = require('../lib/admin-mode');
router.use((req, res, next) => { Object.assign(res.locals, { uiMode: mode.modeOf(req.me, req.perms), BASIC_NAV: mode.BASIC_NAV, basicKey: mode.basicKey(req.path) }); next(); });
router.post('/mode', (req, res) => {
  const m = mode.MODES.includes(req.body.mode) ? req.body.mode : 'pro';
  mode.setMode(req.me.id, m);
  const back = String(req.get('referer') || '').replace(/^https?:\/\/[^/]+/, '');
  res.redirect(/^\/admin([/?]|$)/.test(back) && (m === 'pro' || mode.inBasic(back)) ? back : '/admin');
});
// Guided tours with the mascot, one for Basic and one for Pro (src/lib/admin-tour.js): config for the page + "done" flag per person
const tour = require('../lib/admin-tour');
router.use((req, res, next) => { res.locals.tourAuto = () => !tour.isDone(req.me.id, res.locals.uiMode); next(); });
router.get('/tour.json', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(tour.clientConfig(req.me.id, require('../lib/brand').get(), res.locals.uiLang, res.locals.uiMode)); });
router.post('/tour', (req, res) => { const b = req.body || {}; tour.markDone(req.me.id, tour.TOURS[b.tour] ? b.tour : res.locals.uiMode, String(b.done) !== '0'); res.json({ ok: true }); });
router.use('/security', security.page);
// "How this page works" box + guide helpers for every screen
const HELP = require('../content/admin-help');
const G = require('../lib/guide');
const HELP_ROUTES = [
  [/^\/$/, 'dashboard'], [/^\/listings\/?$/, 'listings'], [/^\/listings\/(new|\d+)$/, 'listing-form'],
  [/^\/projects\/?$/, 'projects'], [/^\/projects\/(new|\d+)$/, 'project-form'], [/^\/areas\/?$/, 'areas'],
  [/^\/leads\/?$/, 'leads'], [/^\/users\/?$/, 'users'], [/^\/settings\/?$/, 'settings'],
  [/^\/seo\/?$/, 'seo-pages'], [/^\/seo\/page$/, 'seo-page'], [/^\/seo\/redirects$/, 'seo-redirects'],
  [/^\/seo\/audit$/, 'seo-audit'], [/^\/seo\/settings$/, 'seo-settings'], [/^\/seo\/gsc$/, 'seo-gsc'], [/^\/seo\/overview$/, 'seo-overview'], [/^\/seo\/yandex$/, 'seo-yandex'], [/^\/seo\/indexnow$/, 'seo-indexnow'], [/^\/seo\/domain$/, 'seo-domain'],
  [/^\/ai\/?$/, 'ai-assistant'], [/^\/ai\/mcp$/, 'ai-mcp'], [/^\/ai\/bots$/, 'ai-bots'], [/^\/ai\/bulk$/, 'ai-bulk'], [/^\/ai\/assistants$/, 'ai-assistants'], [/^\/ai\/chats$/, 'ai-chats'], [/^\/ai\/reply$/, 'ai-reply'], [/^\/setup\/?$/, 'setup'], [/^\/buyers\/?$/, 'buyers'],
];
router.use((req, res, next) => {
  const hit = HELP_ROUTES.find(([re]) => re.test(req.path));
  Object.assign(res.locals, { help: hit ? HELP[hit[1]] : null, helpKey: hit ? hit[1] : '', G, gv: G.vars(res.locals.baseUrl) });
  next();
});
router.use('/seo', need('seo'), require('./admin-seo'));
// CMS copilot reads all listings and leads through MCP, so only roles that see everything get it
const copilotOk = p => p.listings === 'all' && p.leads === 'all';
router.use((req, res, next) => { res.locals.aiCopilot = copilotOk(req.perms) ? require('../lib/assistant').copilotConfig : null; next(); });
router.post('/ai/chat', (req, res, next) => copilotOk(req.perms) ? next() : res.status(403).json({ ok: false, error: 'Your role has no access to the CMS assistant. Ask an administrator.' }));
router.use('/ai', require('./admin-ai'));
router.use('/setup', need('settings'), require('./admin-setup'));
router.use(require('./admin-languages').router); // /lang (own choice), /languages (rights: settings), /ai-translate (form suggestions)
// saved searches, alert channels, PDF brochure, calculators — buyer contacts, so only people who see all leads
router.use('/buyers', needScope('leads', 'all'), require('./admin-buyers'));
const adminOnly = need('settings');
const canEdit = (req, l) => perms.canEditListing(req.perms, req.me, l);

// ---------- Dashboard ----------
router.get('/', (req, res) => {
  const c = (sql, ...a) => db.prepare(sql).get(...a).n;
  const stats = {
    published: c(`SELECT COUNT(*) n FROM listings WHERE status='published'`),
    drafts: c(`SELECT COUNT(*) n FROM listings WHERE status='draft'`),
    sold: c(`SELECT COUNT(*) n FROM listings WHERE status IN ('sold','rented')`),
    leads7: c(`SELECT COUNT(*) n FROM leads WHERE created_at >= datetime('now','-7 days')`),
    leadsNew: c(`SELECT COUNT(*) n FROM leads WHERE status='new'`),
    projects: c(`SELECT COUNT(*) n FROM projects`),
  };
  const CH = require('../lib/crm').CHANNELS;
  const sources = db.prepare(`SELECT COALESCE(channel, 'direct') AS ch, COUNT(*) n FROM leads WHERE created_at >= datetime('now','-30 days') GROUP BY ch ORDER BY n DESC`).all().map(r => ({ src: CH[r.ch] || r.ch, n: r.n }));
  const top = db.prepare(`SELECT l.id, l.ref, l.title_en, l.views, (SELECT COUNT(*) FROM leads WHERE listing_id=l.id) AS leads FROM listings l ORDER BY l.views DESC LIMIT 8`).all();
  const leadScope = req.perms.leads === 'all' ? '' : req.perms.leads === 'own' ? 'WHERE ld.assigned_to=' + Number(req.me.id) : 'WHERE 0';
  const leads = db.prepare(`SELECT ld.*, l.ref FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id ${leadScope} ORDER BY ld.id DESC LIMIT 8`).all();
  const noPhotos = db.prepare(`SELECT id, ref, title_en FROM listings l WHERE status='published' AND NOT EXISTS (SELECT 1 FROM listing_photos p WHERE p.listing_id=l.id) LIMIT 10`).all();
  if (res.locals.design === 'v2') {
    // smart dashboard: widgets, AI brief, hot leads, anomalies… (src/lib/dashboard.js)
    const P = require('../lib/dashboard').period(req.query); // 7 / 30 / 90 days or custom ?from=&to=
    return res.render('v2/admin/dashboard', { title: 'Dashboard', view: 'admin/dashboard', section: 'dash', setup: req.perms.settings ? require('./admin-setup').progress() : null, dash: require('../lib/dashboard').build(req, P), aiOn: require('../lib/ai').enabled() });
  }
  res.render('admin/dashboard', { title: 'Dashboard', setup: req.perms.settings ? require('./admin-setup').progress() : null, stats, sources, top, leads, noPhotos });
});
router.use('/dashboard', require('./admin-dashboard')); // layout, AI brief, ad spend, catalogue quality

// ---------- Listings ----------
router.use(/^\/(listings|photos)\b/, needScope('listings', 'all', 'view', 'own'));
router.get('/listings', (req, res) => {
  const f = { ...req.query, ...(req.perms.listings === 'own' ? { agent: req.me.id } : {}), per: Math.min(200, Math.max(10, parseInt(getSettings().admin_per_page, 10) || 50)) };
  if (!f.sort) f.sort = 'new';
  const byQ = req.query.q_sort === 'low', per = f.per, pg = Math.max(1, parseInt(req.query.page, 10) || 1);
  if (byQ) { f.per = 5000; f.page = 1; }
  const result = search(f, { admin: true });
  if (byQ) { // whole filtered list ordered by quality, then paged here
    const LQ = require('../lib/listing-quality'), S = getSettings();
    result.rows = result.rows.map(r => (r.q = LQ.score(r, S), r)).sort((a, b) => a.q.score - b.q.score);
    result.pages = Math.max(1, Math.ceil(result.rows.length / per)); result.page = Math.min(pg, result.pages);
    result.rows = result.rows.slice((result.page - 1) * per, result.page * per);
  }
  const agents = db.prepare('SELECT id,name FROM users ORDER BY name').all();
  const areas = db.prepare('SELECT id,slug,name_en FROM areas ORDER BY sort,name_en').all();
  const LQ = require('../lib/listing-quality'), S = getSettings();
  for (const r of result.rows) if (!r.q) r.q = LQ.score(r, S);
  res.render('admin/listings', { title: 'Listings', result, f: req.query, agents, areas });
});

function formData() {
  return {
    areas: db.prepare('SELECT id,name_en FROM areas ORDER BY sort,name_en').all(),
    projects: db.prepare('SELECT id,name FROM projects ORDER BY name').all(),
    agents: db.prepare('SELECT id,name FROM users WHERE active=1 ORDER BY name').all(),
  };
}
function nextRef(type) {
  const p = { condo: 'C', house: 'H', villa: 'V', townhouse: 'T', land: 'L', commercial: 'B' }[type] || 'X';
  const n = db.prepare('SELECT COALESCE(MAX(id),0)+1 AS n FROM listings').get().n;
  return `GW-${p}${String(1000 + n)}`;
}

router.get('/listings/new', (req, res) => {
  res.render('admin/listing-form', { title: 'New listing', l: { deal: getSettings().listing_default_deal || 'sale', type: getSettings().listing_default_type || 'condo', status: getSettings().listing_default_status || 'draft', ownership: 'foreign', furnished: 'full', bedrooms: 1, bathrooms: 1, agent_id: req.session.user.id, amenities: '[]' }, photos: [], ...formData() });
});
router.get('/listings/:id', (req, res, next) => {
  const l = db.prepare('SELECT * FROM listings WHERE id=?').get(req.params.id);
  if (!l) return next();
  if (!perms.canSeeListing(req.perms, req.me, l)) return perms.deny(req, res);
  if (!canEdit(req, l)) res.locals.readOnly = 'This listing belongs to another agent. You can view it but not change it.';
  const photos = db.prepare('SELECT * FROM listing_photos WHERE listing_id=? ORDER BY sort,id').all(l.id);
  const leads = db.prepare('SELECT * FROM leads WHERE listing_id=? ORDER BY id DESC LIMIT 20').all(l.id);
  let crmDemand = null; // standalone CRM: open leads whose wishes fit this listing
  if (req.perms.leads !== 'none') { try { const A = require('../lib/crm-app'); const row = A.catalogue({ q: l.ref, status: '', own: req.perms.leads === 'own' ? req.me.id : null }).find(r => r.id === l.id); crmDemand = row ? row.buyers : 0; } catch { /* CRM app not loaded */ } }
  res.render('admin/listing-form', { title: `${l.ref} — edit`, l, photos, leads, crmDemand, quality: require('../lib/listing-quality').score({ ...l, photo_count: photos.length }), ...formData() });
});

router.post('/listings/save', upload.array('photos', 40), async (req, res) => {
  const b = req.body;
  const id = toInt(b.id);
  const existing = id ? db.prepare('SELECT * FROM listings WHERE id=?').get(id) : null;
  if (existing && !canEdit(req, existing)) return perms.deny(req, res);
  const type = Object.keys(DICT.type).includes(b.type) ? b.type : 'condo';
  const ref = (b.ref || '').trim() || existing?.ref || nextRef(type);
  let status = b.status || 'draft';
  // Without the "Publish listings" right the status can't be changed: new listings stay drafts until
  // someone who may publish puts them on the site.
  let heldForReview = false;
  if (!req.perms.publish) { status = existing?.status || 'draft'; heldForReview = status === 'draft'; }
  const priceSale = toInt(b.price_sale);
  let priceOld = toInt(b.price_old);
  // automatic "price drop": if sale price went down, remember the previous one
  if (existing && existing.price_sale && priceSale && priceSale < existing.price_sale && !priceOld) priceOld = existing.price_sale;
  const v = {
    ref, deal: b.deal, type, status,
    title_en: (b.title_en || '').trim() || 'Untitled', title_ru: b.title_ru || null,
    description_en: b.description_en || null, description_ru: b.description_ru || null,
    // Thai: only forms that have the fields change it
    title_th: 'title_th' in b ? (b.title_th || null) : (existing ? existing.title_th : null),
    description_th: 'description_th' in b ? (b.description_th || null) : (existing ? existing.description_th : null),
    price_sale: priceSale, price_rent: toInt(b.price_rent), price_old: priceOld,
    bedrooms: toInt(b.bedrooms) ?? 0, bathrooms: toInt(b.bathrooms) ?? 1,
    area_sqm: toFloat(b.area_sqm), land_sqm: toFloat(b.land_sqm),
    floor: toInt(b.floor), floors_total: toInt(b.floors_total),
    ownership: b.ownership || null, view: b.view || null, furnished: b.furnished || null,
    pet_friendly: b.pet_friendly ? 1 : 0, amenities: JSON.stringify(arr(b.amenities)),
    area_id: toInt(b.area_id), project_id: toInt(b.project_id),
    // only people who see all listings may give a listing to someone else
    agent_id: req.perms.listings === 'all' ? toInt(b.agent_id) : (existing ? existing.agent_id : req.me.id),
    lat: toFloat(b.lat), lng: toFloat(b.lng),
    video_url: b.video_url || null, tour_url: b.tour_url || null,
    featured: b.featured ? 1 : 0, hot: b.hot ? 1 : 0, exclusive: b.exclusive ? 1 : 0,
    rental_yield: toFloat(b.rental_yield),
    ...seoFields(b, ['meta_title', 'meta_description', 'meta_title_ru', 'meta_description_ru']),
    ...sentOnly(b, existing, ['meta_title_th', 'meta_description_th', 'h1_th']),
    owner_name: b.owner_name || null, owner_phone: b.owner_phone || null, internal_note: b.internal_note || null,
  };
  // auto yield if both prices known
  if (!v.rental_yield && v.price_sale && v.price_rent) v.rental_yield = Math.round(v.price_rent * 12 / v.price_sale * 1000) / 10;
  // Ref must be unique: show the form again with the entered data instead of a server error
  if (db.prepare('SELECT id FROM listings WHERE ref=? AND id IS NOT ?').get(ref, id)) {
    const photos = id ? db.prepare('SELECT * FROM listing_photos WHERE listing_id=? ORDER BY sort,id').all(id) : [];
    res.locals.flash = `Error: ref ${ref} is already used by another listing. Change the ref or leave it empty for auto. Photos were not uploaded — add them again.`;
    return res.status(409).render('admin/listing-form', { title: id ? `${existing.ref} — edit` : 'New listing', l: { ...existing, ...v, id: id || undefined, slug: existing?.slug || b.slug }, photos, ...formData() });
  }
  v.slug = existing && b.keep_slug ? existing.slug : (slugify(b.slug) || slugify(`${v.title_en} ${ref}`));
  if (db.prepare('SELECT id FROM listings WHERE slug=? AND id IS NOT ?').get(v.slug, id)) v.slug += '-' + Date.now().toString(36);

  let listingId = id;
  if (existing && existing.slug !== v.slug) movedAll('/property/' + existing.slug, '/property/' + v.slug, 'auto: listing ' + ref + ' URL changed');
  if (existing) {
    v.id = id;
    v.published_at = status === 'published' && !existing.published_at ? new Date().toISOString() : existing.published_at;
    db.prepare(`UPDATE listings SET ${Object.keys(v).filter(k => k !== 'id').map(k => `${k}=@${k}`).join(',')}, updated_at=datetime('now') WHERE id=@id`).run(v);
  } else {
    v.published_at = status === 'published' ? new Date().toISOString() : null;
    listingId = db.prepare(`INSERT INTO listings (${Object.keys(v).join(',')}) VALUES (${Object.keys(v).map(k => '@' + k).join(',')})`).run(v).lastInsertRowid;
  }

  if (req.files?.length) {
    let sort = db.prepare('SELECT COALESCE(MAX(sort),0) m FROM listing_photos WHERE listing_id=?').get(listingId).m;
    for (const file of req.files) {
      try {
        const fid = await processImage(file.buffer, 'l' + listingId, { mark: true });
        db.prepare('INSERT INTO listing_photos (listing_id,file,sort) VALUES (?,?,?)').run(listingId, fid, ++sort);
      } catch (e) { console.error('image failed', e.message); }
    }
  }
  // photo order from drag & drop
  if (b.photo_order) {
    String(b.photo_order).split(',').map(Number).filter(Boolean).forEach((pid, i) => db.prepare('UPDATE listing_photos SET sort=? WHERE id=? AND listing_id=?').run(i, pid, listingId));
  }
  if (b.verified_now) require('../lib/listing-extras').markVerified(listingId, req.me.id);
  // IndexNow: tell Yandex / Bing the page changed (Admin → SEO → Bing & IndexNow)
  { const sl = db.prepare('SELECT slug, status FROM listings WHERE id=?').get(listingId); if (sl && sl.status !== 'draft') require('../lib/indexnow').queue('/property/' + sl.slug); }
  flash(req, heldForReview ? 'Saved as a draft. Someone with the right to publish will check it and put it on the site.' : 'Saved');
  res.redirect('/admin/listings/' + listingId);
});

// Owner report link (src/lib/owner-report.js): create / new link / switch off
router.post('/listings/:id/owner-link', (req, res, next) => {
  const l = db.prepare('SELECT id, agent_id FROM listings WHERE id=?').get(req.params.id);
  if (!l) return next();
  if (!canEdit(req, l)) return perms.deny(req, res);
  const O = require('../lib/owner-report');
  if (req.body.action === 'off') O.off(l.id); else O.link(l.id, req.body.action === 'reset');
  req.session.flash = req.body.action === 'off' ? 'Owner link switched off' : 'Owner report link is ready';
  res.redirect('/admin/listings/' + l.id + '#owner');
});
router.post('/listings/:id/duplicate', (req, res) => {
  const l = db.prepare('SELECT * FROM listings WHERE id=?').get(req.params.id);
  if (!l) return res.redirect('/admin/listings');
  if (!perms.canSeeListing(req.perms, req.me, l)) return perms.deny(req, res);
  delete l.id;
  if (req.perms.listings !== 'all') l.agent_id = req.me.id; // the copy belongs to whoever made it
  l.ref = nextRef(l.type); l.slug = slugify(l.title_en + ' ' + l.ref); l.status = 'draft'; l.views = 0; l.published_at = null;
  const nid = db.prepare(`INSERT INTO listings (${Object.keys(l).join(',')}) VALUES (${Object.keys(l).map(k => '@' + k).join(',')})`).run(l).lastInsertRowid;
  flash(req, 'Copy created as draft (photos are not copied)');
  res.redirect('/admin/listings/' + nid);
});
router.post('/listings/:id/status', (req, res) => {
  const st = req.body.status;
  const cur = db.prepare('SELECT * FROM listings WHERE id=?').get(req.params.id);
  if (!canEdit(req, cur)) return perms.deny(req, res);
  if (!req.perms.publish) { req.session.flash = 'Only people with the right to publish can change the status.'; return res.redirect(req.get('referer') || '/admin/listings'); }
  if (['draft', 'published', 'reserved', 'sold', 'rented'].includes(st)) {
    db.prepare(`UPDATE listings SET status=?, updated_at=datetime('now'), published_at=COALESCE(published_at, CASE WHEN ?='published' THEN datetime('now') END) WHERE id=?`).run(st, st, req.params.id);
  }
  res.redirect(req.get('referer') || '/admin/listings');
});
router.post('/listings/:id/delete', (req, res) => {
  if (!canEdit(req, db.prepare('SELECT * FROM listings WHERE id=?').get(req.params.id)) || (!req.perms.publish)) return perms.deny(req, res);
  for (const p of db.prepare('SELECT file FROM listing_photos WHERE listing_id=?').all(req.params.id)) removeImage(p.file);
  db.prepare('DELETE FROM listings WHERE id=?').run(req.params.id);
  flash(req, 'Listing deleted');
  res.redirect('/admin/listings');
});
router.post('/photos/:id/delete', (req, res) => {
  const p = db.prepare('SELECT * FROM listing_photos WHERE id=?').get(req.params.id);
  if (p && !canEdit(req, db.prepare('SELECT * FROM listings WHERE id=?').get(p.listing_id))) return perms.deny(req, res);
  if (p) { removeImage(p.file); db.prepare('DELETE FROM listing_photos WHERE id=?').run(p.id); }
  res.json({ ok: true });
});

// ---------- Projects ----------
router.use(/^\/(projects|areas)\b/, need('catalog'));
router.get('/projects', (req, res) => {
  const rows = db.prepare(`SELECT p.*, a.name_en AS area, (SELECT COUNT(*) FROM listings l WHERE l.project_id=p.id) n FROM projects p LEFT JOIN areas a ON a.id=p.area_id ORDER BY p.name`).all();
  res.render('admin/projects', { title: 'Projects', rows });
});
router.get('/projects/:id', (req, res) => {
  const p = req.params.id === 'new' ? { stage: 'ready', facilities: '[]' } : db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id);
  if (!p) return res.redirect('/admin/projects');
  res.render('admin/project-form', { title: p.id ? p.name : 'New project', p, areas: formData().areas });
});
router.post('/projects/save', upload.single('cover'), async (req, res) => {
  const b = req.body, id = toInt(b.id);
  const v = {
    name: b.name, slug: slugify(b.slug || b.name), area_id: toInt(b.area_id), developer: b.developer || null,
    stage: b.stage, completion_year: toInt(b.completion_year), floors: toInt(b.floors), units: toInt(b.units),
    price_from: toInt(b.price_from), facilities: JSON.stringify(arr(b.facilities)), foreign_quota: String(b.foreign_quota || '').trim().slice(0, 80) || null,
    description_en: b.description_en || null, description_ru: b.description_ru || null,
    lat: toFloat(b.lat), lng: toFloat(b.lng), featured: b.featured ? 1 : 0,
    ...seoFields(b, ['meta_title_en', 'meta_title_ru', 'meta_description_en', 'meta_description_ru']),
    ...sentOnly(b, id ? db.prepare('SELECT description_th, meta_title_th, meta_description_th, h1_th FROM projects WHERE id=?').get(id) : null, ['description_th', 'meta_title_th', 'meta_description_th', 'h1_th']),
    updated_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
  };
  v.slug = uniqueSlug('projects', v.slug, id);
  if (req.file) v.cover = await processImage(req.file.buffer, 'p');
  const old = id ? db.prepare('SELECT slug FROM projects WHERE id=?').get(id) : null;
  if (old && old.slug !== v.slug) movedAll('/projects/' + old.slug, '/projects/' + v.slug, 'auto: project URL changed');
  let pid = id;
  if (id) { v.id = id; db.prepare(`UPDATE projects SET ${Object.keys(v).filter(k => k !== 'id').map(k => `${k}=@${k}`).join(',')} WHERE id=@id`).run(v); }
  else pid = db.prepare(`INSERT INTO projects (${Object.keys(v).join(',')}) VALUES (${Object.keys(v).map(k => '@' + k).join(',')})`).run(v).lastInsertRowid;
  require('../lib/indexnow').queue('/projects/' + v.slug); // IndexNow
  flash(req, 'Saved');
  res.redirect('/admin/projects/' + pid);
});
router.post('/projects/:id/delete', (req, res) => { db.prepare('DELETE FROM projects WHERE id=?').run(req.params.id); res.redirect('/admin/projects'); });

// ---------- Areas ----------
router.get('/areas', (req, res) => {
  const rows = db.prepare(`SELECT a.*, (SELECT COUNT(*) FROM listings l WHERE l.area_id=a.id) n FROM areas a ORDER BY sort, name_en`).all();
  res.render('admin/areas', { title: 'Areas', rows, edit: req.query.edit ? db.prepare('SELECT * FROM areas WHERE id=?').get(req.query.edit) : null });
});
// FAQ is edited as "Question :: Answer", one per line, stored as JSON [[q, a], ...]
function parseFaq(text) {
  return JSON.stringify(String(text || '').split('\n').map(l => l.split('::').map(x => x.trim())).filter(p => p.length >= 2 && p[0] && p[1]).map(p => [p[0], p.slice(1).join(' :: ')]));
}
router.post('/areas/save', (req, res) => {
  const b = req.body, id = toInt(b.id);
  const old = id ? db.prepare('SELECT slug FROM areas WHERE id=?').get(id) : null;
  const v = { name_en: b.name_en, name_ru: b.name_ru || null, slug: slugify(b.slug || b.name_en), intro_en: b.intro_en || null, intro_ru: b.intro_ru || null, seo_en: b.seo_en || null, seo_ru: b.seo_ru || null, faq_en: parseFaq(b.faq_en), faq_ru: parseFaq(b.faq_ru), lat: toFloat(b.lat), lng: toFloat(b.lng), sort: toInt(b.sort) || 0 };
  const prevTh = id ? db.prepare('SELECT name_th, intro_th, seo_th, faq_th FROM areas WHERE id=?').get(id) : null;
  Object.assign(v, sentOnly(b, prevTh, ['name_th', 'intro_th', 'seo_th']), sentOnly(b, prevTh, ['faq_th'], parseFaq));
  v.slug = uniqueSlug('areas', v.slug, id);
  if (old && old.slug !== v.slug) {
    for (const seg of ['/buy', '/rent']) {
      movedAll(`${seg}/${old.slug}`, `${seg}/${v.slug}`, 'auto: area URL changed');
      for (const t of Object.keys(DICT.type)) movedAll(`${seg}/${t}/${old.slug}`, `${seg}/${t}/${v.slug}`, 'auto: area URL changed');
    }
  }
  if (id) { v.id = id; db.prepare(`UPDATE areas SET ${Object.keys(v).filter(k => k !== 'id').map(k => `${k}=@${k}`).join(',')} WHERE id=@id`).run(v); }
  else db.prepare(`INSERT INTO areas (${Object.keys(v).join(',')}) VALUES (${Object.keys(v).map(k => '@' + k).join(',')})`).run(v);
  flash(req, 'Saved');
  res.redirect('/admin/areas');
});
router.post('/areas/:id/delete', (req, res) => { db.prepare('DELETE FROM areas WHERE id=?').run(req.params.id); res.redirect('/admin/areas'); });

// ---------- Leads / CRM (src/routes/admin-crm.js) ----------
router.use(require('./admin-crm'));

// ---------- Analytics (GA4, Google Ads, GTM, Yandex Metrika, Meta Pixel) ----------
router.use('/analytics', need('analytics'), require('./admin-analytics'));
router.use('/marketing', need('marketing'), require('./admin-marketing'));
// ---------- Users, invitations, roles & rights (src/routes/admin-users.js) ----------
router.use(require('./admin-users').router);
// ---------- Sync with realgoodwin.com (daily, src/lib/rg-sync.js) ----------
router.use('/sync', adminOnly, require('./admin-sync'));
// Fresh database copy for off-site storage (src/lib/backup.js). Site settings right only.
router.get('/backup.db', adminOnly, async (req, res, next) => {
  try {
    const file = await require('../lib/backup').run();
    res.download(file, 'goodwin-' + require('path').basename(file));
  } catch (e) { next(e); }
});
// ---------- Integrations: catalogue, Canva, viewings calendar, chat alerts, Sheets, buyers from abroad ----------
router.use('/integrations', require('./admin-integrations'));

// ---------- Sign-in options (Google / LINE / Microsoft) ----------
router.get('/users/sign-in', need('team'), (req, res) => {
  const providers = oauth.providers().map(p => ({ ...p, redirectUri: oauth.redirectUri(req, p.id) }));
  res.render('admin/sign-in', { title: 'Sign-in options', roles: require('../lib/perms').roles(), providers, pol: oauth.policy(), modes: oauth.SIGNUP_MODES, origin: new URL(oauth.redirectUri(req, 'x')).origin });
});
router.post('/users/sign-in', need('team'), (req, res) => {
  oauth.saveSettings(req.body);
  flash(req, 'Sign-in options saved');
  res.redirect('/admin/users/sign-in');
});

// ---------- Settings ----------
// App: mobile app for the CMS (coming soon). Store links appear once STORE_* env vars are set.
router.get('/app', (req, res) => {
  const base = String(res.locals.baseUrl).replace(/\/+$/, ''), ch = require('../lib/crm-host').crmHost();
  const apps = [{ path: '/admin', url: base + '/admin', name: 'Site admin', text: 'Listings, photos, site settings.' }];
  if (['all', 'own'].includes((req.perms || {}).leads)) apps.push({ path: '/crm', url: ch ? 'https://' + ch : base + '/crm', name: 'CRM', text: 'Leads, viewings, tasks and chats for agents.' });
  res.render('admin/app', { title: 'App', apps });
});
// Support: vendor contacts + system info to paste into a support request. Open to every role.
router.get('/support', (req, res) => {
  const n = (sql) => db.prepare(sql).get().n;
  const sys = {
    version: require('../../package.json').version,
    node: process.version,
    site: process.env.BASE_URL || `${req.protocol}://${req.get('host')}`,
    listings: n('SELECT count(*) n FROM listings'),
    leads: n('SELECT count(*) n FROM leads'),
    uptimeH: Math.round(process.uptime() / 360) / 10,
  };
  res.render('admin/support', { title: 'Support', c: require('../lib/support').supportContacts(), sys });
});
router.get('/settings', adminOnly, (req, res) => res.render('admin/settings', { title: 'Settings', s: getSettings() }));
router.post('/settings/brand', adminOnly, upload.fields(Object.keys(require('../lib/brand').KINDS).map(name => ({ name, maxCount: 1 }))), async (req, res) => {
  const Brand = require('../lib/brand');
  try {
    if (req.body.reset) Brand.reset(String(req.body.reset));
    let n = 0;
    for (const key of Object.keys(Brand.KINDS)) { const f = (req.files || {})[key]; if (f && f[0]) { await Brand.saveUpload(key, f[0]); n++; } }
    flash(req, req.body.reset ? 'Default restored' : n ? `Uploaded: ${n}` : 'Choose a file first');
  } catch (e) { flash(req, 'Not uploaded: ' + e.message); }
  res.redirect('/admin/settings#brand');
});
router.post('/settings', adminOnly, (req, res) => {
  const allowed = Object.keys(getSettings());
  for (const [k, v] of Object.entries(req.body)) if (allowed.includes(k)) setSetting(k, String(v));
  flash(req, 'Settings saved');
  res.redirect('/admin/settings');
});

module.exports = router;
