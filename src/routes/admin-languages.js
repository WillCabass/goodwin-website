// Languages: site languages (EN / RU / TH), CMS interface language, interface translations (shipped + AI + manual).
//   POST /admin/lang                  — my CMS language (account menu), any signed-in user, changes only their own setting
//   GET  /admin/languages             — Settings → Languages (rights: settings)
//   POST /admin/languages             — which languages are on the site, default CMS language
//   POST /admin/languages/ai          — translate the missing interface strings with Claude (background)
//   GET  /admin/languages/status.json — progress of that job
//   POST /admin/languages/strings     — save manual corrections
//   POST /admin/ai-translate          — listing / project texts EN → RU + TH for the form (suggestion, nothing is saved)
const express = require('express');
const { db, getSettings, setSetting } = require('../db');
const { LANGS, LANG_META, siteLangs } = require('../i18n');
const UI = require('../lib/ui-i18n');
const ai = require('../lib/ai');
const { need, deny } = require('../lib/perms');
// AI translate in the listing / project form: anyone who can edit listings or the catalogue
const canTexts = (req, res, next) => (req.perms && (req.perms.listings !== 'none' || req.perms.catalog) ? next() : deny(req, res));

const ADMIN_LANGS = ['en', 'ru', 'th'];

// res.locals.uiLang for every CMS page: my choice → company default → English
function uiLang(req, res, next) {
  let lang = null;
  const uid = req.session && req.session.user && req.session.user.id;
  if (uid) { try { lang = (db.prepare('SELECT ui_lang FROM users WHERE id=?').get(uid) || {}).ui_lang; } catch {} }
  if (!ADMIN_LANGS.includes(lang)) lang = ADMIN_LANGS.includes(req.cookies && req.cookies.alang) ? req.cookies.alang : null;
  if (!lang) { const d = getSettings().admin_lang; lang = ADMIN_LANGS.includes(d) ? d : 'en'; }
  Object.assign(res.locals, { uiLang: lang, ADMIN_LANGS, LANG_META, aiOn: ai.enabled() });
  next();
}

const router = express.Router();

router.post('/lang', (req, res) => {
  const lang = ADMIN_LANGS.includes(req.body.lang) ? req.body.lang : 'en';
  res.cookie('alang', lang, { maxAge: 365 * 864e5, sameSite: 'lax', httpOnly: true });
  if (req.session.user) db.prepare('UPDATE users SET ui_lang=? WHERE id=?').run(lang, req.session.user.id);
  const back = String(req.body.back || req.get('referer') || '/admin');
  res.redirect(/^\/(admin|crm)(\/|$|\?)/.test(back.replace(/^https?:\/\/[^/]+/, '')) ? back.replace(/^https?:\/\/[^/]+/, '') : '/admin');
});

router.get('/languages', need('settings'), (req, res) => {
  const S = getSettings();
  const filter = ['missing', 'ai', 'all'].includes(req.query.show) ? req.query.show : 'missing';
  const lang = ADMIN_LANGS.includes(req.query.lang) && req.query.lang !== 'en' ? req.query.lang : 'ru';
  const q = String(req.query.q || '').trim().toLowerCase();
  const dict = UI.dict(lang);
  const aiSet = new Set(db.prepare("SELECT src FROM ui_translations WHERE lang=? AND source='ai'").all(lang).map(r => r.src));
  let rows = UI.strings(lang).map(s => ({ src: s, dst: dict.get(s) || '', ai: aiSet.has(s) }));
  if (filter === 'missing') rows = rows.filter(r => !r.dst);
  if (filter === 'ai') rows = rows.filter(r => r.ai);
  if (q) rows = rows.filter(r => r.src.toLowerCase().includes(q) || r.dst.toLowerCase().includes(q));
  const page = Math.max(1, parseInt(req.query.page, 10) || 1), per = 40;
  const stats = Object.fromEntries(ADMIN_LANGS.filter(l => l !== 'en').map(l => [l, UI.stats(l)]));
  const content = Object.fromEntries(['ru', 'th'].map(l => [l, db.prepare(`SELECT COUNT(*) n, SUM(CASE WHEN COALESCE(title_${l}, '') != '' THEN 1 ELSE 0 END) done FROM listings WHERE status != 'draft'`).get()]));
  res.render('admin/languages', {
    title: 'Languages', section: 'settings', S, siteOn: siteLangs(S), LANGS, stats, content, aiOn: ai.enabled(S), job: UI.job,
    lang, filter, q, page, pages: Math.max(1, Math.ceil(rows.length / per)), total: rows.length, rows: rows.slice((page - 1) * per, page * per),
  });
});

router.post('/languages', need('settings'), (req, res) => {
  const on = [].concat(req.body.site_langs || []).filter(l => LANGS.includes(l));
  setSetting('site_langs', ['en', ...on.filter(l => l !== 'en')].join(','));
  setSetting('admin_lang', ADMIN_LANGS.includes(req.body.admin_lang) ? req.body.admin_lang : 'en');
  req.session.flash = 'Languages saved';
  res.redirect('/admin/languages');
});

router.post('/languages/ai', need('settings'), async (req, res) => {
  const lang = ADMIN_LANGS.includes(req.body.lang) && req.body.lang !== 'en' ? req.body.lang : null;
  if (!lang) return res.redirect('/admin/languages');
  if (!ai.enabled()) { req.session.flash = 'Add a Claude API key in AI first'; return res.redirect('/admin/languages?lang=' + lang); }
  await UI.aiFill(lang, ai);
  res.redirect('/admin/languages?lang=' + lang);
});
router.post('/languages/ai/stop', need('settings'), (req, res) => { UI.job.stop = true; res.redirect('/admin/languages'); });
router.get('/languages/status.json', need('settings'), (req, res) => res.json({ ...UI.job, stats: UI.job.lang ? UI.stats(UI.job.lang) : null }));

router.post('/languages/strings', need('settings'), (req, res) => {
  const lang = ADMIN_LANGS.includes(req.body.lang) && req.body.lang !== 'en' ? req.body.lang : null;
  if (!lang) return res.redirect('/admin/languages');
  const src = [].concat(req.body.src || []), dst = [].concat(req.body.dst || []);
  const dict = UI.dict(lang);
  const changed = src.map((s, i) => [s, String(dst[i] || '').trim()]).filter(([s, v]) => v && v !== (dict.get(UI.norm(s)) || ''));
  UI.save(lang, changed, 'manual');
  req.session.flash = changed.length ? `${changed.length} translation(s) saved` : 'Nothing changed';
  res.redirect(String(req.body.back || '/admin/languages').replace(/^https?:\/\/[^/]+/, ''));
});

// Listing / project form: EN texts → RU and TH suggestions. Rights: whoever can open the form (checked by the form's own route on save).
router.post('/ai-translate', canTexts, express.json({ limit: '1mb' }), async (req, res) => {
  try {
    const b = req.body || {};
    const from = ADMIN_LANGS.includes(b.from) ? b.from : 'en';
    const to = [].concat(b.to || []).filter(l => ADMIN_LANGS.includes(l) && l !== from);
    const fields = {};
    for (const k of ['title', 'description', 'meta_title', 'meta_description', 'h1']) if (b.fields && String(b.fields[k] || '').trim()) fields[k] = String(b.fields[k]).slice(0, 12000);
    if (!to.length) throw Object.assign(new Error('Nothing to translate into'), { status: 400 });
    if (!fields.title && !fields.description) throw Object.assign(new Error('Write the English title or description first'), { status: 400 });
    const out = await ai.translateFields(fields, from, to, b.kind === 'project' ? 'project' : 'listing');
    res.json({ ok: true, from, translations: out });
  } catch (e) { res.status(e.status && e.status < 600 ? e.status : 500).json({ ok: false, error: e.message }); }
});

module.exports = { router, uiLang, ADMIN_LANGS };
