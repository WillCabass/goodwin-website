// CRM tasks, follow-up sequences and the "client is back on the site" signal (Admin → CRM → Tasks / Sequences).
//
// Tasks: table lead_tasks. An agent adds them by hand on the lead page, or a sequence adds them when a lead
// enters a stage (setting crm_sequences). A step is either a task for the agent or an email to the client
// (sent by the tick below when it is due; needs SMTP from Buyers → Email and the client's email).
// When a lead changes stage, open automatic tasks of the old stage are closed as "skipped".
// Telegram: event task.due (once, when a task becomes due) and lead.back (a client with a lead opens the
// site again after 12+ hours away). Both go to the lead's agent chat and to office chats that chose them.
const { db, getSettings, setSetting } = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS lead_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  kind TEXT DEFAULT 'task',          -- task | email
  email_subject TEXT, email_body TEXT,
  due_at TEXT NOT NULL,              -- UTC 'YYYY-MM-DD HH:MM:SS'
  assigned_to INTEGER,
  stage TEXT,                        -- set for tasks made by a sequence
  auto INTEGER DEFAULT 0,
  done_at TEXT, done_by TEXT, skipped INTEGER DEFAULT 0,
  reminded_at TEXT,
  created_by TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_lead_tasks_open ON lead_tasks(done_at, due_at);
CREATE INDEX IF NOT EXISTS ix_lead_tasks_lead ON lead_tasks(lead_id);
`);
db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('crm_sequences', '')`).run();
db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('crm_back_signal', '1')`).run();

const sqlTime = d => d.toISOString().replace('T', ' ').slice(0, 19);
const addMin = m => sqlTime(new Date(Date.now() + m * 60e3));

// ---------- sequences ----------
// { on: true, stages: { new: [{ after: minutes, kind: 'task'|'email', title, subject, body }] , ... } }
const DEFAULT_SEQ = {
  on: true,
  stages: {
    new: [{ after: 15, kind: 'task', title: 'Call or message the client' }],
    in_progress: [{ after: 1440, kind: 'task', title: 'Send a shortlist of 3–5 listings' }, { after: 4320, kind: 'task', title: 'Follow up: did the shortlist fit?' }],
    qualified: [{ after: 1440, kind: 'task', title: 'Offer a viewing, in person or by video' }],
    viewing: [{ after: 1440, kind: 'task', title: 'Ask for feedback after the viewing' }, { after: 5760, kind: 'task', title: 'Follow up: ready to make an offer?' }],
    won: [{ after: 43200, kind: 'task', title: 'Ask for a review and referrals' }],
    lost: [{ after: 86400, kind: 'task', title: 'Check in: still looking? Send new listings' }],
  },
};
function sequences() {
  const raw = getSettings().crm_sequences;
  if (!raw) return JSON.parse(JSON.stringify(DEFAULT_SEQ));
  try { const s = JSON.parse(raw); s.stages = s.stages || {}; return s; } catch { return JSON.parse(JSON.stringify(DEFAULT_SEQ)); }
}
function saveSequences(s) { setSetting('crm_sequences', JSON.stringify(s)); }

// ---------- tasks ----------
function add(leadId, { title, due_at, assigned_to, kind = 'task', subject = null, body = null, stage = null, auto = 0 }, actor = 'system') {
  const l = db.prepare('SELECT id, assigned_to FROM leads WHERE id=?').get(leadId);
  if (!l || !String(title || '').trim()) return null;
  const info = db.prepare(`INSERT INTO lead_tasks (lead_id,title,kind,email_subject,email_body,due_at,assigned_to,stage,auto,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(leadId, String(title).slice(0, 300), kind === 'email' ? 'email' : 'task', subject, body,
    due_at || addMin(60), assigned_to !== undefined ? assigned_to : l.assigned_to, stage, auto ? 1 : 0, actor);
  if (!auto) require('./crm').logEvent(leadId, 'task', `Task: ${String(title).slice(0, 200)}`, actor);
  return Number(info.lastInsertRowid);
}
function complete(id, actor, undo = false) {
  const t = db.prepare('SELECT * FROM lead_tasks WHERE id=?').get(id);
  if (!t) return null;
  if (undo) db.prepare('UPDATE lead_tasks SET done_at=NULL, done_by=NULL, skipped=0 WHERE id=?').run(id);
  else {
    db.prepare(`UPDATE lead_tasks SET done_at=datetime('now'), done_by=? WHERE id=? AND done_at IS NULL`).run(actor, id);
    require('./crm').logEvent(t.lead_id, 'task', `Done: ${t.title}`, actor);
    db.prepare(`UPDATE leads SET updated_at=datetime('now') WHERE id=?`).run(t.lead_id);
  }
  return t;
}
function remove(id) { db.prepare('DELETE FROM lead_tasks WHERE id=?').run(id); }
function forLead(leadId) {
  return db.prepare(`SELECT t.*, u.name AS agent FROM lead_tasks t LEFT JOIN users u ON u.id=t.assigned_to WHERE lead_id=?
    ORDER BY (t.done_at IS NOT NULL), CASE WHEN t.done_at IS NULL THEN t.due_at END, t.done_at DESC LIMIT 60`).all(leadId);
}
// list for the Tasks page. scope: { own: userId|null, agent: id|'' }
function list({ own = null, agent = '', when = 'open' } = {}) {
  const where = [], p = {};
  if (own) { where.push('(ld.assigned_to=@own OR t.assigned_to=@own)'); p.own = own; }
  if (agent) { where.push('t.assigned_to=@agent'); p.agent = Number(agent); }
  if (when === 'done') where.push(`t.done_at >= datetime('now','-14 days')`);
  else where.push('t.done_at IS NULL');
  return db.prepare(`SELECT t.*, ld.name AS lead_name, ld.phone AS lead_phone, ld.status AS lead_status, u.name AS agent
    FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id LEFT JOIN users u ON u.id=t.assigned_to
    WHERE ${where.join(' AND ')} ORDER BY ${when === 'done' ? 't.done_at DESC' : 't.due_at'} LIMIT 500`).all(p);
}
function overdueCount(own = null) {
  return db.prepare(`SELECT COUNT(*) n FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id WHERE t.done_at IS NULL AND t.kind='task' AND t.due_at <= datetime('now')${own ? ' AND (ld.assigned_to=@own OR t.assigned_to=@own)' : ''}`).get(own ? { own } : {}).n;
}

// ---------- hooks from crm.js ----------
function applyStage(leadId, stage, actor = 'system') {
  const s = sequences();
  // close what is left of the previous stage's plan
  db.prepare(`UPDATE lead_tasks SET done_at=datetime('now'), done_by='system', skipped=1 WHERE lead_id=? AND auto=1 AND done_at IS NULL AND COALESCE(stage,'') <> ?`).run(leadId, stage);
  if (!s.on) return 0;
  const steps = (s.stages || {})[stage] || [];
  let n = 0;
  for (const st of steps) {
    if (!st || !(st.title || st.subject)) continue;
    const kind = st.kind === 'email' ? 'email' : 'task';
    add(leadId, { title: kind === 'email' ? `Email to client: ${st.subject || st.title}` : st.title, due_at: addMin(Math.max(0, Number(st.after) || 0)), kind, subject: st.subject || st.title, body: st.body || '', stage, auto: 1 }, actor);
    n++;
  }
  if (n) require('./crm').logEvent(leadId, 'task', `Follow-up plan for “${require('./crm').statusLabel(stage)}”: ${n} ${n === 1 ? 'step' : 'steps'}`, 'system');
  return n;
}
function onCreated(leadId) { try { applyStage(leadId, 'new'); } catch (e) { console.error('crm-tasks:', e.message); } }
function onLeadChange(before, after, keys) {
  try {
    if (keys.includes('status')) applyStage(after.id, after.status);
    if (keys.includes('assigned_to')) db.prepare('UPDATE lead_tasks SET assigned_to=? WHERE lead_id=? AND done_at IS NULL AND (assigned_to IS ? OR assigned_to IS NULL)').run(after.assigned_to, after.id, before.assigned_to);
  } catch (e) { console.error('crm-tasks:', e.message); }
}

// ---------- email steps ----------
function fill(tpl, l, s) {
  const first = String(l.name || '').trim().split(/\s+/)[0] || '';
  return String(tpl || '')
    .replace(/\{name\}/g, first).replace(/\{agent\}/g, l.agent || s.company_name || '')
    .replace(/\{company\}/g, s.company_name || '').replace(/\{phone\}/g, s.phone || '')
    .replace(/\{listing\}/g, l.ref ? `${l.ref} ${l.listing_title || ''}`.trim() : '');
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function sendEmailStep(t) {
  const crm = require('./crm');
  const l = crm.getLead(t.lead_id);
  const close = (note, skipped = 1) => {
    db.prepare(`UPDATE lead_tasks SET done_at=datetime('now'), done_by='system', skipped=? WHERE id=?`).run(skipped, t.id);
    crm.logEvent(t.lead_id, 'task', note, 'system');
  };
  if (!l || ['won', 'lost', 'spam'].includes(l.status) && t.stage !== l.status) return close(`Email skipped (lead is ${l ? crm.statusLabel(l.status) : 'gone'})`);
  if (!l.email) return close(`Email skipped: no client email · ${t.email_subject}`);
  const s = getSettings();
  if (!s.smtp_host) return close(`Email not sent: email sending is not set up (Buyers → Email) · ${t.email_subject}`);
  const { transport, from } = require('./alerts').mailer();
  const body = fill(t.email_body, l, s);
  await transport.sendMail({
    from, to: l.email, replyTo: s.email || undefined, subject: fill(t.email_subject, l, s),
    text: body, html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#0F1D24;max-width:560px">${esc(body).replace(/\n/g, '<br>')}</div>`,
  });
  close(`Email sent to ${l.email}: ${fill(t.email_subject, l, s)}`, 0);
}

// ---------- tick: due emails + Telegram reminders ----------
async function tick() {
  for (const t of db.prepare(`SELECT * FROM lead_tasks WHERE kind='email' AND done_at IS NULL AND due_at <= datetime('now') LIMIT 20`).all()) {
    try { await sendEmailStep(t); } catch (e) {
      console.warn('[crm-tasks] email:', e.message);
      db.prepare(`UPDATE lead_tasks SET due_at=datetime('now','+30 minutes') WHERE id=?`).run(t.id);
    }
  }
  const tg = require('./tg-notify');
  const due = db.prepare(`SELECT t.*, ld.name AS lead_name, ld.phone AS lead_phone, ld.assigned_to AS lead_agent FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id
    WHERE t.kind='task' AND t.done_at IS NULL AND t.reminded_at IS NULL AND t.due_at <= datetime('now') AND t.due_at > datetime('now','-1 day') LIMIT 30`).all();
  for (const t of due) {
    db.prepare(`UPDATE lead_tasks SET reminded_at=datetime('now') WHERE id=?`).run(t.id);
    const l = require('./crm').getLead(t.lead_id);
    await tg.emit('task.due', { text: `⏰ <b>Task due</b>: ${tg.h(t.title)}\n\n${tg.leadCard(l)}`, buttons: tg.leadButtons(l) }, { agentId: t.assigned_to || t.lead_agent }).catch(() => {});
  }
}

// ---------- the client is back on the site ----------
const lastBack = new Map();
function onReturn(vid, prevLastAt) {
  if (getSettings().crm_back_signal === '0') return;
  const away = Date.now() - Date.parse(String(prevLastAt).replace(' ', 'T') + 'Z');
  if (!(away > 12 * 3600e3)) return;
  const l = db.prepare(`SELECT id FROM leads WHERE visitor_id=? AND status NOT IN ('spam') ORDER BY id DESC LIMIT 1`).get(vid);
  if (!l || (lastBack.get(l.id) || 0) > Date.now() - 6 * 3600e3) return;
  lastBack.set(l.id, Date.now());
  const crm = require('./crm');
  const days = Math.round(away / 864e5);
  crm.logEvent(l.id, 'back', `Client is back on the site after ${days >= 1 ? days + ' ' + (days === 1 ? 'day' : 'days') : Math.round(away / 3600e3) + ' hours'}`, 'system');
  setTimeout(() => notifyBack(l.id, vid).catch(() => {}), 3 * 60e3).unref?.(); // wait a bit so the message can say what they looked at
}
async function notifyBack(leadId, vid) {
  const tg = require('./tg-notify'), crm = require('./crm');
  const l = crm.getLead(leadId);
  if (!l) return;
  const seen = db.prepare(`SELECT DISTINCT li.ref, li.title_en FROM visit_events e JOIN listings li ON li.id=e.listing_id
    WHERE e.vid=? AND e.type IN ('view','fav') AND e.created_at >= datetime('now','-1 hour') LIMIT 5`).all(vid);
  const what = seen.length ? '\n\n👀 Looking at:\n' + seen.map(x => `• ${tg.h(x.ref)} ${tg.h(x.title_en || '')}`).join('\n') : '';
  await tg.emit('lead.back', { text: `🔥 <b>Client is back on the site</b>\n\n${tg.leadCard(l)}${what}\n\nA good moment to message them.`, buttons: tg.leadButtons(l) }, { agentId: l.assigned_to });
}

let timer;
function start() {
  if (timer) return;
  const run = () => tick().catch(e => console.warn('[crm-tasks] ' + e.message));
  timer = setInterval(run, 60e3); timer.unref?.();
  setTimeout(run, 15e3).unref?.();
}

module.exports = { DEFAULT_SEQ, sequences, saveSequences, add, complete, remove, forLead, list, overdueCount, applyStage, onCreated, onLeadChange, onReturn, tick, start, fill };
