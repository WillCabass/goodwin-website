// Standalone CRM at /crm — a separate, simplified Kommo-style workspace for agents (pipeline, lead card with
// feed, tasks, contacts, chats, stats). Same sign-in, rights and data as the site admin; every screen has a big
// "Back to website admin" button. Data helpers: src/lib/crm-app.js. Interface strings are English and are
// translated by src/lib/ui-i18n.js (RU / TH dictionaries in src/locales/*.json).
const express = require('express');
const { db, getSettings } = require('../db');
const crm = require('../lib/crm');
const T = require('../lib/crm-tasks');
const A = require('../lib/crm-app');
const Tags = require('../lib/crm-tags');
const Deals = require('../lib/deals');
const perms = require('../lib/perms');
const security = require('./admin-security');
const { toInt } = require('../lib/util');

const router = express.Router();

// ---------- sign-in, language, rights ----------
router.use(require('./admin-languages').uiLang);
router.use((req, res, next) => {
  if (!req.session.user) {
    // come back here after signing in (read once by admin-security.startSession)
    res.cookie('gw_next', req.originalUrl.slice(0, 300), { maxAge: 15 * 60e3, sameSite: 'lax', httpOnly: true });
    return res.redirect('/admin/login');
  }
  const hrs = req.session.remember ? 720 : Math.min(720, Math.max(1, parseInt(getSettings().session_hours, 10) || 12));
  req.session.cookie.maxAge = hrs * 3600 * 1000;
  res.locals.flash = req.session.flash; delete req.session.flash;
  next();
});
router.use(security.enforce); // sets req.me, sends to /admin/security if 2FA is required
router.use((req, res, next) => {
  req.perms = perms.of(req.me);
  res.locals.me = req.me;
  res.locals.perms = req.perms;
  res.locals.roleName = perms.role(req.me.role)?.name || req.me.role;
  if (!['all', 'own'].includes(req.perms.leads)) {
    res.status(403);
    return render(req, res, 'no-access', { title: 'No access', counters: {} });
  }
  req.own = req.perms.leads === 'own' ? req.me.id : null;
  next();
});

const actor = req => req.me.name || 'CRM';
const flash = (req, msg) => { req.session.flash = msg; };
const wantsJson = req => req.xhr || String(req.get('accept') || '').includes('application/json');
const agents = () => db.prepare('SELECT id, name FROM users WHERE active=1 ORDER BY name').all();
const SL = k => crm.statusLabel(k);
function render(req, res, name, data) {
  res.render('crm/' + name, {
    A, crm, SL, STATUSES: crm.STATUSES, LOST_REASONS: crm.LOST_REASONS, CHANNELS: crm.CHANNELS,
    counters: A.counters(req.own), section: data.section || name, canSettings: !!req.perms.crm,
    baht: v => (v ? '฿' + Number(v).toLocaleString('en-US') : ''),
    initials: n => String(n || '?').split(/\s+/).filter(Boolean).map(x => x[0]).join('').slice(0, 2).toUpperCase() || '?',
    ...data,
  });
}
// a lead the person can't see answers like a missing one
function lead(req, res) {
  const l = crm.getLead(Number(req.params.id));
  if (!l || !perms.canSeeLead(req.perms, req.me, l)) { res.status(404); render(req, res, 'not-found', { title: 'Not found' }); return null; }
  return l;
}
// task due: 1h | today | tomorrow | 3d | 7d | custom (due_local in the site time zone)
function dueFrom(b) {
  const I = require('../lib/integrations');
  const add = m => new Date(Date.now() + m * 60e3).toISOString().replace('T', ' ').slice(0, 19);
  const localDay = (days, hh) => I.localToUtc(I.utcToLocal(add(days * 1440)).slice(0, 10) + `T${hh}:00`);
  switch (b.due) {
    case '1h': return add(60);
    case 'today': { const t = localDay(0, '18:00'); return t > add(0) ? t : add(60); }
    case 'tomorrow': return localDay(1, '10:00');
    case '3d': return localDay(3, '10:00');
    case '7d': return localDay(7, '10:00');
    default: return I.localToUtc(b.due_local) || add(60);
  }
}

// ---------- pipeline ----------
router.get('/', (req, res) => {
  const f = { q: String(req.query.q || '').trim().slice(0, 100), agent: req.own ? '' : (req.query.agent === 'me' ? req.me.id : (req.query.agent === 'none' ? 'none' : toInt(req.query.agent) || '')), channel: crm.CHANNELS[req.query.channel] ? req.query.channel : '', days: [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : '', view: req.query.view === 'list' ? 'list' : 'board', status: crm.STATUS_KEYS.includes(req.query.status) ? req.query.status : '', tag: toInt(req.query.tag) || '' };
  const data = f.view === 'list' ? { rows: A.list({ own: req.own, ...f }) } : A.board({ own: req.own, ...f });
  render(req, res, 'pipeline', { title: 'Leads', section: 'pipeline', f, rawAgent: req.query.agent || '', ...data, agents: agents(), tags: Tags.all() });
});

// drag a card to another stage (JSON) or change the stage from the card (form)
router.post('/leads/:id/stage', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const b = req.body || {};
  if (!crm.STATUS_KEYS.includes(b.status)) return wantsJson(req) ? res.status(400).json({ ok: false, error: 'Unknown stage' }) : res.redirect('/crm/leads/' + l.id);
  const patch = { status: b.status };
  if (b.status === 'lost') patch.lost_reason = b.lost_reason || 'other';
  const u = crm.update(l.id, patch, actor(req));
  if (wantsJson(req)) return res.json({ ok: true, status: u.status });
  res.redirect('/crm/leads/' + l.id);
});

// quick add (top of the "New" column, or the "+ Lead" button)
router.post('/leads', (req, res) => {
  const b = req.body || {};
  if (!String(b.name || '').trim() && !String(b.phone || '').trim() && !String(b.email || '').trim()) {
    flash(req, 'Enter a name, phone or e-mail'); return res.redirect('/crm');
  }
  const id = crm.create({ name: b.name, phone: b.phone, email: b.email, message: b.message, utm_source: b.source || null, utm_medium: b.source ? 'offline' : null, kind: 'enquiry' }, actor(req), 'manual');
  const to = req.perms.leads_manage && b.assigned_to ? toInt(b.assigned_to) : req.me.id;
  db.prepare('UPDATE leads SET assigned_to=? WHERE id=?').run(to || req.me.id, id);
  crm.onCreated(id, actor(req)).catch(() => {}); // channel, timeline, follow-up plan, webhooks (sync part runs now)
  A.saveProfile(id, { want: b.want, deal_value: b.deal_value }, actor(req));
  if (crm.STATUS_KEYS.includes(b.status) && b.status !== 'new') crm.update(id, { status: b.status }, actor(req));
  if (wantsJson(req)) return res.json({ ok: true, id });
  res.redirect('/crm/leads/' + id);
});

// ---------- tags ----------
// add one or more tags (comma separated) to a lead, or take one off
router.post('/leads/:id/tags', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const b = req.body || {};
  if (b.remove) Tags.remove(l.id, toInt(b.remove), actor(req));
  else for (const n of String(b.name || '').split(',').slice(0, 10)) Tags.add(l.id, n, actor(req));
  if (wantsJson(req)) return res.json({ ok: true, tags: Tags.forLead(l.id) });
  res.redirect('/crm/leads/' + l.id + '#tags');
});
// bulk actions from the list view: tag / untag / stage / agent for the ticked leads
router.post('/bulk', (req, res) => {
  const b = req.body || {};
  const ids = [].concat(b.ids || []).map(Number).filter(Boolean).slice(0, 500);
  const back = typeof b.back === 'string' && /^\/crm(\?|$)/.test(b.back) ? b.back : '/crm?view=list';
  let n = 0;
  for (const id of ids) {
    const l = crm.getLead(id);
    if (!l || !perms.canSeeLead(req.perms, req.me, l)) continue;
    if (b.action === 'tag' && String(b.tag || '').trim()) { Tags.add(id, b.tag, actor(req)); n++; }
    else if (b.action === 'untag' && toInt(b.tag_id)) { Tags.remove(id, toInt(b.tag_id), actor(req)); n++; }
    else if (b.action === 'stage' && crm.STATUS_KEYS.includes(b.status)) { crm.update(id, b.status === 'lost' ? { status: 'lost', lost_reason: 'other' } : { status: b.status }, actor(req)); n++; }
    else if (b.action === 'agent' && req.perms.leads_manage) { crm.update(id, { assigned_to: toInt(b.agent) || null }, actor(req)); n++; }
  }
  flash(req, n ? `Done: ${n}` : 'Nothing changed');
  res.redirect(back);
});
// tag list: rename, recolour, delete (CRM settings right)
router.get('/tags', (req, res) => render(req, res, 'tags', { title: 'Tags', section: 'tags', tags: Tags.all(), palette: Tags.PALETTE }));
router.post('/tags', (req, res) => {
  if (!req.perms.crm) return res.redirect('/crm/tags');
  const b = req.body || {};
  if (b.add) Tags.ensure(b.add);
  else if (b.delete) Tags.destroy(toInt(b.delete));
  else if (toInt(b.id)) Tags.update(toInt(b.id), { name: b.name, color: b.color });
  flash(req, 'Saved');
  res.redirect('/crm/tags');
});

// ---------- channels: Messenger, Instagram, WhatsApp, Telegram bot, TikTok lead forms (CRM settings right) ----------
const Ch = require('../lib/crm-channels');
const needSettings = (req, res, next) => (req.perms.crm ? next() : (res.status(403), render(req, res, 'no-access', { title: 'No access' })));
router.get('/channels', needSettings, (req, res) => {
  const S = getSettings();
  render(req, res, 'channels', {
    title: 'Channels', section: 'channels', st: Ch.status(S), c: Ch.conf(S), mask: Ch.mask, base: res.locals.baseUrl.replace(/\/$/, ''),
    tgToken: S.alerts_tg_token || S.telegram_bot_token || '', https: /^https:/.test(res.locals.baseUrl),
  });
});
router.post('/channels', needSettings, (req, res) => {
  Ch.save(req.body || {});
  flash(req, 'Saved');
  res.redirect('/crm/channels#' + (String(req.body.back || '').replace(/[^a-z]/g, '') || ''));
});
router.post('/channels/check/:ch', needSettings, async (req, res) => {
  try { const who = await Ch.check(req.params.ch); flash(req, `✅ Connected: ${who}`); } catch (e) { flash(req, 'Error: ' + e.message); }
  res.redirect('/crm/channels#' + req.params.ch.replace(/[^a-z]/g, ''));
});
router.post('/channels/telegram', needSettings, async (req, res) => {
  const { setSetting } = require('../db');
  const tok = String((req.body || {}).token || '').trim();
  if (tok) setSetting('alerts_tg_token', tok.slice(0, 200));
  try { const u = await require('../lib/alerts').connectTelegram(res.locals.baseUrl); flash(req, `✅ Telegram bot @${u} connected`); } catch (e) { flash(req, 'Telegram error: ' + e.message); }
  res.redirect('/crm/channels#telegram');
});

// ---------- lead card ----------
const popSel = req => { const t = req.session.selText; delete req.session.selText; return t || ''; };
router.get('/leads/:id', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const full = db.prepare(`SELECT ld.*, u.name AS agent FROM leads ld LEFT JOIN users u ON u.id=ld.assigned_to WHERE ld.id=?`).get(l.id);
  // opening the card of a new lead counts as "seen": nothing changes, the agent moves it on by hand like in Kommo
  render(req, res, 'lead', {
    title: full.name || 'Lead #' + full.id, section: 'pipeline', l: full, feed: A.feed(l.id), tasks: T.forLead(l.id).filter(t => !t.done_at),
    objects: A.objects(l.id), matches: A.matches(full), same: A.sameContact(full), chat: A.chatOf(l.id), agents: agents(),
    tz: require('../lib/integrations'), canAssign: !!req.perms.leads_manage, vw: require('../lib/integrations').viewingInfo(l.id), selText: popSel(req), tags: Tags.forLead(l.id), allTags: Tags.all(),
    DEAL_STAGES: Deals.STAGES, dealCommission: Deals.commission(full), dealPct: Deals.defaultPct(), aiReady: require('../lib/ai').enabled(), canAi: !!req.perms.ai,
  });
});
router.post('/leads/:id', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const b = { ...(req.body || {}) };
  if (b.assigned_to !== undefined) { if (!req.perms.leads_manage) delete b.assigned_to; else b.assigned_to = toInt(b.assigned_to) || null; }
  A.saveProfile(l.id, b, actor(req));
  if (wantsJson(req)) return res.json({ ok: true });
  flash(req, 'Saved');
  res.redirect('/crm/leads/' + l.id);
});
router.post('/leads/:id/note', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const text = String(req.body.text || '').trim();
  if (text) {
    crm.logEvent(l.id, 'note', text.slice(0, 2000), actor(req));
    db.prepare(`UPDATE leads SET updated_at=datetime('now') WHERE id=?`).run(l.id);
    try { require('../lib/tg-notify').onNote(l.id, text, actor(req)); } catch {}
  }
  res.redirect('/crm/leads/' + l.id + '#feed-end');
});
router.post('/leads/:id/task', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const b = req.body || {};
  const to = req.perms.leads_manage && b.assigned_to ? toInt(b.assigned_to) : undefined;
  if (String(b.title || '').trim()) { T.add(l.id, { title: b.title, due_at: dueFrom(b), assigned_to: to }, actor(req)); flash(req, 'Task added'); }
  res.redirect('/crm/leads/' + l.id + '#feed-end');
});
router.post('/leads/:id/reply', async (req, res) => {
  const l = lead(req, res); if (!l) return;
  const chat = A.chatOf(l.id), text = String(req.body.text || '').trim();
  if (chat && text) {
    try { await require('../lib/inbox').reply(chat.channel, chat.peer, text, req.me); } catch (e) { flash(req, 'Not sent: ' + e.message); }
  }
  res.redirect('/crm/leads/' + l.id + '#feed-end');
});
// objects (listings) linked to the lead
router.post('/leads/:id/objects', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const b = req.body || {};
  const target = b.listing_id ? { id: toInt(b.listing_id) } : A.findListing(b.ref);
  if (!target || !A.link(l.id, target.id, actor(req))) flash(req, 'Listing not found. Type its ref, e.g. GW-1234');
  if (wantsJson(req)) return res.json({ ok: true });
  res.redirect('/crm/leads/' + l.id + '#objects');
});
router.post('/leads/:id/objects/:lid', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const lid = toInt(req.params.lid);
  if (req.body.remove) A.unlink(l.id, lid, actor(req));
  else A.setObjectState(l.id, lid, String(req.body.state || ''), actor(req));
  if (wantsJson(req)) return res.json({ ok: true });
  res.redirect('/crm/leads/' + l.id + '#objects');
});


// ---------- viewing (same fields as Admin → lead → Viewing; shows in the calendar and the .ics feeds) ----------
router.post('/leads/:id/viewing', (req, res) => {
  const l = lead(req, res); if (!l) return;
  const b = req.body || {};
  require('../lib/integrations').setViewing(l.id, b.clear ? null : (b.at || null), b.clear ? null : b.note, actor(req));
  flash(req, b.clear ? 'Viewing cancelled' : 'Viewing booked');
  res.redirect('/crm/leads/' + l.id + '#viewing');
});

// ---------- deal: reservation → deposit → contract → transfer → commission (same data as Admin → CRM → Deals) ----------
router.post('/leads/:id/deal', (req, res) => {
  const l = lead(req, res); if (!l) return;
  Deals.save(l.id, req.body || {}, actor(req));
  flash(req, 'Deal saved');
  res.redirect('/crm/leads/' + l.id + '#deal');
});

// ---------- AI reply draft (Claude key: Admin → AI) ----------
router.post('/leads/:id/ai-reply', (req, res) => {
  const l = crm.getLead(Number(req.params.id));
  if (!l || !perms.canSeeLead(req.perms, req.me, l)) return res.status(404).json({ ok: false, error: 'Lead not found' });
  req.body = { lead_id: l.id, channel: (req.body || {}).channel, tone: (req.body || {}).tone };
  return require('./admin-ai').leadReplyJson(req, res);
});

// ---------- send a selection of listings to the client (chat, WhatsApp, e-mail or copy) ----------
const origin = req => (process.env.BASE_URL || crm.baseUrl() || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
router.post('/leads/:id/send', async (req, res) => {
  const l = lead(req, res); if (!l) return;
  const b = req.body || {};
  const ids = [].concat(b.ids || []).map(Number).filter(Boolean).slice(0, 12);
  const items = ids.length ? db.prepare(`SELECT id, slug, title_en, deal, price_sale, price_rent FROM listings WHERE id IN (${ids.join(',')})`).all() : [];
  if (!items.length) { flash(req, 'Tick the listings to send'); return res.redirect('/crm/leads/' + l.id + '#objects'); }
  const text = A.selectionText(l, items, origin(req), req.me.name);
  const via = String(b.via || 'copy');
  if (via === 'chat') {
    const chat = A.chatOf(l.id);
    if (!chat) { flash(req, 'This client has no Telegram or LINE chat yet'); return res.redirect('/crm/leads/' + l.id + '#objects'); }
    try { await require('../lib/inbox').reply(chat.channel, chat.peer, text, req.me); } catch (e) { flash(req, 'Not sent: ' + e.message); return res.redirect('/crm/leads/' + l.id + '#objects'); }
    A.markSent(l.id, items.map(i => i.id), actor(req));
    flash(req, 'Selection sent');
    return res.redirect('/crm/leads/' + l.id + '#feed-end');
  }
  A.markSent(l.id, items.map(i => i.id), actor(req));
  const phone = String(l.phone || '').replace(/\D/g, '');
  if (via === 'wa' && phone.length > 7) return res.redirect('https://wa.me/' + phone + '?text=' + encodeURIComponent(text));
  if (via === 'email' && l.email) return res.redirect('mailto:' + encodeURIComponent(l.email) + '?subject=' + encodeURIComponent(l.lang === 'ru' ? 'Подборка объектов' : 'Property selection') + '&body=' + encodeURIComponent(text));
  if (wantsJson(req)) return res.json({ ok: true, text });
  req.session.selText = text;
  res.redirect('/crm/leads/' + l.id + '#objects');
});

// ---------- listings: the site's catalogue seen from the sales side (demand, enquiries, matching buyers) ----------
router.get('/listings', (req, res) => {
  const q = req.query;
  const f = {
    q: String(q.q || '').trim().slice(0, 100), deal: ['sale', 'rent'].includes(q.deal) ? q.deal : '', type: A.PROP_TYPES.some(t => t.key === q.type) ? q.type : '',
    beds: toInt(q.beds) || '', max: toInt(String(q.max || '').replace(/\D/g, '')) || '', status: ['published', 'reserved', 'draft', 'sold', 'rented', 'all'].includes(q.status) ? q.status : 'published',
    mine: q.mine === '1' ? '1' : '', sort: ['demand', 'views', 'price', 'fresh'].includes(q.sort) ? q.sort : 'demand',
  };
  if (req.perms.listings === 'none') { res.status(403); return render(req, res, 'no-access', { title: 'No access' }); }
  const rows = A.catalogue({ ...f, status: f.status === 'all' ? '' : f.status, mine: f.mine || (req.perms.listings === 'own' ? req.me.id : ''), own: req.own });
  render(req, res, 'listings', { title: 'Listings', section: 'listings', rows, lf: f });
});
router.get('/listings/:id', (req, res) => {
  const L = db.prepare('SELECT id, agent_id FROM listings WHERE id=?').get(toInt(req.params.id));
  if (!L || !perms.canSeeListing(req.perms, req.me, L)) { res.status(404); return render(req, res, 'not-found', { title: 'Not found' }); }
  const card = A.listingCard(L.id, req.own);
  render(req, res, 'listing', { title: card.l.ref, section: 'listings', ...card, canEdit: perms.canEditListing(req.perms, req.me, L), base: origin(req) });
});
// offer a listing to a buyer from the listing page (adds it to the lead's shortlist)
router.post('/listings/:id/offer', (req, res) => {
  const lid = toInt(req.params.id), leadId = toInt(req.body.lead_id);
  const ld = leadId && crm.getLead(leadId);
  if (ld && perms.canSeeLead(req.perms, req.me, ld)) { A.link(ld.id, lid, actor(req)); flash(req, 'Added to the client’s shortlist'); }
  if (wantsJson(req)) return res.json({ ok: !!ld });
  res.redirect('/crm/listings/' + lid);
});

// ---------- calendar: viewings and tasks by day ----------
router.get('/calendar', (req, res) => {
  const days = [7, 14, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 14;
  const items = A.calendar({ own: req.own, days });
  const I = require('../lib/integrations');
  const groups = [];
  for (const it of items) {
    const day = I.utcToLocal(it.at).slice(0, 10);
    let g = groups[groups.length - 1];
    if (!g || g.day !== day) groups.push(g = { day, at: it.at, items: [] });
    g.items.push(it);
  }
  let feed = '';
  try { feed = origin(req) + '/cal/' + I.userCalToken(req.me.id) + '.ics'; } catch {}
  render(req, res, 'calendar', { title: 'Calendar', section: 'calendar', groups, days, feed });
});

// ---------- tasks ----------
router.get('/tasks', (req, res) => {
  const when = req.query.when === 'done' ? 'done' : 'open';
  const agent = req.own ? '' : (req.query.agent === 'me' ? req.me.id : toInt(req.query.agent) || '');
  const rows = T.list({ own: req.own, agent, when });
  const I = require('../lib/integrations');
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const day = n => I.localToUtc(I.utcToLocal(new Date(Date.now() + n * 864e5).toISOString().replace('T', ' ').slice(0, 19)).slice(0, 10) + 'T23:59');
  const todayEnd = day(0), tomorrowEnd = day(1);
  const cols = when === 'done' ? [{ key: 'done', label: 'Done in the last 14 days', items: rows }] : [
    { key: 'late', label: 'Overdue', items: rows.filter(t => t.due_at < now) },
    { key: 'today', label: 'Today', items: rows.filter(t => t.due_at >= now && t.due_at <= todayEnd) },
    { key: 'tomorrow', label: 'Tomorrow', items: rows.filter(t => t.due_at > todayEnd && t.due_at <= tomorrowEnd) },
    { key: 'later', label: 'Later', items: rows.filter(t => t.due_at > tomorrowEnd) },
  ];
  render(req, res, 'tasks', { title: 'Tasks', section: 'tasks', cols, when, f: { agent: req.query.agent || '' }, agents: agents() });
});
router.post('/tasks/:id/done', (req, res) => {
  const t = db.prepare('SELECT t.id, t.assigned_to AS ta, ld.assigned_to FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id WHERE t.id=?').get(Number(req.params.id));
  if (!t || (!perms.canSeeLead(req.perms, req.me, t) && t.ta !== req.me.id)) return wantsJson(req) ? res.status(404).json({ ok: false }) : res.redirect('/crm/tasks');
  T.complete(t.id, actor(req), !!req.body.undo);
  if (wantsJson(req)) return res.json({ ok: true });
  res.redirect(String(req.body.back || '').startsWith('/crm') ? req.body.back : '/crm/tasks');
});

// ---------- contacts ----------
router.get('/contacts', (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  render(req, res, 'contacts', { title: 'Contacts', section: 'contacts', rows: A.contacts({ own: req.own, q }), q });
});

// ---------- chats (Telegram bot + LINE, same inbox as Admin → CRM → Inbox) ----------
const Inbox = require('../lib/inbox');
const ownPeer = (req, channel, peer) => {
  if (!req.own) return true;
  const m = db.prepare('SELECT ld.assigned_to FROM inbox_messages m LEFT JOIN leads ld ON ld.id=m.lead_id WHERE m.channel=? AND m.peer=? ORDER BY m.id DESC LIMIT 1').get(channel, peer);
  return !!m && m.assigned_to === req.me.id;
};
router.get('/chats', (req, res) => {
  const threads = Inbox.threads({ own: req.own });
  let sel = null;
  const [channel, ...rest] = String(req.query.c || '').split(':'), peer = rest.join(':');
  if (Inbox.CH[channel] && peer && ownPeer(req, channel, peer)) {
    const msgs = Inbox.messages(channel, peer);
    if (msgs.length) {
      Inbox.markRead(channel, peer);
      const t = threads.find(x => x.channel === channel && x.peer === peer);
      if (t) t.unread = 0;
      const leadId = [...msgs].reverse().find(m => m.lead_id)?.lead_id;
      sel = { channel, peer, msgs, name: t ? t.name : peer, lead: leadId ? crm.getLead(leadId) : null };
    }
  }
  render(req, res, 'chats', { title: 'Chats', section: 'chats', threads, sel, CH: Inbox.CH, win: sel ? require('../lib/crm-channels').windowLeft(sel.channel, sel.peer) : null });
});
router.post('/chats/reply', async (req, res) => {
  const { channel, peer, text } = req.body || {};
  const back = '/crm/chats?c=' + encodeURIComponent(channel + ':' + peer);
  if (!Inbox.CH[channel] || !ownPeer(req, channel, String(peer))) return res.redirect('/crm/chats');
  try { await Inbox.reply(channel, String(peer), text, req.me); } catch (e) { flash(req, 'Not sent: ' + e.message); }
  res.redirect(back);
});

// ---------- stats ----------
router.get('/stats', (req, res) => {
  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  render(req, res, 'stats', { title: 'Stats', section: 'stats', s: A.stats({ own: req.own, days }) });
});

// quick search for the top bar (leads by name / phone / e-mail / listing ref)
router.get('/search.json', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  const rows = A.list({ own: req.own, q }).slice(0, 12).map(r => ({ id: r.id, name: r.name || r.phone || r.email || 'Lead #' + r.id, status: SL(r.status), phone: r.phone || '', ref: r.ref || '' }));
  res.json(rows);
});

router.use((req, res) => { res.status(404); render(req, res, 'not-found', { title: 'Not found' }); });

module.exports = router;
