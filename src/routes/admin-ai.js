// CMS → AI: Claude API key & model (AI buttons), MCP server access for Claude, change log, setup guides.
const express = require('express');
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');
const { LANGS } = require('../i18n');
const SEO = require('../lib/seo');
const { livePreview, kindOf } = require('./admin-seo');
const GUIDE = require('../content/setup-guide');

const router = express.Router();
const adminOnly = (req, res, next) => req.session.user.role === 'admin' ? next() : res.status(403).send('Admins only');
const flash = (req, msg) => { req.session.flash = msg; };
const langPath = (l, p) => (l === 'en' ? p : '/' + l + (p === '/' ? '' : p));
const guide = id => GUIDE.find(g => g.id === id);

// ---------- AI assistant (key, model) ----------
router.get('/', adminOnly, (req, res) => {
  const ai = require('../lib/ai');
  res.render('admin/ai-assistant', { title: 'AI', tab: 'assistant', s: getSettings(), aiOn: ai.enabled(), envKey: !!process.env.ANTHROPIC_API_KEY, g: guide('ai') });
});
router.post('/', adminOnly, (req, res) => {
  const b = req.body;
  if (String(b.anthropic_api_key || '').trim()) setSetting('anthropic_api_key', String(b.anthropic_api_key).trim());
  if (b.anthropic_api_key_clear) setSetting('anthropic_api_key', '');
  for (const k of ['ai_model', 'ai_effort']) if (b[k]) setSetting(k, String(b[k]));
  flash(req, 'AI settings saved');
  res.redirect('/admin/ai');
});
router.post('/test', adminOnly, async (req, res) => {
  try {
    const r = await require('../lib/ai').seoMeta({ kind: 'test page', url: '/', title: 'Condos for sale in Jomtien, Pattaya', city: 'Pattaya' }, 'en');
    flash(req, '✅ AI works. Sample title: ' + r.title);
  } catch (e) { flash(req, 'Error: ' + e.message); }
  res.redirect('/admin/ai');
});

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
router.post('/generate', express.json(), async (req, res) => {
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

// ---------- Claude & MCP ----------
router.get('/mcp', adminOnly, (req, res) => {
  const log = db.prepare('SELECT * FROM change_log ORDER BY id DESC LIMIT 100').all();
  const g = guide('mcp');
  res.render('admin/ai-mcp', { title: 'AI', tab: 'mcp', s: getSettings(), envToken: !!process.env.MCP_TOKEN, log, g, aiOn: require('../lib/ai').enabled() });
});
router.post('/mcp', adminOnly, (req, res) => {
  const b = req.body;
  if (b.action === 'generate') { setSetting('mcp_token', 'gw_' + require('crypto').randomBytes(24).toString('base64url')); flash(req, 'New MCP token created — the old one stops working now'); }
  else if (b.action === 'disable') { setSetting('mcp_token', ''); flash(req, 'MCP disabled'); }
  else if (b.action === 'mode') { setSetting('mcp_readonly', b.mcp_readonly === '1' ? '1' : '0'); flash(req, 'Saved'); }
  res.redirect('/admin/ai/mcp');
});


// ---------- Chat bots (widgets + incoming leads via JSON) ----------
const bots = require('../lib/bots');
router.get('/bots', adminOnly, (req, res) => {
  const all = bots.list();
  const edit = req.query.edit === 'new' ? { id: '', name: '', provider: req.query.provider || 'chatfuel', enabled: true, code: '', langs: ['en', 'ru'], pages: 'all', device: 'all', delay: 0 } : all.find(b => b.id === req.query.edit) || null;
  const leads = db.prepare(`SELECT id, created_at, name, phone, email, messenger, utm_source FROM leads WHERE kind='chatbot' ORDER BY id DESC LIMIT 10`).all();
  res.render('admin/ai-bots', { title: 'AI', tab: 'bots', bots: all, edit, P: bots, token: bots.token(), json: bots.exportJson(), leads });
});
router.post('/bots/save', adminOnly, (req, res) => {
  const b = req.body;
  if (!String(b.code || '').trim()) { flash(req, 'Paste the install code from the bot service'); return res.redirect('/admin/ai/bots?edit=' + (b.id || 'new')); }
  const x = bots.upsert({ ...b, enabled: !!b.enabled, langs: [].concat(b.langs || []) });
  flash(req, `Saved “${x.name}” — ${x.enabled ? 'it is now on the site' : 'it is switched off'}`);
  res.redirect('/admin/ai/bots');
});
router.post('/bots/:id/toggle', adminOnly, (req, res) => {
  const x = bots.list().find(b => b.id === req.params.id);
  if (x) bots.upsert({ ...x, enabled: !x.enabled });
  res.redirect('/admin/ai/bots');
});
router.post('/bots/:id/delete', adminOnly, (req, res) => { bots.remove(req.params.id); flash(req, 'Bot removed from the site'); res.redirect('/admin/ai/bots'); });
router.post('/bots/import', adminOnly, (req, res) => {
  try { const n = bots.importJson(String(req.body.json || ''), req.body.mode === 'replace' ? 'replace' : 'add'); flash(req, `Imported ${n} bot(s)`); }
  catch (e) { flash(req, 'Import error: ' + e.message); }
  res.redirect('/admin/ai/bots');
});
router.get('/bots.json', adminOnly, (req, res) => { res.attachment('chat-bots.json').type('json').send(bots.exportJson()); });
router.post('/bots/token', adminOnly, (req, res) => {
  if (req.body.action === 'disable') { setSetting('bot_api_token', ''); flash(req, 'Incoming bot leads switched off'); }
  else { bots.newToken(); flash(req, 'New token created — update it in your bot (the old one stops working now)'); }
  res.redirect('/admin/ai/bots#api');
});

module.exports = router;
