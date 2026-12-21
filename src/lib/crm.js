// CRM: lead pipeline, qualification, traffic-source attribution and data exchange with other CRMs.
//
//   Pipeline (leads.status):  new → in_progress (contacted) → qualified → viewing → won | lost | spam
//   Qualification (leads.quality): good (target) | bad (not target) | spam | NULL (not rated yet).
//     Set automatically from the status / lost reason (like Meta's lead quality feedback), can be overridden by hand.
//   Attribution: first-touch UTM + click ids (gclid, fbclid, yclid, ttclid, msclkid) + referrer + landing page.
//     classify() turns them into a channel (Google Ads, Meta Ads, SEO, Social, Referral, Direct…).
//
//   Outgoing: webhooks (JSON / flat JSON / Bitrix24), native Kommo API (lead + contact + UTM fields + note).
//   Incoming: Kommo status webhook, REST API /api/crm/* with a token (create/update/list leads from any CRM).
//   Offline conversions: GA4 + Meta (src/lib/analytics.js), Google Ads click-conversion CSV feed.
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');

// ---------- schema ----------
const cols = () => db.prepare('PRAGMA table_info(leads)').all().map(c => c.name);
{
  const have = cols();
  for (const [c, t] of Object.entries({
    channel: 'TEXT', source_label: 'TEXT', landing_url: 'TEXT',
    yclid: 'TEXT', ttclid: 'TEXT', msclkid: 'TEXT',
    quality: 'TEXT', quality_manual: 'INTEGER DEFAULT 0', lost_reason: 'TEXT', deal_value: 'INTEGER',
    external_id: 'TEXT', external_source: 'TEXT', kommo_id: 'INTEGER',
    updated_at: 'TEXT', status_at: 'TEXT', first_reply_at: 'TEXT',
  })) if (!have.includes(c)) db.exec(`ALTER TABLE leads ADD COLUMN ${c} ${t}`);
}
{
  const u = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!u.includes('ref_code')) db.exec('ALTER TABLE users ADD COLUMN ref_code TEXT');
  if (!u.includes('gets_leads')) db.exec('ALTER TABLE users ADD COLUMN gets_leads INTEGER DEFAULT 1');
  if (!cols().includes('agent_ref')) db.exec('ALTER TABLE leads ADD COLUMN agent_ref TEXT');
}
db.exec(`
CREATE INDEX IF NOT EXISTS ix_leads_created ON leads(created_at);
CREATE INDEX IF NOT EXISTS ix_leads_ext ON leads(external_id);
CREATE INDEX IF NOT EXISTS ix_leads_kommo ON leads(kommo_id);
-- lead timeline: status changes, notes, deliveries to other systems
CREATE TABLE IF NOT EXISTS lead_events (
  id INTEGER PRIMARY KEY,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  type TEXT NOT NULL,          -- created | status | quality | note | assign | value | sync | api
  text TEXT,
  actor TEXT,                  -- user name, "Kommo", "API", "system"
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_lead_events ON lead_events(lead_id);
-- outgoing webhooks (Make, Zapier, n8n, Bitrix24, any CRM)
CREATE TABLE IF NOT EXISTS crm_hooks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'json',   -- json | flat | bitrix
  events TEXT NOT NULL DEFAULT 'lead.created',
  secret TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS crm_deliveries (
  id INTEGER PRIMARY KEY,
  target TEXT NOT NULL,                  -- hook:<id> | kommo
  lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  event TEXT, ok INTEGER, code INTEGER, response TEXT, attempt INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_crm_deliveries ON crm_deliveries(target, id);
`);

// ---------- dictionaries ----------
const STATUSES = [
  { key: 'new', label: 'New', ru: 'Новая', hint: 'Nobody has answered yet' },
  { key: 'in_progress', label: 'Contacted', ru: 'Связались', hint: 'You are talking to the client' },
  { key: 'qualified', label: 'Qualified', ru: 'Квалифицирован', hint: 'Real buyer or tenant with budget and dates' },
  { key: 'viewing', label: 'Viewing', ru: 'Показ', hint: 'A viewing is booked or done' },
  { key: 'won', label: 'Won', ru: 'Сделка', hint: 'Deal closed (sold or rented)' },
  { key: 'lost', label: 'Lost', ru: 'Отказ', hint: 'Will not buy: choose the reason' },
  { key: 'spam', label: 'Spam', ru: 'Спам', hint: 'Bot, fake or not a client at all' },
];
const STATUS_KEYS = STATUSES.map(s => s.key);
const statusLabel = k => (STATUSES.find(s => s.key === k) || {}).label || k;

const QUALITY = [
  { key: 'good', label: 'Target', ru: 'Целевой', hint: 'A real potential client' },
  { key: 'bad', label: 'Not target', ru: 'Нецелевой', hint: 'Real person, but not our client' },
  { key: 'spam', label: 'Spam', ru: 'Спам', hint: 'Bot or fake contacts' },
];
const qualityLabel = k => (QUALITY.find(q => q.key === k) || {}).label || 'Not rated';

// Lost reasons; quality = what the reason says about the lead itself (Meta / Google learn from it).
const LOST_REASONS = [
  { key: 'no_answer', label: 'Could not reach the client', quality: 'bad' },
  { key: 'wrong_contact', label: 'Wrong or fake phone / email', quality: 'spam' },
  { key: 'out_of_budget', label: 'Budget does not fit', quality: 'bad' },
  { key: 'wrong_segment', label: 'Wants another area / type / not for sale', quality: 'bad' },
  { key: 'realtor', label: 'Agent, realtor or seller of services', quality: 'bad' },
  { key: 'duplicate', label: 'Duplicate of another lead', quality: 'bad' },
  { key: 'just_browsing', label: 'Just browsing, no real plans', quality: 'bad' },
  { key: 'postponed', label: 'Postponed the purchase', quality: 'good' },
  { key: 'bought_elsewhere', label: 'Bought / rented elsewhere', quality: 'good' },
  { key: 'price_terms', label: 'Did not agree on price or terms', quality: 'good' },
  { key: 'other', label: 'Other reason', quality: null },
];
const reasonLabel = k => (LOST_REASONS.find(r => r.key === k) || {}).label || k || '';

// Quality implied by the pipeline (used unless someone set the quality by hand).
function autoQuality(status, reason) {
  if (status === 'spam') return 'spam';
  if (['qualified', 'viewing', 'won'].includes(status)) return 'good';
  if (status === 'lost') return (LOST_REASONS.find(r => r.key === reason) || {}).quality ?? null;
  return null;
}

// ---------- traffic source ----------
const CHANNELS = {
  google_ads: 'Google Ads', meta_ads: 'Meta Ads', yandex_direct: 'Yandex Direct', tiktok_ads: 'TikTok Ads', microsoft_ads: 'Microsoft Ads',
  paid_other: 'Other paid', seo: 'Search (SEO)', social: 'Social (organic)', messenger: 'Messengers', email: 'Email',
  referral: 'Referral sites', direct: 'Direct', offline: 'Offline / manual', api: 'Other CRM / API',
};
const SEARCH = /(^|\.)(google\.|bing\.com|yandex\.|ya\.ru|duckduckgo\.com|yahoo\.|baidu\.com|naver\.com|ecosia\.org|search\.brave\.com)/;
const SOCIAL = /(^|\.)(facebook\.com|fb\.com|instagram\.com|t\.co|twitter\.com|x\.com|linkedin\.com|lnkd\.in|vk\.com|ok\.ru|youtube\.com|tiktok\.com|pinterest\.|reddit\.com|threads\.net)/;
const MESSENGER = /(^|\.)(t\.me|telegram\.|whatsapp\.com|wa\.me|line\.me|web\.telegram\.org)/;
const PAID_MEDIUM = /^(cpc|ppc|paid|paidsocial|paid_social|paid-social|cpm|cpa|cpv|display|banner|retargeting|ads?)$/i;

const MANUAL = { phone: 'Phone call', 'walk-in': 'Walk-in', whatsapp: 'WhatsApp chat', line: 'LINE chat', facebook: 'Facebook / Instagram (manual)', google: 'Google (manual)', referral: 'Recommendation', ddproperty: 'Property portal', signboard: 'Sign on the building', event: 'Exhibition / event' };
function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } }

// → { channel, label } for a lead (stored on insert, recomputed by backfill)
function classify(l) {
  const src = String(l.utm_source || '').toLowerCase().trim(), med = String(l.utm_medium || '').toLowerCase().trim();
  const ref = host(l.referrer);
  const tag = (channel, label) => ({ channel, label: label || CHANNELS[channel] });
  if (l.external_source === 'manual') return tag('offline', MANUAL[src] || (src ? src : 'Added by hand'));
  if (l.external_source && !src && !l.gclid && !l.fbclid) return tag('api', `From ${l.external_source}`);
  if (l.gclid || ((src === 'google' || src === 'adwords') && PAID_MEDIUM.test(med))) return tag('google_ads');
  if (l.yclid || (/^(yandex|direct)/.test(src) && PAID_MEDIUM.test(med))) return tag('yandex_direct');
  if (l.ttclid || (src.includes('tiktok') && PAID_MEDIUM.test(med))) return tag('tiktok_ads');
  if (l.msclkid || (/bing|microsoft/.test(src) && PAID_MEDIUM.test(med))) return tag('microsoft_ads');
  if ((/^(fb|facebook|ig|instagram|meta|an|msg)$/.test(src) && (PAID_MEDIUM.test(med) || !med)) || (l.fbclid && !src)) return tag('meta_ads');
  if (src) {
    const sm = `${src}${med ? ' / ' + med : ''}`;
    if (PAID_MEDIUM.test(med)) return tag('paid_other', sm);
    if (/e-?mail|newsletter/.test(med) || /e-?mail|newsletter|mailchimp|sendpulse|unisender/.test(src)) return tag('email', sm);
    if (/^(telegram|whatsapp|line|viber|tg|wa)$/.test(src) || med === 'messenger') return tag('messenger', sm);
    if (/social|smm|post|story|bio/.test(med) || /^(facebook|instagram|fb|ig|youtube|tiktok|vk|linkedin|twitter|x)$/.test(src)) return tag('social', sm);
    if (med === 'organic') return tag('seo', sm);
    return tag('referral', sm);
  }
  if (ref) {
    if (SEARCH.test(ref)) { const n = ref.split('.').slice(-2, -1)[0] || ref; return tag('seo', `${n[0].toUpperCase() + n.slice(1)} (organic)`); }
    if (SOCIAL.test(ref)) return tag('social', ref);
    if (MESSENGER.test(ref)) return tag('messenger', ref);
    return tag('referral', ref);
  }
  return tag('direct');
}

// ---------- helpers ----------
const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
function logEvent(leadId, type, text, actor = 'system') {
  db.prepare('INSERT INTO lead_events (lead_id,type,text,actor) VALUES (?,?,?,?)').run(leadId, type, text == null ? null : String(text).slice(0, 2000), actor);
}
function getLead(id) {
  return db.prepare(`SELECT ld.*, l.ref, l.slug AS listing_slug, l.title_en AS listing_title, l.price_sale, l.price_rent, u.name AS agent, u.email AS agent_email
    FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN users u ON u.id=ld.assigned_to WHERE ld.id=?`).get(id);
}
function baseUrl() { return (process.env.BASE_URL || getSettings().site_url || '').replace(/\/+$/, ''); }

// One-time and on-boot: fill channel for old leads, migrate the old single webhook from Settings.
function backfill() {
  const rows = db.prepare('SELECT * FROM leads WHERE channel IS NULL').all();
  const up = db.prepare('UPDATE leads SET channel=?, source_label=?, quality=COALESCE(quality, ?) WHERE id=?');
  db.transaction(() => { for (const r of rows) { const c = classify(r); up.run(c.channel, c.label, autoQuality(r.status, r.lost_reason), r.id); } })();
  const s = getSettings();
  if (s.kommo_webhook && !s.crm_hooks_migrated) {
    db.prepare(`INSERT INTO crm_hooks (name,url,format,events) VALUES (?,?,?,?)`).run('Webhook from Settings', s.kommo_webhook, 'flat', 'lead.created');
  }
  if (!s.crm_hooks_migrated) setSetting('crm_hooks_migrated', '1');
}
backfill();

// ---------- payloads ----------
function payload(l, event) {
  const base = baseUrl();
  return {
    event, sent_at: new Date().toISOString(),
    lead: {
      id: l.id, created_at: l.created_at, updated_at: l.updated_at || l.created_at,
      status: l.status, status_label: statusLabel(l.status),
      quality: l.quality || null, quality_label: l.quality ? qualityLabel(l.quality) : null,
      lost_reason: l.lost_reason || null, lost_reason_label: l.lost_reason ? reasonLabel(l.lost_reason) : null,
      deal_value: l.deal_value || null, currency: 'THB',
      form: l.kind, name: l.name || null, phone: l.phone || null, email: l.email || null, messenger: l.messenger || null,
      message: l.message || null, lang: l.lang || null, note: l.note || null,
      listing: l.listing_id ? { id: l.listing_id, ref: l.ref, title: l.listing_title, price: l.price_sale || l.price_rent || null, url: base && l.listing_slug ? `${base}/property/${l.listing_slug}` : null } : null,
      agent: l.agent ? { name: l.agent, email: l.agent_email } : null,
      attribution: {
        channel: l.channel, channel_label: CHANNELS[l.channel] || l.channel, source_label: l.source_label,
        utm_source: l.utm_source, utm_medium: l.utm_medium, utm_campaign: l.utm_campaign, utm_term: l.utm_term, utm_content: l.utm_content,
        gclid: l.gclid, fbclid: l.fbclid, yclid: l.yclid, ttclid: l.ttclid, msclkid: l.msclkid,
        referrer: l.referrer, landing_url: l.landing_url, page_url: l.page_url,
        ga_client_id: l.ga_client_id || null, ym_client_id: l.ym_client_id || null,
      },
      external_id: l.external_id || null, kommo_id: l.kommo_id || null,
      admin_url: base ? `${base}/admin/leads/${l.id}` : null,
    },
  };
}
// Old single-webhook format (kept for hooks migrated from Settings → "flat")
function flatPayload(l, event) {
  return {
    source: 'website', event, id: l.id, kind: l.kind, status: l.status, quality: l.quality, lost_reason: l.lost_reason, deal_value: l.deal_value,
    name: l.name, phone: l.phone, email: l.email, messenger: l.messenger, message: l.message,
    listing_ref: l.ref || null, listing_title: l.listing_title || null, price: l.price_sale || l.price_rent || null,
    page_url: l.page_url, landing_url: l.landing_url, lang: l.lang, channel: CHANNELS[l.channel] || l.channel,
    utm_source: l.utm_source, utm_medium: l.utm_medium, utm_campaign: l.utm_campaign, utm_term: l.utm_term, utm_content: l.utm_content,
    gclid: l.gclid, fbclid: l.fbclid, yclid: l.yclid, referrer: l.referrer, created_at: l.created_at,
  };
}
// Bitrix24 incoming webhook → crm.lead.add / crm.lead.update
function bitrixRequest(hook, l, event) {
  let url = hook.url.trim().replace(/\/+$/, '');
  url = url.replace(/\/crm\.lead\.(add|update)(\.json)?$/, '');
  const fields = {
    TITLE: `${l.name || 'Website lead'} — ${l.kind}${l.ref ? ' ' + l.ref : ''}`,
    NAME: l.name || '', SOURCE_ID: 'WEB', SOURCE_DESCRIPTION: CHANNELS[l.channel] || l.channel || '',
    COMMENTS: [l.message, l.ref && `Listing: ${l.ref} ${l.listing_title || ''}`, l.page_url && `Page: ${l.page_url}`].filter(Boolean).join('\n'),
    UTM_SOURCE: l.utm_source || '', UTM_MEDIUM: l.utm_medium || '', UTM_CAMPAIGN: l.utm_campaign || '', UTM_TERM: l.utm_term || '', UTM_CONTENT: l.utm_content || '',
  };
  if (l.phone) fields.PHONE = [{ VALUE: l.phone, VALUE_TYPE: 'WORK' }];
  if (l.email) fields.EMAIL = [{ VALUE: l.email, VALUE_TYPE: 'WORK' }];
  if (event !== 'lead.created') {
    return { url: `${url}/crm.timeline.comment.add.json`, body: null, skip: true }; // Bitrix gets only new leads
  }
  return { url: `${url}/crm.lead.add.json`, body: { fields, params: { REGISTER_SONET_EVENT: 'Y' } } };
}

function signature(secret, body) { return 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex'); }

async function postJson(url, obj, headers = () => ({})) {
  const body = JSON.stringify(obj);
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'GoodwinCMS-Webhook/1.0', ...headers(body) }, body, signal: AbortSignal.timeout(10000) });
  const text = (await r.text().catch(() => '')).slice(0, 500);
  return { ok: r.ok, code: r.status, text };
}

function recordDelivery(target, leadId, event, res, attempt) {
  db.prepare('INSERT INTO crm_deliveries (target,lead_id,event,ok,code,response,attempt) VALUES (?,?,?,?,?,?,?)')
    .run(target, leadId, event, res.ok ? 1 : 0, res.code || null, res.text || null, attempt);
  // keep the log small
  db.prepare(`DELETE FROM crm_deliveries WHERE id < (SELECT MIN(id) FROM (SELECT id FROM crm_deliveries ORDER BY id DESC LIMIT 2000))`).run();
}

async function sendHook(hook, l, event, attempt = 1) {
  let res;
  try {
    if (hook.format === 'bitrix') {
      const rq = bitrixRequest(hook, l, event);
      if (rq.skip) return null;
      res = await postJson(rq.url, rq.body, () => ({}));
      if (res.ok && /"error"/.test(res.text)) res.ok = false;
    } else {
      const obj = hook.format === 'flat' ? flatPayload(l, event) : payload(l, event);
      res = await postJson(hook.url, obj, body => ({ 'X-Goodwin-Event': event, ...(hook.secret ? { 'X-Goodwin-Signature': signature(hook.secret, body) } : {}) }));
    }
  } catch (e) { res = { ok: false, code: 0, text: e.name === 'TimeoutError' ? 'Timeout (10 s)' : e.message }; }
  recordDelivery('hook:' + hook.id, l.id, event, res, attempt);
  if (!res.ok && attempt < 3 && res.code !== 400 && res.code !== 404) {
    setTimeout(() => sendHook(hook, getLead(l.id) || l, event, attempt + 1).catch(() => {}), attempt * 60000).unref?.();
  } else if (!res.ok) require('./tg-notify').integrationFailed('hook:' + hook.id, l.id, res.text || 'HTTP ' + res.code);
  return res;
}

function hooksFor(event) {
  return db.prepare('SELECT * FROM crm_hooks WHERE active=1').all().filter(h => h.events.split(',').includes(event));
}

// ---------- Kommo (amoCRM) native API ----------
// Settings: crm_kommo_domain (e.g. mycompany.kommo.com), crm_kommo_token (long-lived token), crm_kommo_pipeline,
// crm_kommo_status (first stage), crm_kommo_user (responsible), crm_kommo_map (JSON {kommoStatusId: ourStatus}),
// crm_kommo_hook_token (secret in the URL of Kommo → site webhook).
function kommoConf() {
  const s = getSettings();
  const domain = String(s.crm_kommo_domain || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  let map = {};
  try { map = JSON.parse(s.crm_kommo_map || '{}'); } catch {}
  return {
    on: s.crm_kommo_on === '1' && !!domain && !!s.crm_kommo_token,
    domain, token: s.crm_kommo_token || '', pipeline: Number(s.crm_kommo_pipeline) || null, status: Number(s.crm_kommo_status) || null,
    user: Number(s.crm_kommo_user) || null, map, hookToken: s.crm_kommo_hook_token || '', tags: s.crm_kommo_tags !== '0',
  };
}
class KommoError extends Error {}
async function kommo(path, opt = {}, conf = kommoConf()) {
  if (!conf.domain || !conf.token) throw new KommoError('Kommo is not connected: fill in the account address and the token');
  const r = await fetch(`https://${conf.domain}/api/v4${path}`, {
    ...opt, headers: { Authorization: `Bearer ${conf.token}`, 'Content-Type': 'application/json', ...(opt.headers || {}) }, signal: AbortSignal.timeout(12000),
  });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new KommoError('Kommo rejected the token (401). Create a new long-lived token and paste it again.');
  if (!r.ok) throw new KommoError(`Kommo error ${r.status}: ${j.title || ''} ${j.detail || ''} ${JSON.stringify(j['validation-errors'] || '').slice(0, 300)}`.trim());
  return j;
}
async function kommoPipelines(conf) {
  const j = await kommo('/leads/pipelines', {}, conf);
  return (j._embedded?.pipelines || []).map(p => ({ id: p.id, name: p.name, main: p.is_main, statuses: (p._embedded?.statuses || []).map(s => ({ id: s.id, name: s.name, type: s.type })) }));
}
async function kommoUsers(conf) {
  const j = await kommo('/users?limit=250', {}, conf);
  return (j._embedded?.users || []).map(u => ({ id: u.id, name: u.name, email: u.email }));
}
// Tracking (UTM) fields exist in every Kommo account with type tracking_data; match them by code.
let trackingCache = { at: 0, list: [] };
async function kommoTrackingFields(conf) {
  if (Date.now() - trackingCache.at < 3600e3 && trackingCache.domain === conf.domain) return trackingCache.list;
  const list = [];
  for (let page = 1; page <= 5; page++) {
    const j = await kommo(`/leads/custom_fields?limit=250&page=${page}`, {}, conf).catch(() => ({}));
    const f = j._embedded?.custom_fields || [];
    for (const x of f) if (x.type === 'tracking_data' || /^(UTM_|GCLID|FBCLID|YCLID|REFERRER|_YM_UID|GACLIENTID|FROM)/i.test(x.code || '')) list.push({ id: x.id, code: String(x.code || '').toLowerCase(), name: x.name });
    if (f.length < 250) break;
  }
  trackingCache = { at: Date.now(), domain: conf.domain, list };
  return list;
}
async function kommoCreate(l) {
  const conf = kommoConf();
  if (!conf.on) return null;
  const tracking = await kommoTrackingFields(conf).catch(() => []);
  const vals = { utm_source: l.utm_source, utm_medium: l.utm_medium, utm_campaign: l.utm_campaign, utm_term: l.utm_term, utm_content: l.utm_content,
    gclid: l.gclid, fbclid: l.fbclid, yclid: l.yclid, referrer: l.referrer || l.landing_url, _ym_uid: l.ym_client_id, gaclientid: l.ga_client_id, from: CHANNELS[l.channel] || l.channel };
  const cf = tracking.filter(t => vals[t.code]).map(t => ({ field_id: t.id, values: [{ value: String(vals[t.code]).slice(0, 250) }] }));
  const contactCf = [];
  if (l.phone) contactCf.push({ field_code: 'PHONE', values: [{ value: l.phone, enum_code: 'WORK' }] });
  if (l.email) contactCf.push({ field_code: 'EMAIL', values: [{ value: l.email, enum_code: 'WORK' }] });
  const lead = {
    name: `${l.name || 'Website lead'} · ${l.kind}${l.ref ? ' · ' + l.ref : ''}`,
    ...(l.listing_id && (l.price_sale || l.price_rent) ? { price: l.price_sale || l.price_rent } : {}),
    ...(conf.pipeline ? { pipeline_id: conf.pipeline } : {}), ...(conf.status ? { status_id: conf.status } : {}),
    ...(conf.user ? { responsible_user_id: conf.user } : {}),
    ...(cf.length ? { custom_fields_values: cf } : {}),
    _embedded: {
      contacts: [{ first_name: l.name || 'Website lead', ...(contactCf.length ? { custom_fields_values: contactCf } : {}) }],
      ...(conf.tags ? { tags: [{ name: 'website' }, { name: CHANNELS[l.channel] || l.channel || 'direct' }, ...(l.utm_campaign ? [{ name: String(l.utm_campaign).slice(0, 40) }] : [])] } : {}),
    },
  };
  const j = await kommo('/leads/complex', { method: 'POST', body: JSON.stringify([lead]) }, conf);
  const id = Array.isArray(j) ? j[0]?.id : j?._embedded?.leads?.[0]?.id;
  if (!id) throw new KommoError('Kommo did not return the new lead id');
  db.prepare('UPDATE leads SET kommo_id=? WHERE id=?').run(id, l.id);
  const text = [
    `Website lead #${l.id} (${l.kind})`, l.message && `Message: ${l.message}`, l.messenger && `Prefers: ${l.messenger}`,
    l.ref && `Listing: ${l.ref} ${l.listing_title || ''}`, `Source: ${l.source_label || CHANNELS[l.channel] || ''}`,
    l.utm_campaign && `Campaign: ${l.utm_campaign}${l.utm_term ? ' / ' + l.utm_term : ''}`, l.page_url && `Page: ${l.page_url}`,
    baseUrl() && `CMS: ${baseUrl()}/admin/leads/${l.id}`,
  ].filter(Boolean).join('\n');
  await kommo(`/leads/${id}/notes`, { method: 'POST', body: JSON.stringify([{ note_type: 'common', params: { text } }]) }, conf).catch(() => {});
  return id;
}
async function sendKommo(l) {
  let res;
  try { const id = await kommoCreate(l); if (id == null) return null; res = { ok: true, code: 200, text: `Kommo lead ${id}` }; logEvent(l.id, 'sync', `Sent to Kommo (lead ${id})`); }
  catch (e) { res = { ok: false, code: 0, text: e.message }; logEvent(l.id, 'sync', `Kommo: ${e.message}`); require('./tg-notify').integrationFailed('kommo', l.id, e.message); }
  recordDelivery('kommo', l.id, 'lead.created', res, 1);
  return res;
}
// Default Kommo → site mapping: 142 = "Closed - won", 143 = "Closed - lost" in every Kommo account.
function mapKommoStatus(statusId, conf = kommoConf()) {
  const m = conf.map[String(statusId)];
  if (m && STATUS_KEYS.includes(m)) return m;
  if (Number(statusId) === 142) return 'won';
  if (Number(statusId) === 143) return 'lost';
  return null;
}

// ---------- agents: personal links + automatic assignment ----------
// Every user gets a short code; a link like https://site/?agent=anna (any page) remembers the agent in the
// visitor's browser for 90 days, and leads from that visitor are assigned to that agent.
function slugCode(name) {
  return String(name || 'agent').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().split(/\s+/)[0].replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'agent';
}
function ensureAgentCodes() {
  for (const u of db.prepare("SELECT id, name FROM users WHERE ref_code IS NULL OR ref_code=''").all()) {
    let code = slugCode(u.name), n = 1;
    while (db.prepare('SELECT 1 FROM users WHERE ref_code=? AND id!=?').get(code, u.id)) code = `${slugCode(u.name)}${++n}`;
    db.prepare('UPDATE users SET ref_code=? WHERE id=?').run(code, u.id);
  }
}
ensureAgentCodes();
function setAgentCode(userId, code) {
  code = String(code || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
  if (!code) throw new Error('The code may contain only latin letters, digits and dashes');
  if (db.prepare('SELECT 1 FROM users WHERE ref_code=? AND id!=?').get(code, userId)) throw new Error(`The code “${code}” is taken by another agent`);
  db.prepare('UPDATE users SET ref_code=? WHERE id=?').run(code, userId);
  return code;
}
// Who gets a new lead: personal link → listing's agent (optional) → round robin (optional) → nobody.
function pickAgent(l) {
  const s = getSettings();
  if (l.agent_ref) {
    const u = db.prepare('SELECT id, name FROM users WHERE ref_code=? AND active=1').get(String(l.agent_ref).toLowerCase());
    if (u) return { ...u, why: 'personal link' };
  }
  if (s.crm_assign_listing_agent !== '0' && l.listing_id) {
    const u = db.prepare('SELECT u.id, u.name FROM listings l JOIN users u ON u.id=l.agent_id WHERE l.id=? AND u.active=1 AND u.gets_leads=1').get(l.listing_id);
    if (u) return { ...u, why: 'agent of the listing' };
  }
  if (s.crm_assign_mode === 'round_robin') {
    const pool = db.prepare('SELECT id, name FROM users WHERE active=1 AND gets_leads=1 ORDER BY id').all();
    if (pool.length) {
      const last = Number(s.crm_rr_last) || 0;
      const next = pool.find(u => u.id > last) || pool[0];
      setSetting('crm_rr_last', String(next.id));
      return { ...next, why: 'round robin' };
    }
  }
  return null;
}

// ---------- lifecycle ----------
// Called right after a lead is inserted (site form, API, manual).
async function onCreated(leadId, actor = 'website') {
  const l0 = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!l0) return;
  const c = classify(l0);
  db.prepare('UPDATE leads SET channel=?, source_label=?, updated_at=?, status_at=? WHERE id=?').run(c.channel, c.label, now(), now(), leadId);
  logEvent(leadId, 'created', `Lead created · ${c.label}`, actor);
  if (!l0.assigned_to) {
    const a = pickAgent(l0);
    if (a) { db.prepare('UPDATE leads SET assigned_to=? WHERE id=?').run(a.id, leadId); logEvent(leadId, 'assign', `Assigned to ${a.name} (${a.why})`, 'system'); }
  }
  if (!['saved_search', 'account'].includes(l0.kind)) require('./crm-tasks').onCreated(leadId); // follow-up plan for "New"
  if (l0.listing_id) require('./crm-tags').syncListing(leadId); // tags from the listing: area, type, price band…
  const l = getLead(leadId);
  const jobs = hooksFor('lead.created').map(h => sendHook(h, l, 'lead.created'));
  if (actor !== 'Kommo') jobs.push(sendKommo(l));
  await Promise.allSettled(jobs);
}

// Update from the CMS, API or Kommo. patch: { status, quality, lost_reason, deal_value, assigned_to, note }.
// Returns the updated lead. Fires webhooks (lead.status_changed / lead.updated) and offline conversions.
function update(leadId, patch, actor = 'system', opts = {}) {
  const before = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!before) return null;
  const v = {};
  if (patch.status !== undefined && STATUS_KEYS.includes(patch.status)) v.status = patch.status;
  if (patch.lost_reason !== undefined) v.lost_reason = LOST_REASONS.some(r => r.key === patch.lost_reason) ? patch.lost_reason : null;
  if (patch.deal_value !== undefined) { const n = Math.round(Number(String(patch.deal_value).replace(/[^\d.]/g, ''))); v.deal_value = n > 0 ? n : null; }
  if (patch.assigned_to !== undefined) v.assigned_to = patch.assigned_to ? Number(patch.assigned_to) || null : null;
  if (patch.note !== undefined) v.note = patch.note ? String(patch.note).slice(0, 5000) : null;
  if (patch.quality !== undefined) {
    if (patch.quality === 'auto' || patch.quality === '') { v.quality_manual = 0; }
    else if (QUALITY.some(q => q.key === patch.quality)) { v.quality = patch.quality; v.quality_manual = 1; }
    if (patch.quality === 'spam' && v.status === undefined && ['new', 'in_progress'].includes(before.status)) v.status = 'spam';
  }
  const status = v.status ?? before.status, reason = v.lost_reason !== undefined ? v.lost_reason : before.lost_reason;
  if (status !== 'lost' && v.status) v.lost_reason = null;
  const manual = v.quality_manual !== undefined ? v.quality_manual : before.quality_manual;
  if (!manual) v.quality = autoQuality(status, status === 'lost' ? reason : null);
  if (v.status && v.status !== before.status) { v.status_at = now(); if (before.status === 'new' && !before.first_reply_at) v.first_reply_at = now(); }
  const keys = Object.keys(v).filter(k => v[k] !== before[k] && !(v[k] == null && before[k] == null));
  if (!keys.length) return getLead(leadId);
  db.prepare(`UPDATE leads SET ${keys.map(k => `${k}=@${k}`).join(',')}, updated_at=@updated_at WHERE id=@id`).run({ ...Object.fromEntries(keys.map(k => [k, v[k]])), updated_at: now(), id: leadId });

  // timeline
  if (keys.includes('status')) logEvent(leadId, 'status', `${statusLabel(before.status)} → ${statusLabel(v.status)}${v.status === 'lost' && (v.lost_reason || reason) ? ' · ' + reasonLabel(v.lost_reason || reason) : ''}`, actor);
  else if (keys.includes('lost_reason') && v.lost_reason) logEvent(leadId, 'status', `Lost reason: ${reasonLabel(v.lost_reason)}`, actor);
  if (keys.includes('quality')) logEvent(leadId, 'quality', `Quality: ${qualityLabel(v.quality)}${v.quality_manual ? ' (set by hand)' : ''}`, actor);
  if (keys.includes('deal_value')) logEvent(leadId, 'value', v.deal_value ? `Deal value: ${v.deal_value.toLocaleString('en')} THB` : 'Deal value cleared', actor);
  if (keys.includes('assigned_to')) { const u = v.assigned_to ? db.prepare('SELECT name FROM users WHERE id=?').get(v.assigned_to) : null; logEvent(leadId, 'assign', u ? `Assigned to ${u.name}` : 'Unassigned', actor); }
  if (keys.includes('note') && v.note) logEvent(leadId, 'note', v.note, actor);

  const statusChanged = keys.includes('status'), qualityChanged = keys.includes('quality');
  if (statusChanged || qualityChanged) {
    try { require('./analytics').onLeadStage(leadId, before, getLead(leadId)); } catch (e) { console.error('crm: conversions', e.message); }
  }
  if (statusChanged || keys.includes('assigned_to')) require('./crm-tasks').onLeadChange(before, getLead(leadId), keys);
  const event = statusChanged ? 'lead.status_changed' : 'lead.updated';
  if (!opts.silent) {
    const l = getLead(leadId);
    for (const h of hooksFor(event)) sendHook(h, l, event).catch(() => {});
    try { require('./tg-notify').onLeadChange(before, l, keys, actor); } catch (e) { console.error('crm: telegram', e.message); }
  }
  return getLead(leadId);
}

// Create a lead from the API / manual entry. Returns the new id.
function create(b, actor = 'API', extSource = 'api') {
  const s = v => (v == null || v === '' ? null : String(v).slice(0, 500));
  const lead = {
    kind: ['enquiry', 'viewing', 'valuation', 'list_property', 'callback', 'request', 'chatbot'].includes(b.kind || b.form) ? (b.kind || b.form) : 'enquiry',
    name: s(b.name), phone: s(b.phone), email: s(b.email), messenger: s(b.messenger), message: b.message ? String(b.message).slice(0, 3000) : null,
    listing_id: null, page_url: s(b.page_url), lang: s(b.lang),
    utm_source: s(b.utm_source), utm_medium: s(b.utm_medium), utm_campaign: s(b.utm_campaign), utm_term: s(b.utm_term), utm_content: s(b.utm_content),
    gclid: s(b.gclid), fbclid: s(b.fbclid), yclid: s(b.yclid), ttclid: s(b.ttclid), msclkid: s(b.msclkid), referrer: s(b.referrer), landing_url: s(b.landing_url),
    external_id: s(b.external_id), external_source: s(b.source) || extSource, agent_ref: s(b.agent_ref || b.agent),
  };
  if (b.listing_ref) lead.listing_id = db.prepare('SELECT id FROM listings WHERE ref=?').get(String(b.listing_ref))?.id || null;
  const info = db.prepare(`INSERT INTO leads (kind,name,phone,email,messenger,message,listing_id,page_url,lang,utm_source,utm_medium,utm_campaign,utm_term,utm_content,gclid,fbclid,yclid,ttclid,msclkid,referrer,landing_url,external_id,external_source,agent_ref)
    VALUES (@kind,@name,@phone,@email,@messenger,@message,@listing_id,@page_url,@lang,@utm_source,@utm_medium,@utm_campaign,@utm_term,@utm_content,@gclid,@fbclid,@yclid,@ttclid,@msclkid,@referrer,@landing_url,@external_id,@external_source,@agent_ref)`).run(lead);
  return Number(info.lastInsertRowid);
}

// Find a lead by our id, external id, Kommo id or phone (for incoming updates from other CRMs).
function findLead(q) {
  if (q.id || q.lead_id) return db.prepare('SELECT id FROM leads WHERE id=?').get(Number(q.id || q.lead_id))?.id || null;
  if (q.external_id) return db.prepare('SELECT id FROM leads WHERE external_id=? ORDER BY id DESC').get(String(q.external_id))?.id || null;
  if (q.kommo_id) return db.prepare('SELECT id FROM leads WHERE kommo_id=?').get(Number(q.kommo_id))?.id || null;
  if (q.phone) {
    const d = String(q.phone).replace(/\D/g, '').slice(-9);
    if (d.length >= 7) return db.prepare(`SELECT id FROM leads WHERE replace(replace(replace(replace(phone,' ',''),'-',''),'+',''),'(','') LIKE ? ORDER BY id DESC`).get('%' + d)?.id || null;
  }
  return null;
}

// Status names other CRMs send → our statuses.
const STATUS_ALIASES = {
  new: 'new', open: 'new', contacted: 'in_progress', in_progress: 'in_progress', working: 'in_progress', processing: 'in_progress',
  qualified: 'qualified', mql: 'qualified', sql: 'qualified', viewing: 'viewing', showing: 'viewing', meeting: 'viewing',
  won: 'won', converted: 'won', closed_won: 'won', success: 'won', deal: 'won', lost: 'lost', closed_lost: 'lost', unqualified: 'lost', junk: 'spam', spam: 'spam',
};
const normStatus = s => STATUS_ALIASES[String(s || '').toLowerCase().trim().replace(/[\s-]+/g, '_')] || null;

// ---------- tokens ----------
function token(key) {
  let t = getSettings()[key];
  if (!t) { t = crypto.randomBytes(24).toString('base64url'); setSetting(key, t); }
  return t;
}
function rotateToken(key) { const t = crypto.randomBytes(24).toString('base64url'); setSetting(key, t); return t; }
const safeEq = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---------- Google Ads offline click conversions (scheduled upload from an HTTPS URL) ----------
function googleAdsCsv() {
  const s = getSettings();
  const names = { qualified: s.crm_gads_qualified || 'Qualified lead', won: s.crm_gads_won || 'Closed deal' };
  const rows = db.prepare(`SELECT id, gclid, status, status_at, created_at, deal_value, quality FROM leads WHERE gclid IS NOT NULL AND gclid != '' AND created_at >= datetime('now','-89 days')
    AND (status IN ('qualified','viewing','won') OR quality='good')`).all();
  const fmt = t => (t || '').replace('T', ' ').slice(0, 19) + '+0000';
  const lines = ['Parameters:TimeZone=+0000', 'Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency'];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  for (const r of rows) {
    lines.push([q(r.gclid), q(names.qualified), q(fmt(r.status === 'won' ? r.created_at : (r.status_at || r.created_at))), '', 'THB'].join(','));
    if (r.status === 'won') lines.push([q(r.gclid), q(names.won), q(fmt(r.status_at || r.created_at)), r.deal_value || '', 'THB'].join(','));
  }
  return lines.join('\n') + '\n';
}

// ---------- report ----------
const GROUPS = {
  channel: { label: 'Channel', sql: 'channel' },
  source: { label: 'Source / medium', sql: "COALESCE(NULLIF(utm_source,''), '(none)') || ' / ' || COALESCE(NULLIF(utm_medium,''), '(none)')" },
  campaign: { label: 'Campaign', sql: "COALESCE(NULLIF(utm_campaign,''), '(no campaign)')" },
  term: { label: 'Keyword / ad set', sql: "COALESCE(NULLIF(utm_term,''), '(none)')" },
  content: { label: 'Ad (utm_content)', sql: "COALESCE(NULLIF(utm_content,''), '(none)')" },
  landing: { label: 'Landing page', sql: "COALESCE(NULLIF(landing_url,''), NULLIF(page_url,''), '(unknown)')" },
  form: { label: 'Form', sql: 'kind' },
  agent: { label: 'Agent', sql: "COALESCE((SELECT name FROM users WHERE id=assigned_to), '(unassigned)')" },
};
function report({ days = 30, group = 'channel', channel = '' } = {}) {
  const g = GROUPS[group] || GROUPS.channel;
  const where = [], p = {};
  if (Number(days) > 0) { where.push(`created_at >= datetime('now', @since)`); p.since = `-${Number(days)} days`; }
  if (channel) { where.push('channel=@channel'); p.channel = channel; }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const agg = `COUNT(*) n,
    SUM(status='new') fresh, SUM(quality='good') good, SUM(quality='bad') bad, SUM(quality='spam' OR status='spam') spam,
    SUM(status IN ('qualified','viewing','won')) qualified, SUM(status IN ('viewing','won')) viewing, SUM(status='won') won, SUM(status='lost') lost,
    SUM(CASE WHEN status='won' THEN deal_value END) value,
    AVG(CASE WHEN first_reply_at IS NOT NULL THEN (julianday(first_reply_at)-julianday(created_at))*24*60 END) reply_min`;
  const rows = db.prepare(`SELECT ${g.sql} AS k, ${agg} FROM leads ${w} GROUP BY k ORDER BY n DESC LIMIT 200`).all(p);
  const total = db.prepare(`SELECT ${agg} FROM leads ${w}`).get(p);
  const reasons = db.prepare(`SELECT lost_reason k, COUNT(*) n FROM leads ${w ? w + ' AND' : 'WHERE'} status='lost' GROUP BY k ORDER BY n DESC`).all(p);
  return { rows, total, reasons, group: g };
}

module.exports = {
  STATUSES, STATUS_KEYS, QUALITY, LOST_REASONS, CHANNELS, GROUPS,
  statusLabel, qualityLabel, reasonLabel, autoQuality, classify, normStatus,
  logEvent, getLead, onCreated, update, create, findLead, payload,
  hooksFor, sendHook, sendKommo, kommoConf, kommo, kommoPipelines, kommoUsers, mapKommoStatus, KommoError,
  token, rotateToken, safeEq, setAgentCode, ensureAgentCodes, pickAgent, googleAdsCsv, report, baseUrl,
};
