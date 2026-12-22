// Admin → CRM: leads board / table, lead card, manual lead, sources report, agents & links, integrations.
// Mounted in src/routes/admin.js after the login check. Views live in views/v2/admin/ and are always
// rendered in the new CMS design (they have no old-design version).
const express = require('express');
const { db, getSettings, setSetting } = require('../db');
const crm = require('../lib/crm');
const { toInt } = require('../lib/util');

const router = express.Router();
// Rights come from Admin → Users → Roles & rights (src/lib/perms.js)
const perms = require('../lib/perms');
const manage = perms.need('leads_manage'); // assign to others, delete, re-send, export
const crmOnly = perms.need('crm');         // integrations, agent links, distribution
router.use(/^\/leads\b/, perms.needScope('leads', 'all', 'own'));
router.use(/^\/crm\/(report|agents)\b/, (req, res, next) => (req.perms.leads === 'all' || req.perms.crm) ? next() : perms.deny(req, res));
// "Only own leads": a lead they can't see answers like a missing one
const ownLead = (req, res, next) => {
  const ld = db.prepare('SELECT id, assigned_to FROM leads WHERE id=?').get(Number(req.params.id));
  if (ld && !perms.canSeeLead(req.perms, req.me, ld)) return perms.deny(req, res);
  next();
};
const flash = (req, msg) => { req.session.flash = msg; };
const actor = req => req.session.user?.name || 'CMS';
const D = { STATUSES: crm.STATUSES, QUALITY: crm.QUALITY, LOST_REASONS: crm.LOST_REASONS, CHANNELS: crm.CHANNELS, GROUPS: crm.GROUPS };
function page(res, name, data) { res.render('v2/admin/' + name, { ...D, ...data, view: 'admin/' + name, design: 'v2' }); }
const origin = req => (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
const agents = () => db.prepare('SELECT id, name, email, role, ref_code, gets_leads, active FROM users WHERE active=1 ORDER BY name').all();
const leadsScope = perms.needScope('leads', 'all', 'own');
const aiReady = () => { try { return require('../lib/ai').enabled(); } catch { return false; } };


// ---------- Deals (src/lib/deals.js) ----------
const Deals = require('../lib/deals');
router.get('/crm/deals', leadsScope, (req, res) => {
  const own = req.perms.leads === 'own' ? req.me.id : null;
  const agent = own ? '' : (req.query.agent === 'me' ? req.me.id : toInt(req.query.agent) || '');
  const years = db.prepare(`SELECT DISTINCT strftime('%Y', COALESCE(deal_paid_at, deal_updated_at, created_at)) y FROM leads WHERE deal_stage IS NOT NULL ORDER BY y DESC`).all().map(r => r.y);
  const year = years.includes(String(req.query.year)) ? String(req.query.year) : '';
  page(res, 'crm-deals', { title: 'Deals', section: 'leads', ...Deals.board({ own, agent, year }), own, agents: agents(), years, f: { agent: req.query.agent || '', year } });
});
router.post('/leads/:id/deal', ownLead, (req, res) => {
  const l = Deals.save(Number(req.params.id), req.body || {}, actor(req));
  if (!l) return res.status(404).send('Lead not found');
  flash(req, 'Deal saved');
  res.redirect('/admin/leads/' + l.id + '#deal');
});

// ---------- Inbox: Telegram bot + LINE messages (src/lib/inbox.js) ----------
const Inbox = require('../lib/inbox');
const ownPeer = (req, channel, peer) => {
  if (req.perms.leads !== 'own') return true;
  const m = db.prepare('SELECT ld.assigned_to FROM inbox_messages m LEFT JOIN leads ld ON ld.id=m.lead_id WHERE m.channel=? AND m.peer=? ORDER BY m.id DESC LIMIT 1').get(channel, peer);
  return m && m.assigned_to === req.me.id;
};
router.get('/crm/inbox', leadsScope, (req, res) => {
  const own = req.perms.leads === 'own' ? req.me.id : null;
  const threads = Inbox.threads({ own });
  let sel = null;
  const [channel, ...rest] = String(req.query.c || '').split(':'), peer = rest.join(':');
  if (Inbox.CH[channel] && peer && ownPeer(req, channel, peer)) {
    const msgs = Inbox.messages(channel, peer);
    if (msgs.length) {
      Inbox.markRead(channel, peer);
      const t = threads.find(x => x.channel === channel && x.peer === peer);
      if (t) t.unread = 0;
      sel = { channel, peer, msgs, name: t ? t.name : peer, lead: msgs[msgs.length - 1].lead_id ? crm.getLead(msgs[msgs.length - 1].lead_id) : null };
    }
  }
  const S = getSettings();
  page(res, 'crm-inbox', { title: 'Inbox', section: 'leads', threads, sel, ai: Inbox.aiChats(own, 15), CH: Inbox.CH,
    ready: { telegram: !!require('../lib/alerts').tgToken(S), line: !!S.alerts_line_token }, s: S });
});
router.post('/crm/inbox/reply', leadsScope, async (req, res) => {
  const { channel, peer, text } = req.body || {};
  const back = '/admin/crm/inbox?c=' + encodeURIComponent(channel + ':' + peer);
  if (!Inbox.CH[channel] || !ownPeer(req, channel, peer)) return perms.deny(req, res);
  try { await Inbox.reply(channel, String(peer), text, req.me); } catch (e) { flash(req, 'Not sent: ' + e.message); }
  res.redirect(back);
});
router.post('/crm/inbox/settings', crmOnly, (req, res) => {
  for (const k of ['inbox_on', 'inbox_autoreply_en', 'inbox_autoreply_ru']) if (req.body[k] !== undefined) setSetting(k, String(req.body[k]).slice(0, 500));
  flash(req, 'Saved');
  res.redirect('/admin/crm/inbox');
});

// ---------- Tasks & follow-up plans (src/lib/crm-tasks.js) ----------
const T = require('../lib/crm-tasks');
const ownTask = (req, res, next) => {
  const t = db.prepare('SELECT t.id, t.assigned_to AS ta, ld.assigned_to FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id WHERE t.id=?').get(Number(req.params.id));
  if (!t) return res.status(404).send('Task not found');
  if (!perms.canSeeLead(req.perms, req.me, t) && t.ta !== req.me.id) return perms.deny(req, res);
  next();
};
// due: '1h' | 'today' | 'tomorrow' | '3d' | '7d' | 'custom' (+ due_local in the site time zone)
function dueFrom(b) {
  const I = require('../lib/integrations');
  const add = m => new Date(Date.now() + m * 60e3).toISOString().replace('T', ' ').slice(0, 19);
  const localDay = (days, hh) => { const now = I.utcToLocal(add(days * 1440)); return I.localToUtc(now.slice(0, 10) + `T${hh}:00`); };
  switch (b.due) {
    case '1h': return add(60);
    case 'today': { const t = localDay(0, '18:00'); return t > add(0) ? t : add(60); }
    case 'tomorrow': return localDay(1, '10:00');
    case '3d': return localDay(3, '10:00');
    case '7d': return localDay(7, '10:00');
    default: return I.localToUtc(b.due_local) || add(60);
  }
}
router.get('/crm/tasks', leadsScope, (req, res) => {
  const own = req.perms.leads === 'own' ? req.me.id : null;
  const when = req.query.when === 'done' ? 'done' : 'open';
  const agent = own ? '' : (req.query.agent === 'me' ? req.me.id : toInt(req.query.agent) || '');
  const rows = T.list({ own, agent, when });
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const I = require('../lib/integrations');
  const todayEnd = I.localToUtc(I.utcToLocal(now).slice(0, 10) + 'T23:59');
  const groups = when === 'done' ? [['Done in the last 14 days', rows]] : [
    ['Overdue', rows.filter(t => t.due_at < now)],
    ['Today', rows.filter(t => t.due_at >= now && t.due_at <= todayEnd)],
    ['Later', rows.filter(t => t.due_at > todayEnd)],
  ];
  page(res, 'crm-tasks', { title: 'Tasks', section: 'leads', groups, when, f: req.query, own, agents: agents(), seq: T.sequences() });
});
router.post('/leads/:id/tasks', ownLead, (req, res) => {
  const id = Number(req.params.id), b = req.body || {};
  const to = req.perms.leads_manage && b.assigned_to !== undefined && b.assigned_to !== '' ? toInt(b.assigned_to) : undefined;
  if (String(b.title || '').trim()) { T.add(id, { title: b.title, due_at: dueFrom(b), assigned_to: to }, actor(req)); flash(req, 'Task added'); }
  res.redirect('/admin/leads/' + id + '#tasks');
});
router.post('/crm/tasks/:id/done', ownTask, (req, res) => {
  const t = T.complete(Number(req.params.id), actor(req), !!req.body.undo);
  if (req.get('accept')?.includes('application/json')) return res.json({ ok: !!t });
  res.redirect(req.get('referer') || '/admin/crm/tasks');
});
router.post('/crm/tasks/:id/delete', ownTask, (req, res) => {
  T.remove(Number(req.params.id));
  res.redirect(req.get('referer') || '/admin/crm/tasks');
});
router.get('/crm/sequences', crmOnly, (req, res) => page(res, 'crm-sequences', { title: 'Follow-up plans', section: 'leads', seq: T.sequences(), s: getSettings() }));
router.post('/crm/sequences', crmOnly, (req, res) => {
  const b = req.body || {};
  if (b.reset) { setSetting('crm_sequences', ''); flash(req, 'Default plans restored'); return res.redirect('/admin/crm/sequences'); }
  const seq = { on: b.on === '1', stages: {} };
  const arr = v => [].concat(v === undefined ? [] : v);
  const stg = arr(b.stage), kind = arr(b.kind), after = arr(b.after), unit = arr(b.unit), title = arr(b.title), body = arr(b.body);
  stg.forEach((st, i) => {
    if (!crm.STATUSES.some(s => s.key === st) || !String(title[i] || '').trim()) return;
    const mult = { m: 1, h: 60, d: 1440 }[unit[i]] || 1440;
    const step = { after: Math.max(0, Math.round(Number(after[i]) || 0) * mult), kind: kind[i] === 'email' ? 'email' : 'task', title: String(title[i]).trim().slice(0, 300) };
    if (step.kind === 'email') { step.subject = step.title; step.body = String(body[i] || '').slice(0, 5000); }
    (seq.stages[st] = seq.stages[st] || []).push(step);
  });
  for (const k of Object.keys(seq.stages)) seq.stages[k].sort((a, c) => a.after - c.after);
  T.saveSequences(seq);
  setSetting('crm_back_signal', b.back_signal === '0' ? '0' : '1');
  flash(req, 'Saved. New plans apply to leads that change stage from now on.');
  res.redirect('/admin/crm/sequences');
});

// ---------- Leads: board + table ----------
function leadFilters(q, me, rights) {
  const where = [], p = {};
  if (rights && rights.leads === 'own') { where.push('ld.assigned_to=@own'); p.own = me.id; }
  if (q.status) { where.push('ld.status=@status'); p.status = q.status; }
  if (q.kind) { where.push('ld.kind=@kind'); p.kind = q.kind; }
  if (q.channel) { where.push('ld.channel=@channel'); p.channel = q.channel; }
  if (q.quality === 'none') where.push('ld.quality IS NULL');
  else if (q.quality) { where.push('ld.quality=@quality'); p.quality = q.quality; }
  if (q.agent === 'me') { where.push('ld.assigned_to=@me'); p.me = me.id; }
  else if (q.agent === 'none') where.push('ld.assigned_to IS NULL');
  else if (q.agent) { where.push('ld.assigned_to=@agent'); p.agent = Number(q.agent); }
  if (Number(q.days) > 0) { where.push(`ld.created_at >= datetime('now', @since)`); p.since = `-${Number(q.days)} days`; }
  if (q.campaign) { where.push('ld.utm_campaign=@campaign'); p.campaign = q.campaign; }
  if (q.q) { where.push(`(ld.name LIKE @q OR ld.phone LIKE @q OR ld.email LIKE @q OR ld.message LIKE @q OR ld.utm_campaign LIKE @q OR l.ref LIKE @q)`); p.q = `%${q.q}%`; }
  return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', p };
}
const LEAD_SQL = `SELECT ld.*, l.ref, l.title_en, u.name AS agent,
  (SELECT COUNT(*) FROM leads d WHERE d.id != ld.id AND length(ld.phone) > 5 AND d.phone = ld.phone) AS dups
  FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN users u ON u.id=ld.assigned_to`;

router.get('/leads', (req, res) => {
  const f = req.query;
  const { where, p } = leadFilters(f, req.me, req.perms);
  const rows = db.prepare(`${LEAD_SQL} ${where} ORDER BY ld.id DESC LIMIT 500`).all(p);
  const mine = req.perms.leads === 'own' ? ' AND assigned_to=' + Number(req.me.id) : '';
  const channels = db.prepare(`SELECT channel k, COUNT(*) n FROM leads WHERE 1${mine} GROUP BY channel ORDER BY n DESC`).all();
  const today = db.prepare(`SELECT COUNT(*) n, SUM(status='new') fresh, SUM(quality='good') good, SUM(status='won') won FROM leads WHERE created_at >= datetime('now','-30 days')${mine}`).get();
  page(res, 'leads', { title: 'Leads', section: 'leads', rows, agents: agents(), channels, f, today, aiReady: aiReady() });
});

router.get('/leads.csv', manage, (req, res) => {
  const { where, p } = leadFilters(req.query, req.me, req.perms);
  const rows = db.prepare(`SELECT ld.id, ld.created_at, ld.kind AS form, ld.status, ld.quality, ld.lost_reason, ld.deal_value, ld.name, ld.phone, ld.email, ld.messenger, l.ref AS listing, ld.message,
    ld.channel, ld.source_label, ld.utm_source, ld.utm_medium, ld.utm_campaign, ld.utm_term, ld.utm_content, ld.gclid, ld.fbclid, ld.yclid, ld.ttclid, ld.msclkid,
    ld.referrer, ld.landing_url, ld.page_url, u.name AS agent, ld.note, ld.kommo_id, ld.external_id
    FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN users u ON u.id=ld.assigned_to ${where} ORDER BY ld.id DESC`).all(p);
  const cols = rows[0] ? Object.keys(rows[0]) : ['id'];
  const csv = [cols.join(','), ...rows.map(r => cols.map(c => `"${String(r[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
  res.attachment(`leads-${new Date().toISOString().slice(0, 10)}.csv`).type('text/csv').send('\uFEFF' + csv);
});

// ---------- manual lead (phone call, walk-in, WhatsApp) ----------
router.get('/leads/new', (req, res) => page(res, 'crm-new', { title: 'Leads', section: 'leads', agents: agents(), listings: db.prepare("SELECT id, ref, title_en FROM listings WHERE status != 'draft' ORDER BY id DESC LIMIT 2000").all() }));
router.post('/leads/new', (req, res) => {
  const b = req.body;
  if (!b.phone && !b.email) { flash(req, 'Enter a phone or an email'); return res.redirect('/admin/leads/new'); }
  const ref = b.listing_id ? db.prepare('SELECT ref FROM listings WHERE id=?').get(Number(b.listing_id))?.ref : null;
  const id = crm.create({ ...b, listing_ref: ref, utm_source: b.utm_source || b.channel_hint || null, utm_medium: b.utm_source ? (b.utm_medium || 'offline') : null }, actor(req), 'manual');
  // Without “Manage leads” a new lead is assigned to whoever added it
  const to = req.perms.leads_manage ? Number(b.assigned_to) || null : req.me.id;
  if (to) db.prepare('UPDATE leads SET assigned_to=? WHERE id=?').run(to, id);
  crm.onCreated(id, actor(req)).catch(() => {});
  flash(req, 'Lead added');
  res.redirect('/admin/leads/' + id);
});

// ---------- one lead ----------
router.get('/leads/:id', ownLead, (req, res, next) => {
  const id = Number(req.params.id);
  if (!id) return next();
  const l = crm.getLead(id);
  if (!l) return res.status(404).send('Lead not found');
  const events = db.prepare('SELECT * FROM lead_events WHERE lead_id=? ORDER BY id DESC').all(id);
  const deliveries = db.prepare('SELECT * FROM crm_deliveries WHERE lead_id=? ORDER BY id DESC LIMIT 30').all(id);
  const hookNames = Object.fromEntries(db.prepare('SELECT id, name FROM crm_hooks').all().map(h => ['hook:' + h.id, h.name]));
  const digits = String(l.phone || '').replace(/\D/g, '');
  const related = digits.length > 6 || l.email ? db.prepare(`SELECT id, created_at, kind, status, name FROM leads WHERE id != @id AND ((length(@d) > 6 AND replace(replace(replace(phone,' ',''),'-',''),'+','') LIKE '%' || substr(@d, -9)) OR (@e != '' AND email=@e)) ORDER BY id DESC LIMIT 10`).all({ id, d: digits, e: l.email || '' }) : [];
  page(res, 'crm-lead', { title: 'Leads', section: 'leads', l, events, tasks: require('../lib/crm-tasks').forLead(id), tz: require('../lib/integrations'), deliveries, hookNames, related, agents: agents(), aiReady: aiReady(), kommoDomain: crm.kommoConf().domain, vw: require('../lib/integrations').viewingInfo(id), DEAL_STAGES: Deals.STAGES, dealCommission: Deals.commission(l), dealPct: Deals.defaultPct() });
});

// Update (board drag, drawer, lead page). JSON for fetch(), redirect for plain forms.
router.post('/leads/:id', ownLead, (req, res, next) => {
  const id = Number(req.params.id);
  if (!id) return next();
  const b = req.body || {}, patch = {};
  for (const k of ['status', 'quality', 'lost_reason', 'deal_value', 'assigned_to', 'note']) if (b[k] !== undefined) patch[k] = b[k];
  if (patch.assigned_to !== undefined) {
    if (!req.perms.leads_manage) delete patch.assigned_to; // only “Manage leads” may hand leads to others
    else patch.assigned_to = toInt(patch.assigned_to);
  }
  const l = crm.update(id, patch, actor(req));
  if (!l) return res.status(404).json({ ok: false });
  if (req.get('accept')?.includes('application/json') || req.xhr) return res.json({ ok: true, lead: { id: l.id, status: l.status, quality: l.quality, lost_reason: l.lost_reason } });
  flash(req, 'Saved');
  res.redirect(req.get('referer') || '/admin/leads');
});
router.post('/leads/:id/comment', ownLead, (req, res) => {
  const id = Number(req.params.id), text = String(req.body.text || '').trim();
  if (id && text) { crm.logEvent(id, 'note', text.slice(0, 2000), actor(req)); db.prepare('UPDATE leads SET updated_at=datetime(\'now\') WHERE id=?').run(id); require('../lib/tg-notify').onNote(id, text, actor(req)); }
  res.redirect('/admin/leads/' + id + '#timeline');
});
router.post('/leads/:id/resend', manage, async (req, res) => {
  const id = Number(req.params.id), l = crm.getLead(id);
  if (!l) return res.redirect('/admin/leads');
  const target = String(req.body.target || '');
  if (target === 'kommo') await crm.sendKommo(l);
  else if (target.startsWith('hook:')) { const h = db.prepare('SELECT * FROM crm_hooks WHERE id=?').get(Number(target.slice(5))); if (h) await crm.sendHook(h, l, 'lead.created', 3); }
  flash(req, 'Sent again, see the result below');
  res.redirect('/admin/leads/' + id + '#sync');
});
router.post('/leads/:id/delete', manage, (req, res) => {
  db.prepare('DELETE FROM leads WHERE id=?').run(Number(req.params.id));
  flash(req, 'Lead deleted');
  res.redirect('/admin/leads');
});

// ---------- Report: where leads come from and which of them are real ----------
router.get('/crm/report', (req, res) => {
  const days = req.query.days ?? '30', group = crm.GROUPS[req.query.group] ? req.query.group : 'channel';
  const r = crm.report({ days, group, channel: req.query.channel || '' });
  const span = Math.min(Number(days) || 90, 90);
  const map = Object.fromEntries(db.prepare(`SELECT date(created_at) d, COUNT(*) n, SUM(quality='good') good, SUM(quality IN ('bad','spam') OR status='spam') bad FROM leads
    WHERE created_at >= date('now', @s) GROUP BY d`).all({ s: `-${span - 1} days` }).map(r => [r.d, r]));
  const daily = [];
  for (let i = span - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); daily.push(map[d] || { d, n: 0, good: 0, bad: 0 }); }
  page(res, 'crm-report', { title: 'Leads', section: 'leads', ...r, days, groupKey: group, channel: req.query.channel || '', daily });
});

// ---------- Agents: personal links + distribution ----------
router.get('/crm/agents', (req, res) => {
  const s = getSettings();
  const stats = Object.fromEntries(db.prepare(`SELECT assigned_to k, COUNT(*) n, SUM(status='new') fresh, SUM(status='won') won,
    SUM(agent_ref IS NOT NULL AND agent_ref != '') via_link,
    AVG(CASE WHEN first_reply_at IS NOT NULL THEN (julianday(first_reply_at)-julianday(created_at))*24*60 END) reply_min
    FROM leads WHERE created_at >= datetime('now','-30 days') GROUP BY assigned_to`).all().map(r => [r.k, r]));
  page(res, 'crm-agents', { title: 'Leads', section: 'leads', team: agents(), stats, s, origin: origin(req) });
});
router.post('/crm/agents', crmOnly, (req, res) => {
  const b = req.body;
  setSetting('crm_assign_mode', b.crm_assign_mode === 'round_robin' ? 'round_robin' : 'off');
  setSetting('crm_assign_listing_agent', b.crm_assign_listing_agent ? '1' : '0');
  const errors = [];
  for (const u of agents()) {
    db.prepare('UPDATE users SET gets_leads=? WHERE id=?').run(b['gets_' + u.id] ? 1 : 0, u.id);
    const code = b['code_' + u.id];
    if (code !== undefined && code !== u.ref_code) { try { crm.setAgentCode(u.id, code); } catch (e) { errors.push(`${u.name}: ${e.message}`); } }
  }
  flash(req, errors.length ? errors.join('; ') : 'Saved');
  res.redirect('/admin/crm/agents');
});

// ---------- Integrations ----------
router.get('/crm/integrations', crmOnly, (req, res) => {
  const s = getSettings();
  const hooks = db.prepare(`SELECT h.*, (SELECT ok FROM crm_deliveries d WHERE d.target='hook:'||h.id ORDER BY id DESC LIMIT 1) last_ok,
    (SELECT created_at FROM crm_deliveries d WHERE d.target='hook:'||h.id ORDER BY id DESC LIMIT 1) last_at,
    (SELECT COUNT(*) FROM crm_deliveries d WHERE d.target='hook:'||h.id AND ok=0 AND created_at >= datetime('now','-7 days')) fails
    FROM crm_hooks h ORDER BY h.id`).all();
  const log = db.prepare(`SELECT d.*, l.name FROM crm_deliveries d LEFT JOIN leads l ON l.id=d.lead_id ORDER BY d.id DESC LIMIT 40`).all();
  const kommoLast = db.prepare(`SELECT ok, response, created_at FROM crm_deliveries WHERE target='kommo' ORDER BY id DESC LIMIT 1`).get();
  let kcache = {};
  try { kcache = JSON.parse(s.crm_kommo_cache || '{}'); } catch {}
  const k = crm.kommoConf();
  page(res, 'crm-integrations', {
    title: 'Leads', section: 'leads', s, hooks, log, kommoLast, k, kcache, origin: origin(req),
    apiToken: s.crm_api_token || '', gadsToken: s.crm_gads_token || '', edit: req.query.edit ? db.prepare('SELECT * FROM crm_hooks WHERE id=?').get(Number(req.query.edit)) : null,
    analytics: require('../lib/analytics').config(),
  });
});

// ---------- Team notifications: Telegram + work chats (Slack, Teams, WeCom…; saved in admin-integrations.js) ----------
const TG = require('../lib/tg-notify');
const isAdmin = req => !!(req.perms && req.perms.crm); // "CRM integrations" right: bot, all chats, channels
const wantsJson = req => req.get('accept')?.includes('application/json') || req.xhr;
const tgBack = (req, res, msg, err) => { if (wantsJson(req)) return res.status(err ? 400 : 200).json({ ok: !err, message: msg }); flash(req, msg); res.redirect('/admin/crm/notifications' + (req.body.anchor ? '#' + req.body.anchor : '')); };
// agents may manage only the chats connected for themselves
const ownChat = (req, ch) => ch && (isAdmin(req) || ch.agent_id === req.session.user.id);

router.get('/crm/telegram', (req, res) => res.redirect(301, '/admin/crm/notifications')); // old address
router.get('/crm/notifications', (req, res) => {
  const s = getSettings(), c = TG.conf();
  const me = req.session.user;
  const chats = isAdmin(req) ? c.chats : c.chats.filter(x => x.agent_id === me.id);
  page(res, 'crm-notify', {
    title: 'Leads', section: 'leads', s, c, chats, team: agents(), EVENTS: TG.EVENTS, isAdmin: isAdmin(req), CHATS: require('../lib/integrations').CHATS,
    bot: s.telegram_bot_token ? { username: s.tg_bot_username || '', name: s.tg_bot_name || '' } : null,
    shared: { buyers: !s.alerts_tg_token, marketing: (() => { try { return !require('../lib/marketing').secrets().telegram_token; } catch { return true; } })() },
    https: /^https:\/\//.test(origin(req)), origin: origin(req), justAdded: req.query.added || '',
  });
});
router.post('/crm/telegram/bot', crmOnly, async (req, res) => {
  const s = getSettings();
  if (req.body.disconnect) {
    setSetting('telegram_bot_token', ''); setSetting('tg_bot_username', ''); setSetting('tg_bot_name', '');
    if (!s.alerts_tg_token) setSetting('alerts_tg_ready', '0');
    return tgBack(req, res, 'Bot disconnected. Notifications are paused.');
  }
  const tk = String(req.body.token || '').trim().replace(/\s+/g, '');
  if (!/^\d{5,}:[\w-]{30,}$/.test(tk)) return tgBack(req, res, 'This does not look like a bot token. It looks like 1234567890:AAH… — copy it from @BotFather again.', true);
  try {
    const me = await TG.checkBot(tk);
    if (tk !== s.telegram_bot_token && !s.alerts_tg_token) setSetting('alerts_tg_ready', '0'); // buyer alerts use this bot: connect them again
    setSetting('telegram_bot_token', tk); setSetting('tg_bot_username', me.username); setSetting('tg_bot_name', me.name || '');
    tgBack(req, res, `✅ Bot @${me.username} connected. Now connect a chat (step 2).`);
  } catch (e) { tgBack(req, res, e.message, true); }
});
router.post('/crm/telegram/connect', async (req, res) => {
  const s = getSettings();
  if (!s.telegram_bot_token) return res.status(400).json({ ok: false, message: 'Connect the bot first (step 1)' });
  let username = s.tg_bot_username;
  if (!username) try { username = (await TG.checkBot()).username; setSetting('tg_bot_username', username); } catch (e) { return res.status(400).json({ ok: false, message: e.message }); }
  const agentId = isAdmin(req) ? toInt(req.body.agent_id) : req.session.user.id;
  const code = TG.newCode(agentId);
  const group = req.body.kind === 'group';
  res.json({ ok: true, url: `https://t.me/${username}?${group ? 'startgroup' : 'start'}=${code}`, code });
});
router.post('/crm/telegram/poll', async (req, res) => {
  try {
    const r = await TG.poll();
    const c = TG.conf();
    res.json({ ok: true, ...r, count: c.chats.length, just: c.just_added || null });
  } catch (e) { res.status(400).json({ ok: false, message: e.message }); }
});
router.post('/crm/telegram/channel', crmOnly, async (req, res) => {
  try {
    const ch = await TG.addManual(req.body.ref, toInt(req.body.agent_id));
    await TG.test(ch.id).catch(e => { throw new TG.TgError(`The chat “${ch.title}” is added, but the test message failed: ${e.message}`); });
    tgBack(req, res, `✅ “${ch.title}” connected, a test message was sent.`);
  } catch (e) { tgBack(req, res, e.message, true); }
});
router.post('/crm/telegram/chats/:id', (req, res) => {
  const c = TG.conf(), ch = c.chats.find(x => x.id === req.params.id);
  if (!ownChat(req, ch)) return res.status(404).send('Not found');
  const b = req.body;
  const events = [].concat(b.events || []).filter(k => TG.EVENT_KEYS.includes(k));
  ch.events = events;
  ch.on = !!b.on;
  if (b.title) ch.title = String(b.title).slice(0, 80);
  if (isAdmin(req)) ch.agent_id = toInt(b.agent_id) || null;
  TG.save(c);
  tgBack(req, res, `Saved “${ch.title}”`);
});
router.post('/crm/telegram/chats/:id/test', async (req, res) => {
  const ch = TG.conf().chats.find(x => x.id === req.params.id);
  if (!ownChat(req, ch)) return res.status(404).send('Not found');
  try { await TG.test(ch.id); tgBack(req, res, `✅ Test message sent to “${ch.title}”`); } catch (e) { tgBack(req, res, e.message, true); }
});
router.post('/crm/telegram/chats/:id/delete', (req, res) => {
  const c = TG.conf(), ch = c.chats.find(x => x.id === req.params.id);
  if (!ownChat(req, ch)) return res.status(404).send('Not found');
  c.chats = c.chats.filter(x => x.id !== ch.id);
  TG.save(c);
  TG.api('sendMessage', { chat_id: ch.chat_id, text: 'This chat was disconnected from the website notifications.' }).catch(() => {});
  tgBack(req, res, `“${ch.title}” disconnected`);
});
router.post('/crm/telegram/options', crmOnly, async (req, res) => {
  const c = TG.conf();
  c.sla_min = Math.min(1440, Math.max(5, toInt(req.body.sla_min) || 15));
  const hr = Number(req.body.digest_hour);
  c.digest_hour = Number.isInteger(hr) && hr >= 0 && hr <= 23 ? hr : 9;
  TG.save(c);
  if (req.body.send_digest) {
    let n = 0;
    for (const ch of c.chats.filter(x => x.on && x.events.includes('digest.daily'))) {
      try { await TG.api('sendMessage', { chat_id: ch.chat_id, text: TG.digestText(ch.agent_id), parse_mode: 'HTML' }); n++; } catch (e) { return tgBack(req, res, `“${ch.title}”: ${e.message}`, true); }
    }
    return tgBack(req, res, n ? `Summary sent to ${n} chat${n > 1 ? 's' : ''}` : 'No chat has “Daily summary” ticked', !n);
  }
  tgBack(req, res, 'Saved');
});

const EVENTS = ['lead.created', 'lead.status_changed', 'lead.updated'];
router.post('/crm/hooks', crmOnly, (req, res) => {
  const b = req.body, id = toInt(b.id);
  const url = String(b.url || '').trim();
  if (!/^https:\/\/[^\s]+$/i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) { flash(req, 'The address must start with https://'); return res.redirect('/admin/crm/integrations#hooks'); }
  const events = [].concat(b.events || []).filter(e => EVENTS.includes(e));
  const v = { name: String(b.name || 'Webhook').slice(0, 80), url, format: ['json', 'flat', 'bitrix'].includes(b.format) ? b.format : 'json', events: (events.length ? events : ['lead.created']).join(','), secret: String(b.secret || '').trim() || null, active: b.active ? 1 : 0 };
  if (id) db.prepare('UPDATE crm_hooks SET name=@name,url=@url,format=@format,events=@events,secret=@secret,active=@active WHERE id=@id').run({ ...v, id });
  else db.prepare('INSERT INTO crm_hooks (name,url,format,events,secret,active) VALUES (@name,@url,@format,@events,@secret,@active)').run(v);
  flash(req, 'Webhook saved. Press “Test” to send a sample lead.');
  res.redirect('/admin/crm/integrations#hooks');
});
router.post('/crm/hooks/:id/delete', crmOnly, (req, res) => {
  db.prepare('DELETE FROM crm_hooks WHERE id=?').run(Number(req.params.id));
  flash(req, 'Webhook deleted');
  res.redirect('/admin/crm/integrations#hooks');
});
// Test: send the latest real lead (or a sample) right now and show the answer.
router.post('/crm/hooks/:id/test', crmOnly, async (req, res) => {
  const h = db.prepare('SELECT * FROM crm_hooks WHERE id=?').get(Number(req.params.id));
  if (!h) return res.redirect('/admin/crm/integrations');
  const last = db.prepare('SELECT id FROM leads ORDER BY id DESC LIMIT 1').get();
  const l = last ? crm.getLead(last.id) : null;
  if (!l) { flash(req, 'There are no leads yet. Send a test form on the website first.'); return res.redirect('/admin/crm/integrations#hooks'); }
  const r = await crm.sendHook(h, l, 'lead.created', 3);
  flash(req, r?.ok ? `Test sent: the service answered ${r.code} OK` : `Test failed: ${r ? (r.code || '') + ' ' + (r.text || '') : 'skipped'}`.slice(0, 300));
  res.redirect('/admin/crm/integrations#hooks');
});

router.post('/crm/kommo', crmOnly, async (req, res) => {
  const b = req.body;
  const domain = String(b.crm_kommo_domain || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  setSetting('crm_kommo_domain', domain);
  if (b.crm_kommo_token && !/^•+$/.test(b.crm_kommo_token)) setSetting('crm_kommo_token', String(b.crm_kommo_token).trim());
  setSetting('crm_kommo_on', b.crm_kommo_on ? '1' : '0');
  setSetting('crm_kommo_tags', b.crm_kommo_tags ? '1' : '0');
  for (const k of ['crm_kommo_pipeline', 'crm_kommo_status', 'crm_kommo_user']) if (b[k] !== undefined) setSetting(k, String(b[k] || ''));
  if (b.stage) { // "pipeline:status" picked in one select
    const [pp, st] = String(b.stage).split(':');
    setSetting('crm_kommo_pipeline', pp || ''); setSetting('crm_kommo_status', st || '');
  }
  const map = {};
  for (const [key, val] of Object.entries(b)) if (key.startsWith('map_') && crm.STATUS_KEYS.includes(val)) map[key.slice(4)] = val;
  if (Object.keys(b).some(x => x.startsWith('map_'))) setSetting('crm_kommo_map', JSON.stringify(map));
  if (!getSettings().crm_kommo_hook_token) crm.token('crm_kommo_hook_token');
  // check the connection and cache pipelines / users for the selects
  if (domain && getSettings().crm_kommo_token) {
    try {
      const conf = crm.kommoConf();
      const [pipelines, users] = await Promise.all([crm.kommoPipelines(conf), crm.kommoUsers(conf).catch(() => [])]);
      setSetting('crm_kommo_cache', JSON.stringify({ pipelines, users, at: new Date().toISOString() }));
      flash(req, `Kommo connected: ${pipelines.length} pipeline(s), ${users.length} user(s). Check the stage and the status matching below.`);
    } catch (e) { flash(req, e.message); }
  } else flash(req, 'Saved');
  res.redirect('/admin/crm/integrations#kommo');
});
router.post('/crm/kommo/test', crmOnly, async (req, res) => {
  const last = db.prepare('SELECT id FROM leads ORDER BY id DESC LIMIT 1').get();
  if (!last) { flash(req, 'There are no leads yet'); return res.redirect('/admin/crm/integrations#kommo'); }
  const conf = crm.kommoConf();
  if (!conf.on) { flash(req, 'Turn Kommo on and save first'); return res.redirect('/admin/crm/integrations#kommo'); }
  const r = await crm.sendKommo(crm.getLead(last.id));
  flash(req, r?.ok ? `Test lead created in Kommo: ${r.text}` : `Kommo test failed: ${r?.text || ''}`);
  res.redirect('/admin/crm/integrations#kommo');
});

router.post('/crm/tokens', crmOnly, (req, res) => {
  const k = { api: 'crm_api_token', gads: 'crm_gads_token', kommo: 'crm_kommo_hook_token' }[req.body.which];
  if (k) { crm.rotateToken(k); flash(req, req.body.which === 'api' ? 'New API token created. Update it in the systems that use it.' : 'New secret link created. Update it where you pasted the old one.'); }
  res.redirect('/admin/crm/integrations#' + (req.body.which || ''));
});
router.post('/crm/gads', crmOnly, (req, res) => {
  setSetting('crm_gads_qualified', String(req.body.crm_gads_qualified || '').trim() || 'Qualified lead');
  setSetting('crm_gads_won', String(req.body.crm_gads_won || '').trim() || 'Closed deal');
  if (!getSettings().crm_gads_token) crm.token('crm_gads_token');
  flash(req, 'Saved');
  res.redirect('/admin/crm/integrations#gads');
});

module.exports = router;
