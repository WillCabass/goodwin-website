// CMS → AI: Claude API key & model (AI buttons), MCP server access for Claude, change log, setup guides.
const express = require('express');
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');
const { LANGS } = require('../i18n');
const SEO = require('../lib/seo');
const { livePreview, kindOf } = require('./admin-seo');
const GUIDE = require('../content/setup-guide');

const router = express.Router();
const adminOnly = require('../lib/perms').need('ai'); // Admin → Users → Roles & rights → “AI settings”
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

// ---------- AI: listing texts EN / RU / TH at once ----------
// Uses the current form values (works for unsaved listings too); nothing is saved here.
function describeFacts(f) {
  const n = v => (v === '' || v == null ? undefined : Number(v));
  const area = f.area_id ? db.prepare('SELECT name_en, name_ru FROM areas WHERE id=?').get(f.area_id) : null;
  const proj = f.project_id ? db.prepare('SELECT name, developer, completion_year, floors, facilities FROM projects WHERE id=?').get(f.project_id) : null;
  const amen = [].concat(f.amenities || []).filter(Boolean);
  const d = (g, k) => (k && DICT[g] && DICT[g][k] ? DICT[g][k].en : k || undefined);
  return {
    deal: f.deal, type: d('type', f.type), bedrooms: n(f.bedrooms), bathrooms: n(f.bathrooms), size_sqm: n(f.area_sqm), land_sqm: n(f.land_sqm),
    floor: n(f.floor), floors_in_building: n(f.floors_total), view: f.view || undefined, furnished: f.furnished || undefined,
    ownership: f.deal === 'rent' ? undefined : d('ownership', f.ownership), pet_friendly: f.pet_friendly ? true : undefined,
    price_thb: f.deal === 'rent' ? undefined : n(f.price_sale), rent_thb_per_month: n(f.price_rent),
    amenities: amen.map(a => d('amenity', a)), area: area ? area.name_en : undefined, city: 'Pattaya',
    project: proj ? { name: proj.name, developer: proj.developer || undefined, completion_year: proj.completion_year || undefined, floors: proj.floors || undefined, facilities: JSON.parse(proj.facilities || '[]') } : undefined,
    current_title_en: f.title_en || undefined, current_description_en: SEO.plain(f.description_en || '', 3000) || undefined,
    current_title_ru: f.title_ru || undefined, current_description_ru: SEO.plain(f.description_ru || '', 3000) || undefined,
    agent_notes: f.ai_notes || undefined,
  };
}
router.post('/describe', express.json({ limit: '1mb' }), async (req, res) => {
  try {
    const f = (req.body && req.body.form) || {};
    if (!f.type && !f.title_en && !f.description_en && !f.ai_notes) throw Object.assign(new Error('Fill in at least the type, bedrooms and area, or write a few notes'), { status: 400 });
    res.json({ ok: true, ...(await ai.describeListing(describeFacts(f))) });
  } catch (e) { res.status(e.status && e.status < 600 ? e.status : 500).json({ ok: false, error: e.message }); }
});

// ---------- AI: one-button autofill of a new listing (title / pasted text / photos → all fields) ----------
// Returns values for the form only; the client fills empty fields (or all, if asked). Nothing is saved here.
router.post('/autofill', express.json({ limit: '12mb' }), async (req, res) => {
  try {
    const b = req.body || {};
    const f = b.form || {};
    const text = String(b.text || '').slice(0, 8000).trim();
    const images = [].concat(b.images || []).slice(0, 4).map(String)
      .map(u => /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(u)).filter(Boolean)
      .map(m => ({ media_type: m[1], data: m[2] })).filter(i => i.data.length < 3e6);
    if (!text && !f.title_en && !images.length) throw Object.assign(new Error('Write a title or paste any text about the property (or add photos) first'), { status: 400 });
    const areas = db.prepare('SELECT id, name_en FROM areas ORDER BY name_en').all();
    const projects = db.prepare('SELECT id, name FROM projects').all();
    const facts = describeFacts(f);
    const filled = Object.fromEntries(Object.entries(facts).filter(([k, v]) => v !== undefined && !(Array.isArray(v) && !v.length) && k !== 'city' && k !== 'agent_notes'));
    const opts = { types: Object.keys(DICT.type), views: Object.keys(DICT.view), furnished: Object.keys(DICT.furnished), ownership: Object.keys(DICT.ownership), amenities: Object.keys(DICT.amenity), areas: areas.map(a => a.name_en) };
    const r = await ai.autofillListing({ city: 'Pattaya, Thailand', text_from_agent: text || undefined, agent_notes: f.ai_notes || undefined, filled_fields: filled,
      amenity_names: Object.fromEntries(opts.amenities.map(k => [k, DICT.amenity[k].en])) }, opts, images);
    // names → ids
    const norm = v => String(v || '').toLowerCase().replace(/[^a-z0-9а-яё]+/g, ' ').trim();
    const area = r.area && areas.find(a => norm(a.name_en) === norm(r.area));
    let project = null;
    if (r.project) {
      const n = norm(r.project);
      project = projects.find(p => norm(p.name) === n) || projects.filter(p => norm(p.name).length > 4 && (n.includes(norm(p.name)) || norm(p.name).includes(n))).sort((a, b) => b.name.length - a.name.length)[0] || null;
    }
    const out = { ...r, area_id: area ? area.id : null, area_name: area ? area.name_en : null, project_id: project ? project.id : null, project_name: project ? project.name : null,
      slug: r.title_en ? require('../lib/util').slugify(r.title_en) : null };
    delete out.area; delete out.project;
    res.json({ ok: true, ...out });
  } catch (e) { res.status(e.status && e.status < 600 ? e.status : 500).json({ ok: false, error: e.message }); }
});

// ---------- AI: draft reply to a lead (UI: lead card in CRM; fallback page /admin/ai/reply?lead=ID) ----------
const STATUS_TXT = { published: 'available', reserved: 'reserved', sold: 'sold', rented: 'rented out', draft: 'not published' };
function listingBrief(l, base) {
  return { id: l.id, ref: l.ref, title: l.title_en, title_ru: l.title_ru || undefined, deal: l.deal, type: l.type, bedrooms: l.bedrooms, size_sqm: l.area_sqm,
    price_thb: l.price_sale || undefined, rent_thb_month: l.price_rent || undefined, area: l.area_en, status: STATUS_TXT[l.status] || l.status, url: base + '/property/' + l.slug };
}
function replyContext(leadId, base, channel, tone, req) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!lead || (req && !require('../lib/perms').canSeeLead(req.perms, req.me, lead))) throw Object.assign(new Error('Lead not found'), { status: 404 });
  const q = `SELECT l.*, a.name_en AS area_en FROM listings l LEFT JOIN areas a ON a.id=l.area_id`;
  const listing = lead.listing_id ? db.prepare(q + ' WHERE l.id=?').get(lead.listing_id) : null;
  let similar = [];
  if (listing) {
    similar = db.prepare(q + ` WHERE l.status='published' AND l.id<>? AND l.deal=? AND l.type=? AND ABS(l.bedrooms-?)<=1
      ORDER BY (l.area_id IS ?) DESC, ABS(COALESCE(l.price_sale,l.price_rent,0) - ?) LIMIT 5`).all(listing.id, listing.deal, listing.type, listing.bedrooms || 0, listing.area_id, listing.price_sale || listing.price_rent || 0);
  } else {
    similar = db.prepare(q + ` WHERE l.status='published' ORDER BY l.featured DESC, l.views DESC LIMIT 5`).all();
  }
  const s = getSettings();
  const agent = db.prepare('SELECT name, phone, whatsapp, line_id FROM users WHERE id=?').get(lead.assigned_to || (listing && listing.agent_id) || 0);
  const ctx = {
    channel, tone,
    lead: { name: lead.name || undefined, message: lead.message || undefined, form: lead.kind, preferred_messenger: lead.messenger || undefined, lang: lead.lang || undefined, created_at: lead.created_at, page: lead.page_url || undefined },
    listing: listing ? listingBrief(listing, base) : undefined,
    similar: similar.map(l => listingBrief(l, base)),
    agent: { name: agent ? agent.name : (s.company_name || 'Goodwin Properties') + ' team', phone: (agent && agent.phone) || s.phone || undefined },
    company: { name: s.company_name || 'Goodwin Properties', phone: s.phone || undefined, whatsapp: s.whatsapp || undefined, website: base },
  };
  return { lead, ctx };
}
async function leadReply(req) {
  const b = { ...req.query, ...(req.body || {}) };
  const ld = db.prepare('SELECT phone, email, messenger FROM leads WHERE id=?').get(parseInt(b.lead_id || b.lead, 10)) || {};
  const m = ld.messenger || '';
  const channel = ['whatsapp', 'line', 'telegram', 'email', 'sms'].includes(b.channel) ? b.channel
    : /line/i.test(m) ? 'line' : /telegram/i.test(m) ? 'telegram' : !ld.phone && ld.email ? 'email' : 'whatsapp';
  const tone = ['friendly', 'formal', 'short'].includes(b.tone) ? b.tone : 'friendly';
  const { lead, ctx } = replyContext(parseInt(b.lead_id || b.lead, 10), res_base(req), channel, tone === 'short' ? 'friendly, very short (max 60 words)' : tone, req);
  const out = await ai.leadReply(ctx);
  const byRef = new Map(ctx.similar.concat(ctx.listing ? [ctx.listing] : []).map(x => [String(x.ref), x]));
  const suggested = (out.suggested_refs || []).map(r => byRef.get(String(r))).filter(Boolean);
  return { lead, channel, out, suggested };
}
const res_base = req => process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;
// Same answer for the site admin and for /crm/leads/:id/ai-reply (the CRM can live on another host name)
async function leadReplyJson(req, res) {
  try {
    const { channel, out, suggested } = await leadReply(req);
    res.json({ ok: true, channel, lang: out.lang, subject: out.subject || undefined, text: out.text,
      suggested_listing_ids: suggested.map(x => x.id), suggested: suggested.map(x => ({ id: x.id, ref: x.ref, title: x.title, url: x.url })) });
  } catch (e) { res.status(e.status && e.status < 600 ? e.status : 500).json({ ok: false, error: e.message }); }
}
router.post('/lead-reply', express.json(), leadReplyJson);
router.leadReplyJson = leadReplyJson;
router.get('/reply', async (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(req.query.lead);
  if (!lead || !require('../lib/perms').canSeeLead(req.perms, req.me, lead)) return res.status(404).send('Lead not found');
  let r = null, error = null;
  if (req.query.go) { try { r = await leadReply(req); } catch (e) { error = e.message; } }
  res.render('admin/ai-reply', { title: 'Leads', lead, r, error, q: req.query, aiOn: ai.enabled() });
});

// ---------- AI: bulk texts for many listings ----------
// Fills only EMPTY fields (EN description, RU, TH) — never overwrites text a person wrote. Runs in the background.
const bulk = { running: false, done: 0, total: 0, errors: 0, last: '', started: null, stop: false };
function bulkQuery(kind) {
  const w = { ru: "(l.title_ru IS NULL OR l.title_ru='' OR l.description_ru IS NULL OR l.description_ru='')",
    th: "(l.title_th IS NULL OR l.title_th='' OR l.description_th IS NULL OR l.description_th='')",
    short: "(l.description_en IS NULL OR LENGTH(l.description_en) < 300)" }[kind] || '1=0';
  return `FROM listings l WHERE l.status IN ('published','reserved') AND ${w}`;
}
router.get('/bulk', adminOnly, (req, res) => {
  const counts = Object.fromEntries(['short', 'ru', 'th'].map(k => [k, db.prepare('SELECT COUNT(*) n ' + bulkQuery(k)).get().n]));
  res.render('admin/ai-bulk', { title: 'AI', tab: 'bulk', counts, bulk, aiOn: ai.enabled(), s: getSettings() });
});
router.get('/bulk/status', adminOnly, (req, res) => res.json(bulk));
router.post('/bulk/stop', adminOnly, (req, res) => { bulk.stop = true; res.redirect('/admin/ai/bulk'); });
router.post('/bulk/start', adminOnly, (req, res) => {
  if (bulk.running) return res.redirect('/admin/ai/bulk');
  if (!ai.enabled()) { flash(req, 'Add the Claude API key first'); return res.redirect('/admin/ai'); }
  const kind = ['short', 'ru', 'th'].includes(req.body.kind) ? req.body.kind : 'ru';
  const limit = Math.max(1, Math.min(2000, parseInt(req.body.limit, 10) || 20));
  const ids = db.prepare('SELECT l.id ' + bulkQuery(kind) + ' ORDER BY l.views DESC, l.id DESC LIMIT ?').all(limit).map(r => r.id);
  Object.assign(bulk, { running: true, done: 0, total: ids.length, errors: 0, last: '', started: new Date().toISOString(), stop: false, kind });
  (async () => {
    for (const id of ids) {
      if (bulk.stop) break;
      try {
        const l = db.prepare('SELECT * FROM listings WHERE id=?').get(id);
        const out = await ai.describeListing(describeFacts({ ...l, amenities: JSON.parse(l.amenities || '[]') }));
        const set = {};
        const empty = k => !String(l[k] || '').trim();
        if (kind === 'short') { set.description_en = out.description_en; if (empty('title_en') || l.title_en === 'Untitled') set.title_en = out.title_en; }
        for (const lg of ['ru', 'th']) for (const f of ['title', 'description']) if (empty(f + '_' + lg)) set[f + '_' + lg] = out[f + '_' + lg];
        if (Object.keys(set).length) {
          db.prepare(`UPDATE listings SET ${Object.keys(set).map(k => k + '=@' + k).join(',')}, updated_at=datetime('now') WHERE id=@id`).run({ ...set, id });
          db.prepare('INSERT INTO change_log (source, action, target, detail) VALUES (?,?,?,?)').run('ai-bulk', 'listing texts', 'listing:' + id, Object.keys(set).join(', '));
        }
        bulk.last = l.ref + ' — ' + (out.title_en || '');
      } catch (e) { bulk.errors++; bulk.last = 'Error: ' + e.message; if (/not set up|401|authentication/i.test(e.message)) break; }
      bulk.done++;
    }
    bulk.running = false;
  })();
  res.redirect('/admin/ai/bulk');
});

// ---------- Built-in AI bots: site assistant + CMS copilot ----------
const A = require('../lib/assistant');
router.post('/chat', (req, res) => A.handleAdmin(req, res).catch(e => { console.error(e); if (!res.headersSent) res.status(500).json({ ok: false, error: e.message }); else res.end(); }));
const SITE_KEYS = ['bot_site_name', 'bot_site_avatar', 'bot_site_greeting_en', 'bot_site_greeting_ru', 'bot_site_chips_en', 'bot_site_chips_ru', 'bot_site_instructions', 'bot_site_faq',
  'bot_site_model', 'bot_site_effort', 'bot_site_position', 'bot_site_pages', 'bot_site_teaser', 'bot_site_rate_hour', 'bot_site_daily_chats', 'bot_site_month_usd', 'bot_site_max_turns'];
const ADMIN_KEYS = ['bot_admin_name', 'bot_admin_model', 'bot_admin_effort', 'bot_admin_instructions', 'bot_admin_month_usd'];
const CHECKS = { site: ['bot_site_enabled', 'bot_site_leads', 'bot_site_mobile'], admin: ['bot_admin_enabled', 'bot_admin_write'] };
router.get('/assistants', adminOnly, (req, res) => {
  const stat = bot => db.prepare(`SELECT COUNT(*) chats, COALESCE(SUM(turns),0) msgs, COALESCE(SUM(cost_usd),0) cost, COALESCE(SUM(lead_id IS NOT NULL),0) leads FROM ai_chats WHERE bot=? AND updated_at >= datetime('now','start of month')`).get(bot);
  res.render('admin/ai-assistants', { title: 'AI', tab: 'assistants', c: A.cfg(), M: A.MODELS, aiOn: A.keyOn(), stats: { site: stat('site'), admin: stat('admin') }, D: A.DEFAULTS });
});
router.post('/assistants', adminOnly, (req, res) => {
  const b = req.body, bot = b.bot === 'admin' ? 'admin' : 'site';
  for (const k of bot === 'site' ? SITE_KEYS : ADMIN_KEYS) if (k in b) setSetting(k, String(b[k] ?? '').slice(0, 20000).replace(/\r\n/g, '\n'));
  for (const k of CHECKS[bot]) setSetting(k, b[k] ? '1' : '0');
  if (b.reset_texts) for (const k of ['bot_site_greeting_en', 'bot_site_greeting_ru', 'bot_site_chips_en', 'bot_site_chips_ru']) setSetting(k, A.DEFAULTS[k]);
  flash(req, bot === 'site' ? (b.bot_site_enabled ? '✅ Site assistant saved — it is on the site now' : 'Site assistant saved — switched off') : (b.bot_admin_enabled ? '✅ CMS assistant saved' : 'CMS assistant switched off'));
  res.redirect('/admin/ai/assistants#' + bot);
});
router.post('/assistants/toggle', adminOnly, (req, res) => {
  const k = req.body.bot === 'admin' ? 'bot_admin_enabled' : 'bot_site_enabled';
  setSetting(k, A.cfg()[k] === '1' ? '0' : '1');
  res.redirect('/admin/ai/assistants');
});
router.get('/chats', adminOnly, (req, res) => {
  const bot = ['site', 'admin'].includes(req.query.bot) ? req.query.bot : 'site';
  const w = ['c.bot=@bot'], p = { bot };
  if (req.query.leads) w.push('c.lead_id IS NOT NULL');
  if (req.query.q) { w.push('c.transcript LIKE @q'); p.q = '%' + req.query.q + '%'; }
  const rows = db.prepare(`SELECT c.id, c.cid, c.lang, c.page_url, c.turns, c.cost_usd, c.lead_id, c.created_at, c.updated_at, c.model, u.name AS user_name,
    substr(c.transcript, 1, 600) AS head FROM ai_chats c LEFT JOIN users u ON u.id=c.user_id WHERE ${w.join(' AND ')} ORDER BY c.updated_at DESC LIMIT 200`).all(p);
  for (const r of rows) { const m = r.head.match(/"text":"((?:[^"\\]|\\.)*)/); try { r.first = m ? JSON.parse('"' + m[1] + '"') : ''; } catch { r.first = m ? m[1] : ''; } }
  const sel = req.query.id ? db.prepare('SELECT c.*, u.name AS user_name FROM ai_chats c LEFT JOIN users u ON u.id=c.user_id WHERE c.id=?').get(req.query.id) : null;
  if (sel) sel.items = JSON.parse(sel.transcript || '[]');
  res.render('admin/ai-chats', { title: 'AI', tab: 'chats', bot, rows, sel, q: req.query });
});
router.post('/chats/:id/delete', adminOnly, (req, res) => { db.prepare('DELETE FROM ai_chats WHERE id=?').run(req.params.id); flash(req, 'Conversation deleted'); res.redirect('/admin/ai/chats?bot=' + (req.body.bot || 'site')); });

module.exports = router;
