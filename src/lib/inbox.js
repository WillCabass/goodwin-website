// Unified inbox: messages that clients write to the agency's Telegram bot and LINE account,
// answered from the CMS (CRM → Inbox). Every conversation is linked to a lead.
// Site AI-bot conversations are listed too (read-only, they live in ai_chats).
const { db, getSettings } = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS inbox_messages (
  id INTEGER PRIMARY KEY,
  channel TEXT NOT NULL,              -- telegram | line
  peer TEXT NOT NULL,                 -- Telegram chat id / LINE user id
  peer_name TEXT, peer_username TEXT,
  dir TEXT NOT NULL,                  -- in | out
  text TEXT,
  lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  user_id INTEGER,                    -- who answered (out)
  error TEXT,
  read_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_inbox_peer ON inbox_messages(channel, peer, id);
CREATE INDEX IF NOT EXISTS ix_inbox_lead ON inbox_messages(lead_id);
`);
db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES ('inbox_on','1')`).run();
db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES ('inbox_autoreply_en','Thank you! An agent will answer you here shortly.')`).run();
db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES ('inbox_autoreply_ru','Спасибо! Агент ответит вам здесь в ближайшее время.')`).run();

const CH = { telegram: 'Telegram', line: 'LINE', facebook: 'Facebook', instagram: 'Instagram', whatsapp: 'WhatsApp' }; // last three: CRM channels (src/lib/crm-channels.js)

// A client wrote to the bot. Returns the stored message.
async function incoming({ channel, peer, name, username, text, lang, phone }) {
  const S = getSettings();
  if (S.inbox_on === '0' || !text) return null;
  text = String(text).slice(0, 4000);
  peer = String(peer);
  const crm = require('./crm');
  const last = db.prepare(`SELECT lead_id, created_at FROM inbox_messages WHERE channel=? AND peer=? AND lead_id IS NOT NULL ORDER BY id DESC LIMIT 1`).get(channel, peer);
  let leadId = last && db.prepare('SELECT id FROM leads WHERE id=?').get(last.lead_id) ? last.lead_id : null;
  const first = !db.prepare('SELECT 1 FROM inbox_messages WHERE channel=? AND peer=? LIMIT 1').get(channel, peer);
  if (!leadId) {
    const messenger = CH[channel] + (username ? ' @' + username : '');
    const info = db.prepare(`INSERT INTO leads (kind, name, phone, messenger, message, lang, utm_source, utm_medium) VALUES ('chatbot', ?, ?, ?, ?, ?, ?, 'messenger')`)
      .run(name || (username ? '@' + username : CH[channel] + ' client'), phone || null, messenger, `[${CH[channel]}] ${text}`, lang === 'ru' ? 'ru' : 'en', channel);
    leadId = Number(info.lastInsertRowid);
    await crm.onCreated(leadId, CH[channel]).catch(e => console.warn('[inbox] crm: ' + e.message));
    try { require('./notify').forwardLead(crm.getLead(leadId)); } catch {}
  } else {
    crm.logEvent(leadId, 'note', `${CH[channel]}: ${text.slice(0, 1500)}`, name || CH[channel]);
    db.prepare(`UPDATE leads SET updated_at=datetime('now') WHERE id=?`).run(leadId);
    notifyTeam(leadId, channel, name || username, text);
  }
  const info = db.prepare(`INSERT INTO inbox_messages (channel, peer, peer_name, peer_username, dir, text, lead_id) VALUES (?,?,?,?, 'in', ?, ?)`)
    .run(channel, peer, name || null, username || null, text, leadId);
  if (first) {
    const msg = lang === 'ru' ? S.inbox_autoreply_ru : S.inbox_autoreply_en;
    if (msg && msg.trim()) await deliver(channel, peer, msg.trim()).then(() =>
      db.prepare(`INSERT INTO inbox_messages (channel, peer, dir, text, lead_id, read_at) VALUES (?,?, 'out', ?, ?, datetime('now'))`).run(channel, peer, msg.trim(), leadId)).catch(() => {});
  }
  return { id: Number(info.lastInsertRowid), lead_id: leadId };
}

function notifyTeam(leadId, channel, who, text) {
  try {
    const tg = require('./tg-notify');
    const l = require('./crm').getLead(leadId);
    const base = require('./integrations').baseUrl ? require('./integrations').baseUrl() : '';
    const buttons = /^https:/.test(base) ? [{ text: 'Answer in CMS', url: `${base}/admin/crm/inbox?c=${channel}:${encodeURIComponent(peerOf(leadId, channel) || '')}` }] : tg.leadButtons(l);
    tg.emit('inbox.message', { text: `💬 <b>${tg.h(who || 'Client')}</b> · ${CH[channel]}\n${tg.h(String(text).slice(0, 1500))}`, buttons }, { agentId: l && l.assigned_to }).catch(() => {});
  } catch (e) { console.warn('[inbox] notify: ' + e.message); }
}
const peerOf = (leadId, channel) => (db.prepare('SELECT peer FROM inbox_messages WHERE lead_id=? AND channel=? ORDER BY id DESC LIMIT 1').get(leadId, channel) || {}).peer;

async function deliver(channel, peer, text) {
  if (channel === 'telegram') {
    const alerts = require('./alerts');
    const token = alerts.tgToken(getSettings());
    if (!token) throw new Error('Telegram bot is not connected');
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: peer, text }), signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.description || 'Telegram error ' + r.status);
  } else if (channel === 'line') {
    const S = getSettings();
    if (!S.alerts_line_token) throw new Error('LINE is not connected');
    const r = await fetch('https://api.line.me/v2/bot/message/push', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.alerts_line_token }, body: JSON.stringify({ to: peer, messages: [{ type: 'text', text: text.slice(0, 4900) }] }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('LINE ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 200));
  } else if (['facebook', 'instagram', 'whatsapp'].includes(channel)) {
    await require('./crm-channels').deliver(channel, peer, text);
  } else throw new Error('Unknown channel');
}

// Agent answers from the CMS
async function reply(channel, peer, text, user) {
  text = String(text || '').trim().slice(0, 4000);
  if (!text) throw new Error('Type a message');
  const last = db.prepare('SELECT lead_id FROM inbox_messages WHERE channel=? AND peer=? ORDER BY id DESC LIMIT 1').get(channel, peer);
  if (!last) throw new Error('Conversation not found');
  let error = null;
  try { await deliver(channel, peer, text); } catch (e) { error = e.message; }
  db.prepare(`INSERT INTO inbox_messages (channel, peer, dir, text, lead_id, user_id, error, read_at) VALUES (?,?, 'out', ?, ?, ?, ?, datetime('now'))`).run(channel, peer, text, last.lead_id, user && user.id, error);
  if (last.lead_id && !error) {
    const crm = require('./crm');
    crm.logEvent(last.lead_id, 'note', `Answered in ${CH[channel]}: ${text.slice(0, 1500)}`, user && user.name);
    const l = db.prepare('SELECT status FROM leads WHERE id=?').get(last.lead_id);
    if (l && l.status === 'new') crm.update(last.lead_id, { status: 'in_progress' }, user && user.name);
  }
  if (error) throw new Error(error);
}

// Conversations, newest first. own = user id (only own leads).
function threads({ own } = {}) {
  const rows = db.prepare(`SELECT m.channel, m.peer, MAX(m.id) last_id, SUM(m.dir='in' AND m.read_at IS NULL) unread
    FROM inbox_messages m LEFT JOIN leads ld ON ld.id=m.lead_id ${own ? 'WHERE ld.assigned_to=@own' : ''}
    GROUP BY m.channel, m.peer ORDER BY last_id DESC LIMIT 300`).all(own ? { own } : {});
  const get = db.prepare(`SELECT m.*, ld.name AS lead_name, ld.status AS lead_status, u.name AS agent FROM inbox_messages m
    LEFT JOIN leads ld ON ld.id=m.lead_id LEFT JOIN users u ON u.id=ld.assigned_to WHERE m.id=?`);
  const nm = db.prepare(`SELECT peer_name, peer_username FROM inbox_messages WHERE channel=? AND peer=? AND dir='in' AND (peer_name IS NOT NULL OR peer_username IS NOT NULL) ORDER BY id DESC LIMIT 1`);
  return rows.map(r => { const m = get.get(r.last_id), n = nm.get(r.channel, r.peer) || {}; return { ...r, last: m, name: m.lead_name || n.peer_name || (n.peer_username ? '@' + n.peer_username : CH[r.channel] + ' client') }; });
}
function messages(channel, peer) {
  return db.prepare(`SELECT m.*, u.name AS author FROM inbox_messages m LEFT JOIN users u ON u.id=m.user_id WHERE channel=? AND peer=? ORDER BY id`).all(channel, peer);
}
function markRead(channel, peer) { db.prepare(`UPDATE inbox_messages SET read_at=datetime('now') WHERE channel=? AND peer=? AND dir='in' AND read_at IS NULL`).run(channel, peer); }
function unreadCount(own) {
  return db.prepare(`SELECT COUNT(*) n FROM inbox_messages m LEFT JOIN leads ld ON ld.id=m.lead_id WHERE m.dir='in' AND m.read_at IS NULL ${own ? 'AND ld.assigned_to=?' : ''}`).get(...(own ? [own] : [])).n;
}
// latest AI-bot conversations from the site (read-only)
function aiChats(own, limit = 30) {
  try {
    return db.prepare(`SELECT c.id, c.lead_id, c.updated_at, c.created_at, ld.name AS lead_name FROM ai_chats c LEFT JOIN leads ld ON ld.id=c.lead_id
      WHERE c.bot='site' ${own ? 'AND ld.assigned_to=@own' : ''} ORDER BY c.id DESC LIMIT @limit`).all({ own, limit });
  } catch { return []; }
}

module.exports = { CH, incoming, reply, threads, messages, markRead, unreadCount, aiChats, deliver };
