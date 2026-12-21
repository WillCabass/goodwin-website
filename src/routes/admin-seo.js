// CMS → SEO: per-URL meta, templates, robots.txt / sitemap / verification, redirects, audit.
const express = require('express');
const multer = require('multer');
const { db, getSettings, setSetting } = require('../db');
const { LANGS } = require('../i18n');
const SEO = require('../lib/seo');
const redirects = require('../lib/redirects');
const { sitemapEntries, defaultRobots } = require('./seo');
const { toInt, toFloat } = require('../lib/util');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const adminOnly = (req, res, next) => req.session.user.role === 'admin' ? next() : res.status(403).send('Admins only');
const flash = (req, msg) => { req.session.flash = msg; };
const langPath = (l, p) => (l === 'en' ? p : '/' + l + (p === '/' ? '' : p));

function kindOf(p) {
  if (p === '/') return 'home';
  const s = p.split('/')[1];
  return { buy: 'search', rent: 'search', collections: 'collection', projects: p === '/projects' ? 'page' : 'project', property: 'listing' }[s] || 'page';
}

// What the live page currently outputs (title, description, h1, robots, canonical) — fetched from ourselves
async function livePreview(path, lang) {
  try {
    const r = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}${encodeURI(langPath(lang, path))}`, { redirect: 'manual', headers: { 'x-seo-preview': '1' } });
    if (r.status >= 300 && r.status < 400) return { status: r.status, location: decodeURI(r.headers.get('location') || '') };
    const html = await r.text();
    const pick = re => { const m = html.match(re); return m ? m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '').trim() : ''; };
    return {
      status: r.status,
      title: pick(/<title>([\s\S]*?)<\/title>/i),
      description: pick(/<meta name="description" content="([^"]*)"/i),
      h1: pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i),
      robots: pick(/<meta name="robots" content="([^"]*)"/i),
      canonical: pick(/<link rel="canonical" href="([^"]*)"/i),
    };
  } catch (e) { return { error: e.message }; }
}

// ---------- Pages ----------
router.get('/', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const kind = req.query.kind || '';
  const ov = {};
  for (const o of db.prepare('SELECT path, lang, title, robots FROM seo_pages').all()) (ov[o.path] ||= {})[o.lang] = o;
  const paths = new Set(sitemapEntries().map(e => e.path).filter(p => !p.startsWith('/property/')));
  Object.keys(ov).forEach(p => paths.add(p));
  let rows = [...paths].map(p => ({ path: p, kind: kindOf(p), ov: ov[p] || {} }));
  if (kind === 'edited') rows = rows.filter(r => Object.keys(r.ov).length);
  else if (kind) rows = rows.filter(r => r.kind === kind);
  if (q) rows = rows.filter(r => r.path.toLowerCase().includes(q) || Object.values(r.ov).some(o => (o.title || '').toLowerCase().includes(q)));
  const order = { home: 0, page: 1, search: 2, collection: 3, project: 4, listing: 5 };
  rows.sort((a, b) => order[a.kind] - order[b.kind] || a.path.localeCompare(b.path));
  const per = 100, page = Math.max(toInt(req.query.page) || 1, 1);
  res.render('admin/seo-pages', { title: 'SEO', tab: 'pages', rows: rows.slice((page - 1) * per, page * per), total: rows.length, page, pages: Math.ceil(rows.length / per) || 1, f: req.query, edited: Object.keys(ov).length });
});

router.get('/page', async (req, res) => {
  const path = SEO.splitLang(req.query.path || '/', LANGS).path;
  const rows = {}, live = {};
  for (const l of LANGS) {
    rows[l] = SEO.getOverride(path, l) || { in_sitemap: 1 };
    live[l] = await livePreview(path, l);
  }
  const redirect = redirects.resolve(path);
  res.render('admin/seo-page', { title: 'SEO', tab: 'pages', path, rows, live, redirect, ROBOTS: SEO.ROBOTS });
});

router.post('/page', (req, res) => {
  const b = req.body;
  const path = SEO.splitLang(b.path || '/', LANGS).path;
  try {
    for (const l of LANGS) {
      const patch = { in_sitemap: !!b[`${l}_in_sitemap`] };
      for (const f of SEO.PAGE_FIELDS) patch[f] = b[`${l}_${f}`];
      SEO.upsertPageOverride(path, l, patch);
    }
    flash(req, 'SEO saved for ' + path);
  } catch (e) { flash(req, 'Error: ' + e.message + ' — not saved'); }
  res.redirect('/admin/seo/page?path=' + encodeURIComponent(path));
});
router.post('/page/delete', (req, res) => {
  const path = SEO.normPath(req.body.path);
  db.prepare('DELETE FROM seo_pages WHERE path=?').run(path);
  flash(req, 'Overrides removed — page uses automatic SEO again');
  res.redirect('/admin/seo/page?path=' + encodeURIComponent(path));
});

// ---------- Templates & settings ----------
const SETTING_KEYS = ['ai_model', 'ai_effort', 'seo_title_suffix', 'seo_noindex_filters', 'seo_sitemap_listings', 'seo_sitemap_sold', 'seo_sitemap_landings', 'seo_sitemap_images', 'robots_txt', 'google_site_verification', 'yandex_verification', 'bing_verification', 'og_default_image', 'twitter_site'];
router.get('/settings', adminOnly, (req, res) => {
  res.render('admin/seo-settings', { title: 'SEO', tab: 'settings', s: getSettings(), TEMPLATES: SEO.TEMPLATES, LANGS, defaultRobots: defaultRobots(res.locals.baseUrl) });
});
router.post('/settings', adminOnly, (req, res) => {
  const b = req.body;
  for (const k of SETTING_KEYS) if (k in b) setSetting(k, String(Array.isArray(b[k]) ? b[k][b[k].length - 1] : b[k]));
  if (String(b.anthropic_api_key || '').trim()) setSetting('anthropic_api_key', String(b.anthropic_api_key).trim());
  if (b.anthropic_api_key_clear) setSetting('anthropic_api_key', '');
  // verification fields: accept the whole <meta ...> tag and keep only the code
  for (const k of ['google_site_verification', 'yandex_verification', 'bing_verification']) {
    const m = String(b[k] || '').match(/content="([^"]+)"/); if (m) setSetting(k, m[1]);
  }
  for (const name of Object.keys(SEO.TEMPLATES)) for (const l of LANGS) {
    const key = `seo_tpl_${name}_${l}`, v = String(b[key] ?? '').trim();
    setSetting(key, v === (SEO.TEMPLATES[name][l] || '') ? '' : v);
  }
  flash(req, 'SEO settings saved');
  res.redirect('/admin/seo/settings');
});

// ---------- Redirects ----------
router.get('/redirects', (req, res) => {
  const q = String(req.query.q || '').trim();
  const per = 100, page = Math.max(toInt(req.query.page) || 1, 1);
  const where = q ? 'WHERE from_path LIKE @q OR to_path LIKE @q OR note LIKE @q' : '';
  const p = { q: `%${q}%` };
  const total = db.prepare(`SELECT COUNT(*) n FROM redirects ${where}`).get(p).n;
  const sort = req.query.sort === 'hits' ? 'hits DESC, id DESC' : 'id DESC';
  const rows = db.prepare(`SELECT * FROM redirects ${where} ORDER BY ${sort} LIMIT ${per} OFFSET ${(page - 1) * per}`).all(p);
  const edit = req.query.edit ? db.prepare('SELECT * FROM redirects WHERE id=?').get(req.query.edit) : null;
  res.render('admin/seo-redirects', { title: 'SEO', tab: 'redirects', rows, total, page, pages: Math.ceil(total / per) || 1, f: req.query, edit });
});
router.post('/redirects/save', (req, res) => {
  try { redirects.save({ id: toInt(req.body.id), from_path: req.body.from_path, to_path: req.body.to_path, code: req.body.code, note: req.body.note }); flash(req, 'Redirect saved'); }
  catch (e) { flash(req, 'Error: ' + e.message); }
  res.redirect('/admin/seo/redirects');
});
router.post('/redirects/:id/delete', (req, res) => { redirects.remove(req.params.id); flash(req, 'Redirect deleted'); res.redirect(req.get('referer') || '/admin/seo/redirects'); });
router.post('/redirects/import', upload.single('csv'), (req, res) => {
  const text = req.file ? req.file.buffer.toString('utf8') : String(req.body.csv_text || '');
  const r = redirects.importCsv(text, { note: 'import ' + new Date().toISOString().slice(0, 10) });
  flash(req, `Imported ${r.added} redirects, skipped ${r.skipped}`);
  res.redirect('/admin/seo/redirects');
});
router.get('/redirects.csv', (req, res) => res.attachment('redirects.csv').type('text/csv').send(redirects.exportCsv()));

// ---------- AI (Claude) ----------
const ai = require('../lib/ai');
const { DICT } = require('../i18n');
function listingFacts(id, lang) {
  const l = db.prepare(`SELECT l.*, a.name_en AS area_en, a.name_ru AS area_ru, p.name AS project FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN projects p ON p.id=l.project_id WHERE l.id=?`).get(id);
  if (!l) throw Object.assign(new Error('Listing not found'), { status: 404 });
  return {
    kind: 'property listing', url: (lang === 'ru' ? '/ru' : '') + '/property/' + l.slug, ref: l.ref,
    deal: l.deal, type: DICT.type[l.type]?.en, title: lang === 'ru' ? (l.title_ru || l.title_en) : l.title_en,
    description: SEO.plain(lang === 'ru' ? (l.description_ru || l.description_en) : l.description_en, 1500),
    price_thb: l.deal === 'rent' ? undefined : l.price_sale, rent_thb_month: l.price_rent || undefined,
    bedrooms: l.bedrooms, bathrooms: l.bathrooms, size_sqm: l.area_sqm, land_sqm: l.land_sqm, floor: l.floor,
    view: l.view, furnished: l.furnished, ownership: l.ownership, pet_friendly: !!l.pet_friendly,
    amenities: JSON.parse(l.amenities || '[]'), area: lang === 'ru' ? (l.area_ru || l.area_en) : l.area_en, project: l.project, city: 'Pattaya',
  };
}
function projectFacts(id, lang) {
  const p = db.prepare(`SELECT p.*, a.name_en AS area_en, a.name_ru AS area_ru FROM projects p LEFT JOIN areas a ON a.id=p.area_id WHERE p.id=?`).get(id);
  if (!p) throw Object.assign(new Error('Project not found'), { status: 404 });
  const n = db.prepare(`SELECT COUNT(*) n, MIN(price_sale) min FROM listings WHERE project_id=? AND status='published'`).get(p.id);
  return {
    kind: 'condominium / development project page', url: (lang === 'ru' ? '/ru' : '') + '/projects/' + p.slug, name: p.name, developer: p.developer,
    stage: p.stage, completion_year: p.completion_year, floors: p.floors, units: p.units, price_from_thb: p.price_from || n.min || undefined,
    units_listed: n.n, facilities: JSON.parse(p.facilities || '[]'), area: lang === 'ru' ? (p.area_ru || p.area_en) : p.area_en, city: 'Pattaya',
    description: SEO.plain(lang === 'ru' ? (p.description_ru || p.description_en) : p.description_en, 1500),
  };
}
async function pageContext(path, lang) {
  const live = await livePreview(path, lang);
  const seg = path.split('/').filter(Boolean);
  const area = seg.length ? db.prepare('SELECT * FROM areas WHERE slug IN (' + seg.map(() => '?').join(',') + ')').get(...seg) : null;
  return {
    url: langPath(lang, path), lang, current: { title: live.title, description: live.description, h1: live.h1 },
    context: {
      page_kind: kindOf(path), deal: seg[0] === 'rent' ? 'rent' : seg[0] === 'buy' ? 'sale' : undefined,
      property_type: seg.find(s => DICT.type[s]) || undefined,
      area: area ? { name: lang === 'ru' ? area.name_ru || area.name_en : area.name_en, about: SEO.plain(area['intro_' + lang] || area.intro_en, 600) } : undefined,
    },
  };
}
router.post('/ai', express.json(), async (req, res) => {
  const { target = '', lang = 'en', mode = 'meta' } = req.body || {};
  const L = LANGS.includes(lang) ? lang : 'en';
  try {
    const [kind, ref] = [target.slice(0, target.indexOf(':')), target.slice(target.indexOf(':') + 1)];
    let out;
    if (mode === 'translate' && kind === 'listing') {
      const l = db.prepare('SELECT title_en, title_ru, description_en, description_ru FROM listings WHERE id=?').get(ref);
      if (!l) throw Object.assign(new Error('Listing not found'), { status: 404 });
      const from = L === 'ru' ? 'en' : 'ru';
      const src = { title: req.body.title ?? l['title_' + from], description: req.body.description ?? l['description_' + from] };
      if (!src.title && !src.description) throw Object.assign(new Error(`Nothing to translate: ${from.toUpperCase()} is empty`), { status: 400 });
      out = await ai.translate(src, from, L);
    } else if (kind === 'listing') out = await ai.seoMeta(listingFacts(ref, L), L);
    else if (kind === 'project') out = await ai.seoMeta(projectFacts(ref, L), L);
    else if (kind === 'page') out = await ai.seoPage(await pageContext(SEO.normPath(ref), L));
    else throw Object.assign(new Error('Unknown target'), { status: 400 });
    res.json({ ok: true, ...out });
  } catch (e) {
    const status = e.status && e.status < 600 ? e.status : 500;
    res.status(status).json({ ok: false, error: e.message });
  }
});

// ---------- Google Search Console ----------
const gsc = require('../lib/gsc');
router.get('/gsc', adminOnly, async (req, res) => {
  const s = getSettings();
  let sites = [], sitemaps = [], error = null;
  if (gsc.connected()) {
    try {
      sites = await gsc.listSites();
      if (s.gsc_site) sitemaps = await gsc.listSitemaps(s.gsc_site);
    } catch (e) { error = e.message; }
  }
  res.render('admin/seo-gsc', { title: 'SEO', tab: 'gsc', s, c: gsc.creds(s), connected: gsc.connected(), sites, sitemaps, error, redirectUri: gsc.redirectUri(res.locals.baseUrl), noindex: /^(1|true|yes)$/i.test(process.env.NOINDEX || '') });
});
router.post('/gsc/creds', adminOnly, (req, res) => {
  if (req.body.google_client_id != null) setSetting('google_client_id', String(req.body.google_client_id).trim());
  if (String(req.body.google_client_secret || '').trim()) setSetting('google_client_secret', String(req.body.google_client_secret).trim());
  flash(req, 'Google OAuth client saved');
  res.redirect('/admin/seo/gsc');
});
router.get('/gsc/connect', adminOnly, (req, res) => {
  if (!gsc.creds().id) { flash(req, 'Error: add a Google OAuth client first'); return res.redirect('/admin/seo/gsc'); }
  req.session.gscState = require('crypto').randomBytes(16).toString('hex');
  res.redirect(gsc.authUrl(res.locals.baseUrl, req.session.gscState));
});
router.get('/gsc/callback', adminOnly, async (req, res) => {
  try {
    if (req.query.error) throw new Error(req.query.error);
    if (!req.query.state || req.query.state !== req.session.gscState) throw new Error('Session expired, try again');
    delete req.session.gscState;
    const email = await gsc.exchangeCode(String(req.query.code || ''), res.locals.baseUrl);
    flash(req, `Google Search Console connected${email ? ' (' + email + ')' : ''}. Now press “Submit sitemap to Google”.`);
  } catch (e) { flash(req, 'Error: ' + e.message); }
  res.redirect('/admin/seo/gsc');
});
router.post('/gsc/site', adminOnly, (req, res) => { setSetting('gsc_site', String(req.body.site || '')); flash(req, 'Property selected'); res.redirect('/admin/seo/gsc'); });
router.post('/gsc/submit', adminOnly, async (req, res) => {
  try {
    const r = await gsc.submitOwnSitemap(res.locals.baseUrl);
    flash(req, `✅ Sitemap ${r.sitemap} submitted to Google Search Console (${r.site})`);
  } catch (e) { flash(req, 'Error: ' + e.message); }
  res.redirect('/admin/seo/gsc');
});
router.post('/gsc/disconnect', adminOnly, (req, res) => { gsc.disconnect(); flash(req, 'Google Search Console disconnected'); res.redirect('/admin/seo/gsc'); });

// ---------- Claude & MCP ----------
router.get('/mcp', adminOnly, (req, res) => {
  const log = db.prepare('SELECT * FROM change_log ORDER BY id DESC LIMIT 100').all();
  res.render('admin/seo-mcp', { title: 'SEO', tab: 'mcp', s: getSettings(), envToken: !!process.env.MCP_TOKEN, log, aiOn: require('../lib/ai').enabled() });
});
router.post('/mcp', adminOnly, (req, res) => {
  const b = req.body;
  if (b.action === 'generate') { setSetting('mcp_token', 'gw_' + require('crypto').randomBytes(24).toString('base64url')); flash(req, 'New MCP token created — the old one stops working now'); }
  else if (b.action === 'disable') { setSetting('mcp_token', ''); flash(req, 'MCP disabled'); }
  else if (b.action === 'mode') { setSetting('mcp_readonly', b.mcp_readonly === '1' ? '1' : '0'); flash(req, 'Saved'); }
  res.redirect('/admin/seo/mcp');
});

// ---------- Audit ----------
function audit() {
  const live = `status IN ('published','reserved')`;
  const L = sql => db.prepare(sql).all();
  const issues = [];
  const add = (key, label, rows, hint) => issues.push({ key, label, rows, hint });
  add('dup_title_en', 'Listings with duplicate EN titles', L(`SELECT title_en AS t, COUNT(*) n, GROUP_CONCAT(id) ids FROM listings WHERE ${live} GROUP BY title_en HAVING n > 1 ORDER BY n DESC LIMIT 50`), 'Same title = competing pages. Make titles unique (add bedrooms / size / floor) or set a custom meta title.');
  add('no_ru', 'Listings without a Russian title', L(`SELECT id, ref, title_en AS t FROM listings WHERE ${live} AND (title_ru IS NULL OR title_ru='') LIMIT 200`), 'The /ru/ page shows the English title.');
  add('short_desc', 'Listings with a short description (< 300 characters, EN)', L(`SELECT id, ref, title_en AS t, LENGTH(COALESCE(description_en,'')) AS len FROM listings WHERE ${live} AND LENGTH(COALESCE(description_en,'')) < 300 LIMIT 200`), 'Thin content ranks badly. Aim for 600+ characters.');
  add('no_ru_desc', 'Listings without a Russian description', L(`SELECT id, ref, title_en AS t FROM listings WHERE ${live} AND (description_ru IS NULL OR description_ru='') LIMIT 200`), '');
  add('no_photos', 'Published listings without photos', L(`SELECT id, ref, title_en AS t FROM listings l WHERE ${live} AND NOT EXISTS (SELECT 1 FROM listing_photos p WHERE p.listing_id=l.id) LIMIT 200`), 'No image in Google Images / social previews.');
  add('long_meta', 'Custom meta titles longer than 60 characters', L(`SELECT id, ref, COALESCE(meta_title, meta_title_ru) AS t, MAX(LENGTH(COALESCE(meta_title,'')), LENGTH(COALESCE(meta_title_ru,''))) AS len FROM listings WHERE MAX(LENGTH(COALESCE(meta_title,'')), LENGTH(COALESCE(meta_title_ru,''))) > 60 LIMIT 200`), 'Google cuts titles at ~60 characters.');
  add('noindex', 'Listings hidden from search (noindex)', L(`SELECT id, ref, title_en AS t FROM listings WHERE noindex=1 LIMIT 200`), 'Check these are intentional.');
  add('proj_no_desc', 'Projects without a description', L(`SELECT id, name AS t FROM projects WHERE (description_en IS NULL OR description_en='') LIMIT 200`), '');
  add('area_no_text', 'Areas without an SEO text', L(`SELECT id, name_en AS t FROM areas WHERE (seo_en IS NULL OR seo_en='') OR (seo_ru IS NULL OR seo_ru='')`), 'Area landing pages (/buy/jomtien…) need a unique text to rank.');
  add('page_long', 'Page overrides: title > 60 or description > 160 characters', L(`SELECT path, lang, title AS t, LENGTH(COALESCE(title,'')) AS len, LENGTH(COALESCE(description,'')) AS dlen FROM seo_pages WHERE LENGTH(COALESCE(title,'')) > 60 OR LENGTH(COALESCE(description,'')) > 160`), '');
  // redirects that point to pages that don't exist
  const slugs = new Set(db.prepare('SELECT slug FROM listings').all().map(r => '/property/' + r.slug).concat(db.prepare('SELECT slug FROM projects').all().map(r => '/projects/' + r.slug)));
  const broken = db.prepare(`SELECT id, from_path, to_path FROM redirects WHERE to_path LIKE '/property/%' OR to_path LIKE '/ru/property/%' OR to_path LIKE '/projects/_%' OR to_path LIKE '/ru/projects/_%'`).all()
    .filter(r => !slugs.has(SEO.splitLang(r.to_path.split('?')[0]).path)).slice(0, 200);
  add('redirect_broken', 'Redirects that lead to a missing listing / project', broken.map(r => ({ id: r.id, t: `${r.from_path} → ${r.to_path}` })), 'Point them to a search page or delete them.');
  return issues;
}
router.get('/audit', (req, res) => res.render('admin/seo-audit', { title: 'SEO', tab: 'audit', issues: audit() }));

module.exports = router;
module.exports.audit = audit;
module.exports.livePreview = livePreview;
module.exports.kindOf = kindOf;
module.exports.pageContext = pageContext;
