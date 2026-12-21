// CRM channels (like Kommo's "Digital pipeline → chats"): clients write to the agency in Facebook Messenger,
// Instagram Direct, WhatsApp Business (Cloud API) or the Telegram bot, and the conversation lands in CRM → Chats
// as a lead. Agents answer from the CRM. TikTok: leads from TikTok Lead Generation forms arrive via a webhook
// (TikTok direct messages need TikTok's Business Messaging API, which is invite-only).
// Only the CRM uses these channels; the public site is not affected.
// Settings live in the settings table (keys ch_*); tokens never leave the server.
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');

const GRAPH = 'https://graph.facebook.com/v26.0';
const IG_GRAPH = 'https://graph.instagram.com/v26.0';
const DAY = 24 * 3600e3;

// one random verify token for the Meta webhook, one secret for the TikTok lead webhook
for (const k of ['ch_meta_verify', 'ch_tiktok_key']) {
  if (!getSettings()[k]) setSetting(k, crypto.randomBytes(16).toString('hex'));
}

const KEYS = ['ch_meta_app_secret', 'ch_fb_page_id', 'ch_fb_token', 'ch_ig_id', 'ch_ig_token', 'ch_wa_phone_id', 'ch_wa_token', 'ch_wa_waba_id'];
const SECRET = new Set(['ch_meta_app_secret', 'ch_fb_token', 'ch_ig_token', 'ch_wa_token']);

function conf(s = getSettings()) {
  return {
    appSecret: s.ch_meta_app_secret || '', verify: s.ch_meta_verify || '',
    fb: { page: s.ch_fb_page_id || '', token: s.ch_fb_token || '' },
    ig: { id: s.ch_ig_id || '', token: s.ch_ig_token || '' },
    wa: { phone: s.ch_wa_phone_id || '', token: s.ch_wa_token || '', waba: s.ch_wa_waba_id || '' },
    tiktokKey: s.ch_tiktok_key || '',
  };
}
// what is switched on (for the channels page and the chat composer)
function status(s = getSettings()) {
  const c = conf(s);
  const alerts = require('./alerts');
  const tgTok = s.alerts_tg_token || s.telegram_bot_token;
  return {
    facebook: !!(c.fb.page && c.fb.token && c.appSecret),
    instagram: !!(c.ig.id && (c.ig.token || c.fb.token) && c.appSecret),
    whatsapp: !!(c.wa.phone && c.wa.token && c.appSecret),
    telegram: !!(tgTok && s.alerts_tg_ready === '1'),
    telegramBot: s.alerts_tg_username || '',
    tiktok: !!db.prepare(`SELECT 1 FROM leads WHERE utm_source='tiktok' AND utm_medium='lead_form' LIMIT 1`).get(),
    channels: alerts.channels ? alerts.channels(s) : {},
  };
}
// save the form from /crm/channels: empty secret fields keep the stored value
function save(b) {
  for (const k of KEYS) {
    if (b[k] === undefined) continue;
    const v = String(b[k] || '').trim().slice(0, 600);
    if (SECRET.has(k) && !v && !b['clear_' + k]) continue;
    setSetting(k, b['clear_' + k] ? '' : v);
  }
}
const mask = v => (v ? '•••• ' + String(v).slice(-4) : '');

// ---------- webhook (one URL for Messenger, Instagram and WhatsApp) ----------
function signatureOk(raw, header) {
  const secret = conf().appSecret;
  if (!secret || !header) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const got = String(header);
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
// Meta sends a batch of events; turn every client message into an inbox message (creates the lead on first contact)
async function onMeta(body) {
  const inbox = require('./inbox');
  const out = [];
  if (body.object === 'page' || body.object === 'instagram') {
    const channel = body.object === 'page' ? 'facebook' : 'instagram';
    for (const e of body.entry || []) {
      for (const m of e.messaging || []) {
        if (!m.message || m.message.is_echo || !m.sender || String(m.sender.id) === String(e.id)) continue;
        const text = m.message.text || attachText(m.message.attachments);
        if (!text) continue;
        const who = await profile(channel, m.sender.id).catch(() => ({}));
        out.push(await inbox.incoming({ channel, peer: m.sender.id, name: who.name, username: who.username, text }));
      }
    }
  } else if (body.object === 'whatsapp_business_account') {
    for (const e of body.entry || []) {
      for (const ch of e.changes || []) {
        const v = ch.value || {};
        const names = Object.fromEntries((v.contacts || []).map(c => [c.wa_id, c.profile && c.profile.name]));
        for (const m of v.messages || []) {
          const text = m.type === 'text' ? m.text && m.text.body
            : m.type === 'button' ? m.button && m.button.text
            : m.type === 'interactive' ? (m.interactive?.button_reply?.title || m.interactive?.list_reply?.title)
            : `[${m.type}]`;
          if (!text) continue;
          out.push(await inbox.incoming({ channel: 'whatsapp', peer: m.from, name: names[m.from] || null, text, phone: '+' + String(m.from).replace(/\D/g, '') }));
        }
      }
    }
  }
  return out.filter(Boolean);
}
const attachText = a => (Array.isArray(a) && a.length ? `[${a.map(x => x.type || 'file').join(', ')}]` : '');
// client's name (best effort; needs the page / Instagram token)
async function profile(channel, id) {
  const c = conf();
  if (channel === 'facebook' && c.fb.token) {
    const j = await get(`${GRAPH}/${encodeURIComponent(id)}?fields=first_name,last_name`, c.fb.token);
    return { name: [j.first_name, j.last_name].filter(Boolean).join(' ') || null };
  }
  if (channel === 'instagram') {
    const base = c.ig.token ? IG_GRAPH : GRAPH, tok = c.ig.token || c.fb.token;
    if (!tok) return {};
    const j = await get(`${base}/${encodeURIComponent(id)}?fields=name,username`, tok);
    return { name: j.name || null, username: j.username || null };
  }
  return {};
}
async function get(url, token) {
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(4000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
  return j;
}

// ---------- answer from the CRM ----------
// Meta lets a business answer within 24 h of the client's last message (Messenger / Instagram: up to 7 days with
// the "human agent" tag; WhatsApp: after 24 h only an approved template). We say so in plain words.
function lastIn(channel, peer) {
  const r = db.prepare(`SELECT created_at FROM inbox_messages WHERE channel=? AND peer=? AND dir='in' ORDER BY id DESC LIMIT 1`).get(channel, String(peer));
  return r ? Date.parse(r.created_at.replace(' ', 'T') + 'Z') : 0;
}
// hours left to answer freely (null = no limit on this channel)
function windowLeft(channel, peer) {
  if (!['facebook', 'instagram', 'whatsapp'].includes(channel)) return null;
  const t = lastIn(channel, peer);
  if (!t) return 0;
  return Math.max(0, Math.floor((t + DAY - Date.now()) / 3600e3));
}
async function deliver(channel, peer, text) {
  const c = conf();
  const old = Date.now() - lastIn(channel, peer) > DAY;
  if (channel === 'facebook') {
    if (!c.fb.token) throw new Error('Facebook Messenger is not connected');
    const body = { recipient: { id: peer }, message: { text: text.slice(0, 2000) }, messaging_type: old ? 'MESSAGE_TAG' : 'RESPONSE' };
    if (old) body.tag = 'HUMAN_AGENT';
    return post(`${GRAPH}/${c.fb.page || 'me'}/messages`, c.fb.token, body);
  }
  if (channel === 'instagram') {
    const tok = c.ig.token || c.fb.token;
    if (!tok) throw new Error('Instagram is not connected');
    const body = { recipient: { id: peer }, message: { text: text.slice(0, 1000) } };
    if (old) { body.messaging_type = 'MESSAGE_TAG'; body.tag = 'HUMAN_AGENT'; }
    return post(c.ig.token ? `${IG_GRAPH}/me/messages` : `${GRAPH}/${c.fb.page || 'me'}/messages`, tok, body);
  }
  if (channel === 'whatsapp') {
    if (!c.wa.token || !c.wa.phone) throw new Error('WhatsApp is not connected');
    if (old) throw new Error('More than 24 hours since the client last wrote. WhatsApp only allows an approved template message now: ask the client to write again, or call them.');
    return post(`${GRAPH}/${c.wa.phone}/messages`, c.wa.token, { messaging_product: 'whatsapp', recipient_type: 'individual', to: String(peer).replace(/\D/g, ''), type: 'text', text: { preview_url: true, body: text.slice(0, 4096) } });
  }
  throw new Error('Unknown channel');
}
async function post(url, token, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(friendly(j.error) || 'Meta error ' + r.status);
  return j;
}
function friendly(e) {
  if (!e) return '';
  if (e.code === 10 || e.error_subcode === 2018278 || e.code === 131047) return 'The 24-hour reply window has closed: the client has to write again first.';
  if (e.code === 190) return 'The access token has expired or was revoked: paste a new one in CRM → Channels.';
  return e.message || '';
}

// "Check" buttons on the channels page
async function check(channel) {
  const c = conf();
  if (channel === 'facebook') { const j = await get(`${GRAPH}/${c.fb.page || 'me'}?fields=name`, c.fb.token); return j.name; }
  if (channel === 'instagram') {
    if (c.ig.token) { const j = await get(`${IG_GRAPH}/me?fields=username`, c.ig.token); return '@' + j.username; }
    const j = await get(`${GRAPH}/${c.ig.id}?fields=username`, c.fb.token); return '@' + j.username;
  }
  if (channel === 'whatsapp') { const j = await get(`${GRAPH}/${c.wa.phone}?fields=display_phone_number,verified_name`, c.wa.token); return `${j.verified_name || ''} ${j.display_phone_number || ''}`.trim(); }
  throw new Error('Unknown channel');
}

// ---------- TikTok lead forms ----------
// Accepts the JSON that TikTok Leads Center / Zapier / Make send: flat fields or a list of {name, value}.
function tiktokLead(body) {
  const flat = {};
  const put = (k, v) => { if (v == null || v === '') return; flat[String(k).toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '')] = String(v).slice(0, 2000); };
  const walk = o => {
    if (Array.isArray(o)) for (const x of o) { if (x && (x.name || x.field_name || x.label) && (x.value !== undefined || x.values)) put(x.name || x.field_name || x.label, x.value ?? [].concat(x.values).join(', ')); else walk(x); }
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object') walk(v); else put(k, v); }
  };
  walk(body);
  const pick = (...ks) => { for (const k of ks) if (flat[k]) return flat[k]; return ''; };
  const name = pick('full_name', 'name', 'first_name') + (flat.last_name && !flat.full_name ? ' ' + flat.last_name : '');
  const phone = pick('phone_number', 'phone', 'mobile', 'whatsapp');
  const email = pick('email', 'e_mail', 'email_address');
  if (!name.trim() && !phone && !email) return null;
  const skip = new Set(['full_name', 'name', 'first_name', 'last_name', 'phone_number', 'phone', 'mobile', 'email', 'e_mail', 'email_address', 'key', 'token']);
  const rest = Object.entries(flat).filter(([k]) => !skip.has(k)).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join('\n');
  const crm = require('./crm');
  const id = crm.create({ name: name.trim() || null, phone: phone || null, email: email || null, message: ('[TikTok lead form]\n' + rest).slice(0, 4000), utm_source: 'tiktok', utm_medium: 'lead_form', utm_campaign: pick('campaign_name', 'campaign') || null, kind: 'enquiry' }, 'TikTok', 'api');
  crm.onCreated(id, 'TikTok').catch(() => {});
  try { require('./notify').forwardLead(crm.getLead(id)); } catch {}
  return id;
}

module.exports = { KEYS, conf, status, save, mask, signatureOk, onMeta, deliver, windowLeft, check, tiktokLead };
