// Telegram notifications for the agency team (Admin → CRM → Telegram).
// One bot (setting telegram_bot_token, also used by buyer alerts and autoposting unless they have their
// own bot), many chats: a private chat, an office group, a channel or an agent's own chat. Every chat has
// its own list of events, and a chat can be limited to the leads of one agent.
// Settings: tg_notify = JSON { chats: [...], pending: [...], sla_min, digest_hour, last_digest, offset }.
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');

const EVENTS = [
  { key: 'lead.new', group: 'Leads', label: 'New lead', hint: 'Any form on the site, call request, chat bot or buyer who subscribed to new listings', def: true },
  { key: 'lead.sla', group: 'Leads', label: 'Lead still not answered', hint: 'Reminder when a new lead stays in “New” longer than the time below', def: true },
  { key: 'lead.assigned', group: 'Leads', label: 'Lead assigned or passed to another agent', def: false },
  { key: 'lead.stage', group: 'Leads', label: 'Lead moved to another stage', hint: 'Contacted, Qualified, Viewing…', def: false },
  { key: 'lead.won', group: 'Leads', label: 'Deal won 🎉', def: true },
  { key: 'lead.lost', group: 'Leads', label: 'Lead lost or marked as spam', def: false },
  { key: 'lead.note', group: 'Leads', label: 'New comment on a lead', def: false },
  { key: 'task.due', group: 'Leads', label: 'Task is due', hint: 'A task on a lead (yours or from a follow-up plan) reached its time', def: true },
  { key: 'inbox.message', group: 'Leads', label: 'Client wrote to the bot', hint: 'A message from a client in the Telegram bot or LINE (CRM → Inbox)', def: true },
  { key: 'lead.back', group: 'Leads', label: 'Client is back on the site', hint: 'Someone who already sent a request opens the site again after 12+ hours, with what they look at', def: true },
  { key: 'digest.daily', group: 'Reports', label: 'Daily summary', hint: 'Yesterday’s leads by channel, deals and unanswered leads, every morning', def: true },
  { key: 'autopost.sent', group: 'Marketing', label: 'Listing posted to social networks', def: false, office: true },
  { key: 'autopost.failed', group: 'Marketing', label: 'Autoposting failed', def: true, office: true },
  { key: 'integration.failed', group: 'System', label: 'Lead not delivered to Kommo / webhook', def: true, office: true },
  { key: 'team.signup', group: 'System', label: 'New team member waits for approval', def: true, office: true },
];
const EVENT_KEYS = EVENTS.map(e => e.key);
const DEFAULT_EVENTS = (agentChat) => EVENTS.filter(e => e.def && !(agentChat && e.office)).map(e => e.key);

// ---------- config ----------
function conf() {
  const s = getSettings();
  let c = {};
  try { c = JSON.parse(s.tg_notify || '{}'); } catch {}
  c.chats = Array.isArray(c.chats) ? c.chats : [];
  c.pending = Array.isArray(c.pending) ? c.pending.filter(p => p.exp > Date.now()) : [];
  c.sla_min = Number(c.sla_min) > 0 ? Number(c.sla_min) : 15;
  c.digest_hour = c.digest_hour === undefined ? 9 : Number(c.digest_hour);
  // migrate the old single chat from Settings → Forms & leads
  if (!c.migrated) {
    c.migrated = 1;
    if (s.telegram_chat_id && !c.chats.length) c.chats.push(newChat({ chat_id: String(s.telegram_chat_id), title: 'Main chat', events: ['lead.new'] }));
    save(c);
  }
  return c;
}
function save(c) { setSetting('tg_notify', JSON.stringify(c)); }
function newChat(x) {
  return { id: crypto.randomBytes(4).toString('hex'), chat_id: String(x.chat_id), title: x.title || 'Chat', type: x.type || '', agent_id: x.agent_id ? Number(x.agent_id) : null, events: x.events || DEFAULT_EVENTS(!!x.agent_id), on: true, added_at: new Date().toISOString() };
}
const token = () => getSettings().telegram_bot_token || '';
const baseUrl = () => (process.env.BASE_URL || getSettings().site_url || '').replace(/\/+$/, '');

// ---------- Telegram API ----------
class TgError extends Error {}
async function api(method, body = {}, tk = token()) {
  if (!tk) throw new TgError('Add the bot token first');
  let r, j = {};
  try {
    r = await fetch(`https://api.telegram.org/bot${tk}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    j = await r.json().catch(() => ({}));
  } catch (e) { throw new TgError(e.name === 'TimeoutError' ? 'Telegram did not answer in 10 s' : 'Telegram is not reachable: ' + e.message); }
  if (!j.ok) throw Object.assign(new TgError(humanError(j)), { code: j.error_code, migrate: j.parameters?.migrate_to_chat_id });
  return j.result;
}
function humanError(j) {
  const d = j.description || 'Telegram error';
  if (j.error_code === 401) return 'The bot token is wrong. Copy it again from @BotFather.';
  if (/chat not found/i.test(d)) return 'Chat not found. Add the bot to this chat first, or check the Chat ID.';
  if (/bot was blocked/i.test(d)) return 'The person blocked the bot. Ask them to open the bot and press Start.';
  if (/not enough rights|need administrator/i.test(d)) return 'The bot has no right to post here. Make it an administrator of the channel.';
  if (/kicked/i.test(d)) return 'The bot was removed from this chat.';
  return d;
}
const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function checkBot(tk = token()) {
  const me = await api('getMe', {}, tk);
  return { id: me.id, username: me.username, name: me.first_name };
}

// ---------- sending ----------
async function sendTo(chat, msg) {
  const body = { chat_id: chat.chat_id, text: msg.text.slice(0, 4000), parse_mode: 'HTML', link_preview_options: { is_disabled: true } };
  if (msg.buttons && msg.buttons.length) body.reply_markup = { inline_keyboard: [msg.buttons] };
  try { await api('sendMessage', body); mark(chat.id, null); return true; }
  catch (e) {
    if (e.migrate) { setChat(chat.id, { chat_id: String(e.migrate) }); return sendTo({ ...chat, chat_id: String(e.migrate) }, msg); } // group became a supergroup
    if (e.code === 400 && /button|url/i.test(e.message) && body.reply_markup) { delete msg.buttons; return sendTo(chat, msg); }
    mark(chat.id, e.message);
    return false;
  }
}
function mark(chatId, error) {
  const c = conf(), ch = c.chats.find(x => x.id === chatId);
  if (!ch) return;
  if (error) { ch.last_error = error.slice(0, 200); ch.error_at = new Date().toISOString(); }
  else if (ch.last_error || !ch.last_ok || Date.now() - Date.parse(ch.last_ok) > 3600e3) { ch.last_error = null; ch.last_ok = new Date().toISOString(); }
  else return;
  save(c);
}
function setChat(id, patch) { const c = conf(), ch = c.chats.find(x => x.id === id); if (ch) { Object.assign(ch, patch); save(c); } return ch; }

// Send one event. events: a key or a list of keys from the most specific (one message per chat).
// opts.agentId: the lead's agent (chats limited to an agent get only their leads); opts.office: not for agent chats.
async function emit(events, build, opts = {}) {
  if (!token()) return 0;
  events = [].concat(events);
  const office = EVENTS.some(e => events.includes(e.key) && e.office);
  let n = 0;
  for (const ch of conf().chats) {
    if (!ch.on) continue;
    const ev = events.find(k => ch.events.includes(k));
    if (!ev) continue;
    if (ch.agent_id && (office || Number(opts.agentId) !== ch.agent_id)) continue;
    const msg = typeof build === 'function' ? build(ev, ch) : build;
    if (msg && await sendTo(ch, msg)) n++;
  }
  return n;
}

// ---------- messages ----------
const KIND = { enquiry: 'Question', viewing: 'Viewing request', valuation: 'Valuation request', list_property: 'Owner wants to list', callback: 'Call me back', request: 'Request', chatbot: 'Chat bot', saved_search: 'Subscribed to new listings' };
const money = n => n ? Number(n).toLocaleString('en') + ' THB' : '';
function lead(id) { return require('./crm').getLead(id); }
function leadButtons(l) {
  const b = [], base = baseUrl();
  if (/^https:\/\//.test(base)) b.push({ text: 'Open in CRM', url: `${base}/admin/leads/${l.id}` });
  const digits = String(l.phone || '').replace(/\D/g, '');
  if (digits.length >= 8) b.push({ text: 'WhatsApp', url: `https://wa.me/${digits}` });
  return b;
}
function who(l) { return h(l.name || l.phone || l.email || `Lead #${l.id}`); }
function leadCard(l) {
  const crm = require('./crm');
  return [
    l.name && `👤 ${h(l.name)}`,
    l.phone && `📞 ${h(l.phone)}`,
    l.email && `✉️ ${h(l.email)}`,
    l.messenger && `💬 Prefers: ${h(l.messenger)}`,
    l.ref && `🏠 ${h(l.ref)} — ${h(l.listing_title || '')}${l.price_sale || l.price_rent ? ' · ' + money(l.price_sale || l.price_rent) : ''}`,
    l.message && `📝 ${h(String(l.message).slice(0, 700))}`,
    `📊 ${h([l.source_label || crm.classify(l).label, l.utm_campaign, l.utm_term].filter(Boolean).join(' · '))}`,
    l.agent && `👔 Agent: ${h(l.agent)}`,
  ].filter(Boolean).join('\n');
}

async function leadNew(id) {
  const l = lead(id);
  if (!l) return 0;
  return emit('lead.new', { text: `🆕 <b>New lead</b> · ${h(KIND[l.kind] || l.kind)}\n\n${leadCard(l)}`, buttons: leadButtons(l) }, { agentId: l.assigned_to });
}

// Called by crm.update() with the lead before and after the change.
function onLeadChange(before, after, keys, actor) {
  const crm = require('./crm');
  const by = actor && actor !== 'system' ? ` · by ${h(actor)}` : '';
  const jobs = [];
  if (keys.includes('status')) {
    const st = after.status;
    const ev = st === 'won' ? ['lead.won', 'lead.stage'] : (st === 'lost' || st === 'spam') ? ['lead.lost', 'lead.stage'] : ['lead.stage'];
    jobs.push(emit(ev, k => {
      if (k === 'lead.won') return { text: `🎉 <b>Deal won!</b> ${who(after)}${after.deal_value ? ' · <b>' + money(after.deal_value) + '</b>' : ''}\n${after.ref ? '🏠 ' + h(after.ref) + ' · ' : ''}📊 ${h(after.source_label || '')}${after.utm_campaign ? ' · ' + h(after.utm_campaign) : ''}${after.agent ? '\n👔 ' + h(after.agent) : ''}`, buttons: leadButtons(after) };
      if (k === 'lead.lost') return { text: `${st === 'spam' ? '🚫 <b>Spam</b>' : '❌ <b>Lead lost</b>'}: ${who(after)}${after.lost_reason ? ' · ' + h(crm.reasonLabel(after.lost_reason)) : ''}\n📊 ${h(after.source_label || '')}${by}`, buttons: leadButtons(after) };
      return { text: `🔄 ${who(after)}: ${h(crm.statusLabel(before.status))} → <b>${h(crm.statusLabel(st))}</b>${by}`, buttons: leadButtons(after) };
    }, { agentId: after.assigned_to }));
  }
  if (keys.includes('assigned_to') && after.assigned_to) {
    jobs.push(emit('lead.assigned', { text: `👔 <b>Lead for ${h(after.agent || 'agent')}</b>${by}\n\n${leadCard(after)}`, buttons: leadButtons(after) }, { agentId: after.assigned_to }));
  }
  Promise.allSettled(jobs).catch(() => {});
}
function onNote(id, text, actor) {
  const l = lead(id);
  if (!l) return;
  emit('lead.note', { text: `💬 <b>${h(actor || 'Comment')}</b> on ${who(l)}:\n${h(String(text).slice(0, 1500))}`, buttons: leadButtons(l) }, { agentId: l.assigned_to }).catch(() => {});
}

// Integration failures: at most one message per target every 30 minutes.
const lastFail = new Map();
function integrationFailed(target, leadId, error) {
  const k = target, t = lastFail.get(k) || 0;
  if (Date.now() - t < 30 * 60e3) return;
  lastFail.set(k, Date.now());
  const name = target === 'kommo' ? 'Kommo' : 'Webhook “' + (db.prepare('SELECT name FROM crm_hooks WHERE id=?').get(Number(String(target).split(':')[1]))?.name || target) + '”';
  const base = baseUrl();
  emit('integration.failed', { text: `⚠️ <b>${h(name)} did not accept lead #${leadId}</b>\n${h(String(error || '').slice(0, 300))}\n\nCheck CRM → Integrations. The lead is safe in the CMS.`, buttons: /^https:/.test(base) ? [{ text: 'Open Integrations', url: base + '/admin/crm/integrations' }] : [] }).catch(() => {});
}
function autopost(post, ok) {
  const l = db.prepare('SELECT ref, title_en FROM listings WHERE id=?').get(post.listing_id) || {};
  const ch = { telegram: 'Telegram', facebook: 'Facebook', instagram: 'Instagram', line: 'LINE' }[post.channel] || post.channel;
  if (ok) emit('autopost.sent', { text: `📣 Posted to <b>${h(ch)}</b>: ${h(l.ref || '')} ${h(l.title_en || '')}`, buttons: post.external_url ? [{ text: 'Open post', url: post.external_url }] : [] }).catch(() => {});
  else emit('autopost.failed', { text: `⚠️ <b>${h(ch)} post failed</b>: ${h(l.ref || '')} ${h(l.title_en || '')}\n${h(String(post.error || '').slice(0, 300))}\n\nAuto posting → Autoposting shows the details.` }).catch(() => {});
}
function teamSignup(name, email, provider) {
  const base = baseUrl();
  emit('team.signup', { text: `🙋 <b>${h(name || email)}</b> (${h(email)}) signed in with ${h(provider)} and waits for approval.\nTeam → find the person → switch “Active” on.`, buttons: /^https:/.test(base) ? [{ text: 'Open Team', url: base + '/admin/users' }] : [] }).catch(() => {});
}

// ---------- timers: unanswered leads + daily summary ----------
async function checkSla() {
  const c = conf();
  if (!token() || !c.chats.some(x => x.on && x.events.includes('lead.sla'))) return;
  const rows = db.prepare(`SELECT id FROM leads WHERE status='new' AND first_reply_at IS NULL
    AND created_at <= datetime('now', @ago) AND created_at >= datetime('now', '-1 day')
    AND NOT EXISTS (SELECT 1 FROM lead_events e WHERE e.lead_id=leads.id AND e.type='tg_sla') LIMIT 20`).all({ ago: `-${c.sla_min} minutes` });
  for (const r of rows) {
    db.prepare(`INSERT INTO lead_events (lead_id,type,text,actor) VALUES (?, 'tg_sla', ?, 'system')`).run(r.id, `Telegram reminder: no answer in ${c.sla_min} min`);
    const l = lead(r.id);
    await emit('lead.sla', { text: `⏰ <b>No answer for ${c.sla_min}+ minutes</b>\n\n${leadCard(l)}\n\nCall the client and move the lead to “Contacted”.`, buttons: leadButtons(l) }, { agentId: l.assigned_to });
  }
}
function localParts(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
function digestText(agentId) {
  const crm = require('./crm');
  const f = agentId ? ' AND assigned_to=' + Number(agentId) : '';
  const since = `datetime('now','-1 day')`;
  const total = db.prepare(`SELECT COUNT(*) n FROM leads WHERE created_at >= ${since}${f}`).get().n;
  const by = db.prepare(`SELECT COALESCE(source_label,'Other') s, COUNT(*) n FROM leads WHERE created_at >= ${since}${f} GROUP BY s ORDER BY n DESC LIMIT 8`).all();
  const won = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(deal_value),0) v FROM leads WHERE status='won' AND status_at >= ${since}${f}`).get();
  const spam = db.prepare(`SELECT COUNT(*) n FROM leads WHERE created_at >= ${since} AND quality='spam'${f}`).get().n;
  const open = db.prepare(`SELECT COUNT(*) n FROM leads WHERE status='new'${f}`).get().n;
  const stages = db.prepare(`SELECT status, COUNT(*) n FROM leads WHERE status NOT IN ('won','lost','spam')${f} GROUP BY status`).all();
  return [
    `📊 <b>${agentId ? 'Your leads' : 'Leads'} in the last 24 hours: ${total}</b>`,
    by.length ? by.map(r => `• ${h(r.s)}: ${r.n}`).join('\n') : '• no new leads',
    won.n ? `🎉 Deals won: ${won.n}${won.v ? ' · ' + money(won.v) : ''}` : '',
    spam ? `🚫 Spam: ${spam}` : '',
    `\n⏳ Waiting for the first answer: <b>${open}</b>`,
    stages.length ? 'In work: ' + stages.map(s => `${h(crm.statusLabel(s.status))} ${s.n}`).join(' · ') : '',
  ].filter(Boolean).join('\n');
}
async function checkDigest() {
  const c = conf();
  if (!token() || c.digest_hour < 0) return;
  const { day, hour } = localParts(getSettings().timezone || 'Asia/Bangkok');
  if (hour < c.digest_hour || c.last_digest === day) return;
  c.last_digest = day; save(c);
  const base = baseUrl();
  for (const ch of c.chats.filter(x => x.on && x.events.includes('digest.daily'))) {
    await sendTo(ch, { text: digestText(ch.agent_id), buttons: /^https:/.test(base) ? [{ text: 'Open CRM', url: base + '/admin/leads' }] : [] });
  }
}

// ---------- connecting chats ----------
// The admin opens a t.me link with a one-time code; the bot gets "/start gw<code>" in a private chat
// or a group. Updates come by getUpdates (polled from the admin page) or through the buyer-alerts
// webhook when that is connected to the same bot.
function newCode(agentId) {
  const c = conf();
  const code = 'gw' + crypto.randomBytes(5).toString('hex');
  c.pending.push({ code, agent_id: agentId ? Number(agentId) : null, exp: Date.now() + 30 * 60e3 });
  save(c);
  return code;
}
async function onUpdate(u) {
  const m = u.message || u.channel_post;
  if (!m || !m.text) return false;
  const code = (m.text.match(/^\/start(?:@\w+)?\s+(gw[0-9a-f]{10})\b/) || [])[1];
  if (!code) return false;
  const c = conf(), p = c.pending.find(x => x.code === code);
  if (!p) { await api('sendMessage', { chat_id: m.chat.id, text: 'This link has expired. Open CRM → Telegram on the website and press the button again.' }).catch(() => {}); return true; }
  c.pending = c.pending.filter(x => x.code !== code);
  const chatId = String(m.chat.id);
  const title = m.chat.title || [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || 'Chat';
  let ch = c.chats.find(x => x.chat_id === chatId);
  if (ch) Object.assign(ch, { title, type: m.chat.type, on: true, ...(p.agent_id ? { agent_id: p.agent_id } : {}) });
  else { ch = newChat({ chat_id: chatId, title, type: m.chat.type, agent_id: p.agent_id }); c.chats.push(ch); }
  c.just_added = ch.id;
  save(c);
  const agent = p.agent_id ? db.prepare('SELECT name FROM users WHERE id=?').get(p.agent_id) : null;
  await api('sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: `✅ <b>Connected to ${h(getSettings().company_name || 'the website')}</b>\n${agent ? `Leads of ${h(agent.name)} will come here.` : 'Notifications from the website will come here.'}\nYou can choose which ones in CRM → Telegram.` }).catch(() => {});
  return true;
}
// Read pending updates when the bot has no webhook. Returns { mode: 'polling'|'webhook', added }.
async function poll() {
  const c = conf();
  const before = c.chats.length;
  try {
    const ups = await api('getUpdates', { offset: c.offset || 0, timeout: 0, allowed_updates: ['message', 'channel_post'] });
    for (const u of ups) {
      const handled = await onUpdate(u).catch(() => false);
      // updates that are not ours go to buyer alerts (/start, /stop) if it uses the same bot without a webhook
      if (!handled) try { await require('./alerts').onTelegramUpdate(u); } catch {}
    }
    if (ups.length) { const c2 = conf(); c2.offset = ups[ups.length - 1].update_id + 1; save(c2); }
    return { mode: 'polling', added: conf().chats.length - before };
  } catch (e) {
    if (e.code === 409) return { mode: 'webhook', added: conf().chats.length - before }; // webhook is set: updates come to /api/alerts/telegram
    throw e;
  }
}
// Add a channel or a chat by @username or numeric id (channels can't open t.me links with a code).
async function addManual(ref, agentId) {
  ref = String(ref || '').trim().replace(/^https?:\/\/t\.me\//, '@').replace(/^@?(?=[a-zA-Z]\w{3,}$)/, '@');
  if (!/^(@\w{4,}|-?\d{5,})$/.test(ref)) throw new TgError('Enter the channel like @mychannel or a Chat ID like -1001234567890');
  const chat = await api('getChat', { chat_id: ref });
  const c = conf();
  let ch = c.chats.find(x => x.chat_id === String(chat.id));
  if (!ch) { ch = newChat({ chat_id: String(chat.id), title: chat.title || chat.username || ref, type: chat.type, agent_id: agentId }); c.chats.push(ch); save(c); }
  return ch;
}
async function test(id) {
  const ch = conf().chats.find(x => x.id === id);
  if (!ch) throw new TgError('Chat not found');
  const base = baseUrl();
  const ok = await sendTo(ch, { text: `✅ <b>Test from ${h(getSettings().company_name || 'the website')}</b>\nThis chat gets: ${ch.events.map(k => EVENTS.find(e => e.key === k)?.label).filter(Boolean).join(', ') || 'nothing yet'}.`, buttons: /^https:/.test(base) ? [{ text: 'Open CRM', url: base + '/admin/leads' }] : [] });
  if (!ok) throw new TgError(conf().chats.find(x => x.id === id)?.last_error || 'Not sent');
  return ch;
}

let timer;
function start() {
  if (timer) return;
  const tick = () => { checkSla().catch(e => console.warn('[tg] sla: ' + e.message)); checkDigest().catch(e => console.warn('[tg] digest: ' + e.message)); };
  timer = setInterval(tick, 2 * 60e3); timer.unref?.();
  setTimeout(tick, 20e3).unref?.();
}

module.exports = {
  h, leadCard, leadButtons, EVENTS, EVENT_KEYS, DEFAULT_EVENTS, conf, save, setChat, api, checkBot, emit, leadNew, onLeadChange, onNote,
  integrationFailed, autopost, teamSignup, checkSla, checkDigest, digestText, newCode, onUpdate, poll, addManual, test, start, TgError, KIND,
};
