// Admin → Integrations: one catalogue of every outside service the CMS talks to, plus the
// integrations that live only here:
//   - Canva: send a listing's photos to Canva and open a new post / story / flyer (Connect API, OAuth per user),
//     or the no-setup "design kit" (photos + ready caption + Canva links).
//   - Viewings calendar: leads.viewing_at → .ics feed per agent (/cal/<token>.ics) for Google / Apple / Outlook.
//   - Team chat alerts: Slack / Google Chat / Discord incoming webhooks on every new lead.
//   - Google Sheets: live CSV of leads (/feeds/leads.csv?token=…) for =IMPORTDATA().
// The catalogue only reads settings to show a status; each existing integration keeps its own page.
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');

const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const on = v => v != null && String(v).trim() !== '';
const json = (s, d = {}) => { try { return JSON.parse(s || '') || d; } catch { return d; } };
function baseUrl() { return (process.env.BASE_URL || getSettings().site_url || '').replace(/\/+$/, ''); }

db.exec(`
CREATE TABLE IF NOT EXISTS user_tokens (
  user_id INTEGER NOT NULL, provider TEXT NOT NULL, data TEXT, updated_at TEXT,
  PRIMARY KEY (user_id, provider)
);`);
for (const [t, c, type] of [['leads', 'viewing_at', 'TEXT'], ['leads', 'viewing_note', 'TEXT'], ['users', 'cal_token', 'TEXT']]) {
  const cols = db.prepare(`PRAGMA table_info(${t})`).all().map(x => x.name);
  if (!cols.includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
}

// ---------- time zone helpers (viewing time is typed in the site time zone, stored in UTC) ----------
function tzParts(d, tz) {
  let p;
  try { p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d); }
  catch { return tzParts(d, 'Asia/Bangkok'); }
  const o = {}; for (const x of p) o[x.type] = +x.value; return o;
}
const tz = () => getSettings().timezone || 'Asia/Bangkok';
// "2026-12-24T15:30" in the site time zone → "2026-12-24 08:30:00" UTC
function localToUtc(local, zone = tz()) {
  const m = String(local || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const p = tzParts(new Date(guess), zone);
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess;
  return new Date(guess - offset).toISOString().replace('T', ' ').slice(0, 19);
}
// UTC "YYYY-MM-DD HH:MM:SS" → value for <input type="datetime-local"> in the site time zone
function utcToLocal(utc, zone = tz()) {
  if (!utc) return '';
  const d = new Date(String(utc).replace(' ', 'T') + 'Z');
  if (isNaN(d)) return '';
  const p = tzParts(d, zone), z = n => String(n).padStart(2, '0');
  return `${p.year}-${z(p.month)}-${z(p.day)}T${z(p.hour)}:${z(p.minute)}`;
}
const icsDate = utc => String(utc).replace(/[-: ]/g, '').slice(0, 8) + 'T' + String(utc).replace(/[-: ]/g, '').slice(8, 14) + 'Z';
const plusMin = (utc, min) => new Date(new Date(String(utc).replace(' ', 'T') + 'Z').getTime() + min * 60000).toISOString().replace('T', ' ').slice(0, 19);

// ---------- Viewings calendar ----------
const VIEW_SQL = `SELECT ld.*, l.ref, l.slug, l.title_en, a.name_en AS area, u.name AS agent
  FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN users u ON u.id=ld.assigned_to`;
function viewingText(l, base = baseUrl()) {
  const title = `Viewing: ${[l.ref, l.name].filter(Boolean).join(' · ') || 'client'}`;
  const details = [
    l.name && `Client: ${l.name}`, l.phone && `Phone: ${l.phone}`, l.email && `Email: ${l.email}`, l.messenger && `Prefers: ${l.messenger}`,
    l.ref && `Listing: ${l.ref} ${l.title_en || ''}`, l.slug && base && `${base}/property/${l.slug}`,
    l.agent && `Agent: ${l.agent}`, l.viewing_note && `Note: ${l.viewing_note}`, base && `Lead: ${base}/admin/leads/${l.id}`,
  ].filter(Boolean).join('\n');
  const location = l.viewing_note && /^(at|@)\s/i.test(l.viewing_note) ? l.viewing_note.replace(/^(at|@)\s/i, '') : [l.title_en, l.area, 'Pattaya'].filter(Boolean).join(', ');
  return { title, details, location };
}
function googleCalendarLink(l) {
  if (!l.viewing_at) return '';
  const t = viewingText(l), dur = Number(getSettings().viewing_minutes) || 60;
  const q = new URLSearchParams({ action: 'TEMPLATE', text: t.title, dates: `${icsDate(l.viewing_at)}/${icsDate(plusMin(l.viewing_at, dur))}`, details: t.details, location: t.location });
  return 'https://calendar.google.com/calendar/render?' + q.toString();
}
function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsFold(line) { const out = []; let s = line; while (Buffer.byteLength(s) > 74) { let n = 74; while (Buffer.byteLength(s.slice(0, n)) > 74) n--; out.push(s.slice(0, n)); s = ' ' + s.slice(n); } out.push(s); return out.join('\r\n'); }
function ics(leads, calName) {
  const base = baseUrl(), host = (base.replace(/^https?:\/\//, '') || 'goodwin.local'), dur = Number(getSettings().viewing_minutes) || 60;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Goodwin CMS//Viewings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(calName)}`, 'X-PUBLISHED-TTL:PT15M', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M'];
  for (const l of leads) {
    const t = viewingText(l, base);
    L.push('BEGIN:VEVENT', `UID:viewing-${l.id}@${host}`, `DTSTAMP:${icsDate(l.updated_at || now())}`,
      `DTSTART:${icsDate(l.viewing_at)}`, `DTEND:${icsDate(plusMin(l.viewing_at, dur))}`,
      `SUMMARY:${icsEscape(t.title)}`, `DESCRIPTION:${icsEscape(t.details)}`, `LOCATION:${icsEscape(t.location)}`,
      base ? `URL:${base}/admin/leads/${l.id}` : null,
      `STATUS:${['lost', 'spam'].includes(l.status) ? 'CANCELLED' : 'CONFIRMED'}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Viewing', 'TRIGGER:-PT60M', 'END:VALARM', 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.filter(Boolean).map(icsFold).join('\r\n') + '\r\n';
}
function calendarFor(token) {
  if (!token || token.length < 16) return null;
  const s = getSettings(), since = `datetime('now','-60 days')`;
  if (s.cal_team_token && safeEq(token, s.cal_team_token)) {
    return { name: `${s.company_name || 'Team'} · viewings`, leads: db.prepare(`${VIEW_SQL} WHERE ld.viewing_at IS NOT NULL AND ld.viewing_at >= ${since} ORDER BY ld.viewing_at`).all() };
  }
  const u = db.prepare('SELECT id, name FROM users WHERE cal_token=? AND active=1').get(token);
  if (!u) return null;
  return { name: `Viewings · ${u.name}`, leads: db.prepare(`${VIEW_SQL} WHERE ld.viewing_at IS NOT NULL AND ld.viewing_at >= ${since} AND ld.assigned_to=? ORDER BY ld.viewing_at`).all(u.id) };
}
function userCalToken(userId, rotate = false) {
  const u = db.prepare('SELECT cal_token FROM users WHERE id=?').get(userId);
  if (u?.cal_token && !rotate) return u.cal_token;
  const t = crypto.randomBytes(18).toString('base64url');
  db.prepare('UPDATE users SET cal_token=? WHERE id=?').run(t, userId);
  return t;
}
function teamCalToken(rotate = false) {
  const s = getSettings();
  if (s.cal_team_token && !rotate) return s.cal_team_token;
  const t = crypto.randomBytes(18).toString('base64url'); setSetting('cal_team_token', t); return t;
}
function setViewing(leadId, local, note, actor) {
  const crm = require('./crm');
  const before = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!before) return null;
  const at = local ? localToUtc(local) : null;
  db.prepare('UPDATE leads SET viewing_at=?, viewing_note=?, updated_at=? WHERE id=?').run(at, note ? String(note).slice(0, 300) : null, now(), leadId);
  if (at !== before.viewing_at) {
    const { fmtDate } = require('./datefmt');
    crm.logEvent(leadId, 'status', at ? `Viewing booked: ${fmtDate(at, 'datetime', getSettings())}` : 'Viewing cancelled', actor);
    if (at && ['new', 'in_progress', 'qualified'].includes(before.status)) crm.update(leadId, { status: 'viewing' }, actor);
  }
  return db.prepare(`${VIEW_SQL} WHERE ld.id=?`).get(leadId);
}
// For the lead card: value for the date input + "Add to Google Calendar" link.
function viewingInfo(leadId) {
  const l = db.prepare(`${VIEW_SQL} WHERE ld.id=?`).get(leadId);
  if (!l) return null;
  return { at: l.viewing_at, note: l.viewing_note || '', local: utcToLocal(l.viewing_at), gcal: googleCalendarLink(l), past: !!l.viewing_at && new Date(l.viewing_at.replace(' ', 'T') + 'Z') < new Date() };
}
function upcomingViewings(userId, limit = 8) {
  const where = userId ? 'AND ld.assigned_to=@u' : '';
  return db.prepare(`${VIEW_SQL} WHERE ld.viewing_at >= datetime('now','-2 hours') ${where} ORDER BY ld.viewing_at LIMIT @limit`).all({ u: userId, limit });
}

// ---------- Team chat alerts (Slack / Google Chat / Discord) ----------
const CHATS = {
  slack: { name: 'Slack', key: 'notify_slack_url', re: /^https:\/\/hooks\.slack\.com\//, body: t => ({ text: t }) },
  gchat: { name: 'Google Chat', key: 'notify_gchat_url', re: /^https:\/\/chat\.googleapis\.com\//, body: t => ({ text: t }) },
  discord: { name: 'Discord', key: 'notify_discord_url', re: /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//, body: t => ({ content: t.slice(0, 1990) }) },
  // Microsoft Teams "Workflows" webhook (the old Office 365 connectors are retired): expects an Adaptive Card.
  teams: { name: 'Microsoft Teams', key: 'notify_teams_url', re: /^https:\/\/[\w.-]+\.(logic\.azure\.com|powerplatform\.com|webhook\.office\.com|powerautomate\.com)(:\d+)?\//, region: 'UK · EU · US',
    body: t => ({ type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
      body: t.split('\n').map((x, i) => ({ type: 'TextBlock', text: x, wrap: true, weight: i ? 'Default' : 'Bolder', size: i ? 'Default' : 'Medium' })) } }] }) },
  wecom: { name: 'WeCom (企业微信)', key: 'notify_wecom_url', re: /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=/, region: 'China', body: t => ({ msgtype: 'text', text: { content: t } }) },
  feishu: { name: 'Feishu / Lark (飞书)', key: 'notify_feishu_url', re: /^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\//, region: 'China · Asia', body: t => ({ msg_type: 'text', content: { text: t } }) },
  dingtalk: { name: 'DingTalk (钉钉)', key: 'notify_dingtalk_url', re: /^https:\/\/oapi\.dingtalk\.com\/robot\/send\?access_token=/, region: 'China', body: t => ({ msgtype: 'text', text: { content: t } }) },
};
function leadMessage(lead) {
  const l = db.prepare(`SELECT ld.*, li.ref, li.title_en FROM leads ld LEFT JOIN listings li ON li.id=ld.listing_id WHERE ld.id=?`).get(lead.id) || lead;
  const base = baseUrl();
  return [`🏠 New lead (${l.kind || 'enquiry'})${l.source_label ? ' · ' + l.source_label : ''}`, l.name && `👤 ${l.name}`, l.phone && `📞 ${l.phone}`, l.email && `✉️ ${l.email}`,
    l.ref && `🔑 ${l.ref} — ${l.title_en || ''}`, l.message && `💬 ${String(l.message).slice(0, 500)}`, l.utm_campaign && `📊 ${l.utm_campaign}`, base && `👉 ${base}/admin/leads/${l.id}`].filter(Boolean).join('\n');
}
async function postChat(kind, text, url = getSettings()[CHATS[kind].key]) {
  if (!on(url)) return null;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(CHATS[kind].body(text)), signal: AbortSignal.timeout(8000) });
  return r.status;
}
async function notifyChats(lead) {
  const res = [];
  for (const k of Object.keys(CHATS)) {
    try { const st = await postChat(k, leadMessage(lead)); if (st) res.push(`${k}:${st}`); } catch { res.push(`${k}:error`); }
  }
  return res;
}

// ---------- Google Sheets (CSV feed) ----------
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function sheetsToken(rotate = false) {
  const s = getSettings();
  if (s.sheets_token && !rotate) return s.sheets_token;
  const t = crypto.randomBytes(18).toString('base64url'); setSetting('sheets_token', t); return t;
}
function leadsCsv() {
  const s = getSettings(), hide = s.sheets_hide_contacts === '1', days = Number(s.sheets_days) || 365;
  const { fmtDate } = require('./datefmt');
  const rows = db.prepare(`${VIEW_SQL} WHERE ld.created_at >= datetime('now', ?) ORDER BY ld.id DESC LIMIT 5000`).all(`-${days} days`);
  const crm = require('./crm');
  const head = ['ID', 'Date', 'Name', 'Phone', 'Email', 'Form', 'Listing', 'Stage', 'Quality', 'Lost reason', 'Channel', 'Source', 'Campaign', 'Keyword', 'Agent', 'Deal value THB', 'Viewing'];
  // CSV/formula injection guard: a cell starting with = @ (or + - not followed by a phone number) gets a leading apostrophe
  const risky = x => /^[=@\t\r]/.test(x) || /^[+\-](?![\d\s().-]+$)/.test(x);
  const cell = v => { let x = v == null ? '' : String(v); if (risky(x)) x = "'" + x; return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
  const out = [head.join(',')];
  for (const l of rows) out.push([l.id, fmtDate(l.created_at, 'datetime', s), l.name, hide ? '' : l.phone, hide ? '' : l.email, l.kind, l.ref, crm.statusLabel(l.status), l.quality ? crm.qualityLabel(l.quality) : '',
    l.lost_reason ? crm.reasonLabel(l.lost_reason) : '', crm.CHANNELS[l.channel] || l.channel, l.source_label, l.utm_campaign, l.utm_term, l.agent, l.deal_value, l.viewing_at ? fmtDate(l.viewing_at, 'datetime', s) : ''].map(cell).join(','));
  return out.join('\r\n') + '\r\n';
}

// ---------- Canva ----------
const CANVA = { auth: 'https://www.canva.com/api/oauth/authorize', token: 'https://api.canva.com/rest/v1/oauth/token', api: 'https://api.canva.com/rest/v1',
  scopes: 'asset:read asset:write design:content:read design:content:write design:meta:read profile:read' };
// Formats offered on a listing. px = custom design size in Canva; create = canva.com template gallery for the no-setup kit.
const CANVA_FORMATS = [
  { key: 'post', name: 'Instagram / Facebook post', w: 1080, h: 1350, create: 'https://www.canva.com/create/instagram-posts/' },
  { key: 'story', name: 'Story / Reels cover', w: 1080, h: 1920, create: 'https://www.canva.com/create/instagram-stories/' },
  { key: 'square', name: 'Square post', w: 1080, h: 1080, create: 'https://www.canva.com/create/facebook-posts/' },
  { key: 'flyer', name: 'A4 flyer / brochure', w: 2480, h: 3508, create: 'https://www.canva.com/create/flyers/' },
  { key: 'banner', name: 'Ad banner 1200×628', w: 1200, h: 628, create: 'https://www.canva.com/create/facebook-ads/' },
];
function canvaApp() {
  const s = getSettings();
  return { id: (process.env.CANVA_CLIENT_ID || s.canva_client_id || '').trim(), secret: (process.env.CANVA_CLIENT_SECRET || s.canva_client_secret || '').trim() };
}
const canvaRedirect = origin => `${origin}/admin/integrations/canva/callback`;
function canvaAuthUrl(req, origin) {
  const app = canvaApp();
  const verifier = crypto.randomBytes(48).toString('base64url');
  const state = crypto.randomBytes(16).toString('base64url');
  req.session.canva = { verifier, state, back: req.query.back && String(req.query.back).startsWith('/admin') ? String(req.query.back) : '/admin/integrations/canva' };
  const q = new URLSearchParams({ client_id: app.id, response_type: 'code', scope: CANVA.scopes, redirect_uri: canvaRedirect(origin), state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  return `${CANVA.auth}?${q}`;
}
function userToken(userId, provider) { const r = db.prepare('SELECT data FROM user_tokens WHERE user_id=? AND provider=?').get(userId, provider); return r ? json(r.data, null) : null; }
function saveUserToken(userId, provider, data) {
  if (!data) return db.prepare('DELETE FROM user_tokens WHERE user_id=? AND provider=?').run(userId, provider);
  db.prepare('INSERT INTO user_tokens (user_id, provider, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id, provider) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').run(userId, provider, JSON.stringify(data), now());
}
async function canvaTokenRequest(params) {
  const app = canvaApp();
  const r = await fetch(CANVA.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(`${app.id}:${app.secret}`).toString('base64') },
    body: new URLSearchParams(params), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.message || j.error || `Canva answered ${r.status}`);
  return { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000, scope: j.scope };
}
async function canvaCallback(req, origin) {
  const saved = req.session.canva || {};
  delete req.session.canva;
  if (req.query.error) throw new Error(String(req.query.error_description || req.query.error));
  if (!saved.state || req.query.state !== saved.state) throw new Error('The sign-in link expired. Press “Connect Canva” again.');
  const t = await canvaTokenRequest({ grant_type: 'authorization_code', code: String(req.query.code || ''), code_verifier: saved.verifier, redirect_uri: canvaRedirect(origin) });
  saveUserToken(req.session.user.id, 'canva', t);
  try { const me = await canvaApi(req.session.user.id, '/users/me/profile'); t.name = me.profile?.display_name || ''; saveUserToken(req.session.user.id, 'canva', t); } catch {}
  return saved.back;
}
async function canvaAccess(userId) {
  const t = userToken(userId, 'canva');
  if (!t) throw Object.assign(new Error('Connect your Canva account first.'), { code: 'not_connected' });
  if (t.exp > Date.now()) return t.access;
  try {
    const n = await canvaTokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh });
    saveUserToken(userId, 'canva', { ...t, ...n });
    return n.access;
  } catch (e) { saveUserToken(userId, 'canva', null); throw Object.assign(new Error('Canva sign-in expired. Connect Canva again.'), { code: 'not_connected' }); }
}
async function canvaApi(userId, path, opt = {}) {
  const r = await fetch(CANVA.api + path, { ...opt, headers: { Authorization: 'Bearer ' + await canvaAccess(userId), 'Content-Type': 'application/json', ...(opt.headers || {}) }, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `Canva answered ${r.status}`), { status: r.status });
  return j;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function canvaUpload(userId, name, url) {
  let { job } = await canvaApi(userId, '/url-asset-uploads', { method: 'POST', body: JSON.stringify({ name: name.slice(0, 250), url }) });
  for (let i = 0; i < 20 && job.status === 'in_progress'; i++) { await sleep(i < 5 ? 800 : 1500); job = (await canvaApi(userId, '/url-asset-uploads/' + job.id)).job; }
  if (job.status !== 'success') throw new Error(job.error?.message || 'Canva could not import the photo');
  return job.asset.id;
}
// Upload the first photos of a listing and create an empty design of the chosen size with the cover inside.
async function canvaListingDesign(userId, listing, photoUrls, fmtKey, count = 6) {
  const f = CANVA_FORMATS.find(x => x.key === fmtKey) || CANVA_FORMATS[0];
  const urls = photoUrls.slice(0, Math.max(1, Math.min(count, 10)));
  const ids = [];
  const results = await Promise.allSettled(urls.map((u, i) => canvaUpload(userId, `${listing.ref} photo ${i + 1}`, u)));
  for (const r of results) if (r.status === 'fulfilled') ids.push(r.value);
  if (!ids.length) throw new Error((results[0]?.reason?.message || 'Photos were not imported') + '. Canva needs the photos to open from the internet: check that the website address in Settings is public.');
  const { design } = await canvaApi(userId, '/designs', { method: 'POST', body: JSON.stringify({
    design_type: { type: 'custom', width: f.w, height: f.h }, asset_id: ids[0], title: `${listing.ref} · ${f.name}`.slice(0, 250) }) });
  return { edit: design.urls?.edit_url, uploaded: ids.length, wanted: urls.length };
}

// Caption for social posts (EN / RU), used by the Canva kit.
function listingCaption(l, lang = 'en', base = baseUrl()) {
  const ru = lang === 'ru';
  const fmt = n => Number(n).toLocaleString('en').replace(/,/g, ' ');
  const price = l.deal === 'rent' ? (l.price_rent ? `฿${fmt(l.price_rent)} ${ru ? '/ мес' : '/ month'}` : '') : (l.price_sale ? `฿${fmt(l.price_sale)}` : '');
  const facts = [l.bedrooms != null && (l.bedrooms === 0 ? (ru ? 'Студия' : 'Studio') : `${l.bedrooms} ${ru ? 'спальни' : 'bed'}`), l.bathrooms && `${l.bathrooms} ${ru ? 'с/у' : 'bath'}`, l.area_sqm && `${l.area_sqm} m²`, l.floor && `${ru ? 'этаж' : 'floor'} ${l.floor}`].filter(Boolean).join(' · ');
  const title = (ru ? l.title_ru : '') || l.title_en || '';
  const url = base ? `${base}${ru ? '/ru' : ''}/property/${l.slug}` : '';
  return [`🏝 ${title}`, [l.area && `📍 ${ru ? (l.area_ru || l.area) : l.area}, Pattaya`, price && `💰 ${price}`].filter(Boolean).join('   '), facts && `🛏 ${facts}`, `Ref ${l.ref}`, url && `👉 ${url}`,
    ru ? '#паттайя #недвижимостьпаттайя #таиланд' : '#pattaya #pattayarealestate #thailandproperty'].filter(Boolean).join('\n');
}

// ---------- Buyers from abroad (Admin → Integrations → International) ----------
const VIDEO_CHANNELS = ['Zoom', 'Google Meet', 'WhatsApp video', 'FaceTime', 'WeChat video', 'LINE video', 'Microsoft Teams'];
function intlConfig(s = getSettings()) {
  const ch = String(s.intl_video_channels ?? 'Zoom,Google Meet,WhatsApp video,FaceTime,WeChat video').split(',').map(x => x.trim()).filter(x => VIDEO_CHANNELS.includes(x));
  return {
    consent: ['off', 'eu', 'all'].includes(s.intl_consent) ? s.intl_consent : 'eu',
    consent_text_en: s.intl_consent_text_en || '', consent_text_ru: s.intl_consent_text_ru || '',
    video: s.intl_video !== '0', video_channels: ch.length ? ch : ['Zoom', 'WhatsApp video'], calendly: (s.intl_calendly || '').trim(),
    wechat_share: s.intl_wechat_share !== '0', wechat_id: (s.intl_wechat_id || '').trim(),
    baidu_tongji: (s.intl_baidu_tongji || '').trim(), baidu_verification: (s.intl_baidu_verification || '').trim(),
  };
}

// ---------- Catalogue ----------
// status(): 'on' (working), 'off' (not set up), 'soon' (planned). Each card links to the page where it is set up.
function catalogue(me) {
  const s = getSettings();
  let a = {}; try { a = require('./analytics').config(); } catch {}
  const sec = (() => { try { return require('./analytics').secrets(); } catch { return {}; } })();
  let prov = []; try { prov = require('./oauth').providers(); } catch {}
  const hooks = (() => { try { return db.prepare('SELECT url, format, active FROM crm_hooks').all(); } catch { return []; } })();
  const activeHook = re => hooks.some(h => h.active && re.test(h.url));
  const aiOn = (() => { try { return require('./ai').enabled(s); } catch { return false; } })();
  const bots = (() => { try { return require('./bots').list().filter(b => b.enabled).length; } catch { return 0; } })();
  const tgChats = (() => { try { return require('./tg-notify').conf().chats.filter(c => c.active !== false).length; } catch { return on(s.telegram_chat_id) ? 1 : 0; } })();
  const mk = (() => { try { return require('./marketing').config(); } catch { return {}; } })();
  const intl = intlConfig(s);
  const canvaTok = me ? userToken(me.id, 'canva') : null;
  const viewings = db.prepare(`SELECT COUNT(*) n FROM leads WHERE viewing_at >= datetime('now','-1 day')`).get().n;
  const st = (ok, onText = 'Connected', offText = 'Not connected') => ({ state: ok ? 'on' : 'off', text: ok ? onText : offText });
  const C = [
    // id, category, name, logo text, colour, what it gives the agency, status, link
    { id: 'kommo', cat: 'crm', name: 'Kommo (amoCRM)', lg: 'K', c: '#4C8BF5', d: 'Every website lead appears in Kommo; stages come back and teach Google and Meta ads.', ...st(s.crm_kommo_on === '1' && on(s.crm_kommo_token)), href: '/admin/crm/integrations#kommo' },
    { id: 'bitrix', cat: 'crm', name: 'Bitrix24', lg: 'B24', c: '#2FC6F6', d: 'New leads go to Bitrix24 through its incoming webhook.', ...st(hooks.some(h => h.active && h.format === 'bitrix')), href: '/admin/crm/integrations#hooks' },
    { id: 'hubspot', cat: 'crm', name: 'HubSpot, Pipedrive, Salesforce…', lg: '↗', c: '#FF7A59', d: 'Any CRM: send leads through Make, Zapier or n8n with one webhook.', ...st(activeHook(/hook\.(eu\d?|us\d?)\.make\.com|hooks\.zapier\.com|n8n/i), 'Webhook active', 'Via Make / Zapier'), href: '/admin/crm/integrations#hooks' },
    { id: 'make', cat: 'crm', name: 'Make · Zapier · n8n', lg: '⚡', c: '#6D00CC', d: 'Automations without code: add leads to Google Sheets, send an email, create a task — 5000+ apps.', ...st(hooks.some(h => h.active), hooks.filter(h => h.active).length + ' webhook(s) active', 'Not set up'), href: '/admin/crm/integrations#hooks' },
    { id: 'api', cat: 'crm', name: 'Website API', lg: '{}', c: '#7a5af8', d: 'Your developer or another system can create and update leads with a token.', ...st(on(s.crm_api_token), 'Token created', 'Not used'), href: '/admin/crm/integrations#api' },
    { id: 'sheets', cat: 'crm', name: 'Google Sheets', lg: '▦', c: '#0F9D58', d: 'A live table of leads that updates itself. Handy for owner reports and agent bonuses.', ...st(on(s.sheets_token), 'Feed ready', 'Not set up'), href: '/admin/integrations/sheets', here: true },

    { id: 'telegram', cat: 'alerts', name: 'Telegram', lg: 'T', c: '#2AABEE', d: 'New leads, stage changes, slow replies and a morning digest in your Telegram chats, with buttons to take a lead.', ...st(on(s.telegram_bot_token) && tgChats > 0, tgChats + ' chat(s) connected'), href: '/admin/crm/telegram' },
    { id: 'slack', cat: 'alerts', name: 'Slack', lg: 'S', c: '#4A154B', d: 'New leads posted to a Slack channel of your team.', ...st(on(s.notify_slack_url)), href: '/admin/integrations/chat#slack', here: true },
    { id: 'gchat', cat: 'alerts', name: 'Google Chat', lg: 'GC', c: '#00AC47', d: 'New leads posted to a Google Chat space (Google Workspace).', ...st(on(s.notify_gchat_url)), href: '/admin/integrations/chat#gchat', here: true },
    { id: 'teams', cat: 'alerts', name: 'Microsoft Teams', lg: 'T', c: '#5B5FC7', d: 'New leads posted to a Teams channel. Popular with UK, EU and US offices.', ...st(on(s.notify_teams_url)), href: '/admin/integrations/chat#teams', here: true },
    { id: 'wecom', cat: 'alerts', name: 'WeCom · Feishu · DingTalk', lg: '企', c: '#07C160', d: 'For teams working with China: new leads in a WeCom (企业微信), Feishu/Lark or DingTalk group.', ...st(on(s.notify_wecom_url) || on(s.notify_feishu_url) || on(s.notify_dingtalk_url)), href: '/admin/integrations/chat#wecom', here: true },
    { id: 'discord', cat: 'alerts', name: 'Discord', lg: 'D', c: '#5865F2', d: 'New leads posted to a Discord channel.', ...st(on(s.notify_discord_url)), href: '/admin/integrations/chat#discord', here: true },

    { id: 'calendar', cat: 'work', name: 'Google Calendar · Apple · Outlook', lg: '31', c: '#1A73E8', d: 'Viewings booked in the CRM appear in each agent’s phone calendar with the client’s phone and a reminder.', ...st(on(s.cal_team_token) || !!db.prepare('SELECT 1 FROM users WHERE cal_token IS NOT NULL LIMIT 1').get(), viewings ? `Working · ${viewings} upcoming` : 'Working', 'Not set up'), href: '/admin/integrations/calendar', here: true },
    { id: 'canva', cat: 'work', name: 'Canva', lg: 'C', c: '#7D2AE8', d: 'Open any listing in Canva with its photos: Instagram post, story, flyer or ad banner in one click.', ...(canvaTok ? { state: 'on', text: 'Your Canva connected' } : on(canvaApp().id) ? { state: 'off', text: 'Connect your Canva' } : { state: 'ready', text: 'Works without setup' }), href: '/admin/integrations/canva', here: true },

    { id: 'autopost', cat: 'mkt', name: 'Facebook · Instagram · Telegram · LINE posts', lg: '↻', c: '#E1306C', d: 'New listings and price drops are posted to your pages and channels automatically.', ...st(mk.autopost_on && Object.values(mk.channels || {}).some(c => c.on), 'Autoposting on', 'Not set up'), href: '/admin/marketing' },
    { id: 'feeds', cat: 'mkt', name: 'Meta & Google ad catalogues', lg: 'XML', c: '#0866FF', d: 'Listing feeds for Facebook/Instagram catalogue ads and Google real-estate ads.', ...st(on(s.feeds_key), 'Feeds ready', 'Not set up'), href: '/admin/marketing/feeds' },
    { id: 'portals', cat: 'mkt', name: 'DDproperty · FazWaz · Hipflat', lg: 'P', c: '#E2643F', d: 'Publish listings to property portals with one XML feed per portal.', ...st(Object.values(mk.portals || {}).some(p => p.on), Object.entries(mk.portals || {}).filter(([, p]) => p.on).length + ' portal(s) on', 'Not set up'), href: '/admin/marketing/portals' },

    { id: 'consent', cat: 'intl', name: 'Cookie banner · GDPR · Consent Mode v2', lg: '🍪', c: '#3C4043', d: 'Required for visitors from the EU and UK. Google Ads and Meta keep measuring conversions in a legal way.', ...(intl.consent === 'off' ? { state: 'off', text: 'Off' } : { state: 'on', text: intl.consent === 'all' ? 'On for everyone' : 'On for Europe & UK' }), href: '/admin/integrations/international#consent', here: true },
    { id: 'video', cat: 'intl', name: 'Video viewings: Zoom · Meet · WhatsApp · WeChat', lg: '▶', c: '#2D8CFF', d: 'Buyers abroad book a live video tour in their own time zone. It lands in the CRM and the agent’s calendar.', ...st(intl.video, intl.calendly ? 'On · with Calendly' : 'On', 'Off'), href: '/admin/integrations/international#video', here: true },
    { id: 'wechat', cat: 'intl', name: 'WeChat · Baidu', lg: '微', c: '#07C160', d: 'For Chinese buyers: share a listing to WeChat by QR code, your WeChat ID on the site, Baidu analytics and verification.', ...st(intl.wechat_share || on(intl.wechat_id) || on(intl.baidu_tongji), [intl.wechat_share && 'WeChat QR', on(intl.wechat_id) && 'WeChat ID', on(intl.baidu_tongji) && 'Baidu'].filter(Boolean).join(' · ') || 'On', 'Off'), href: '/admin/integrations/international#china', here: true },

    { id: 'ga4', cat: 'ads', name: 'Google Analytics 4 · Tag Manager', lg: 'G', c: '#F9AB00', d: 'Visits, events and leads in GA4; CRM stages sent back to Google.', ...st(on(a.ga4_id) || on(a.gtm_id)), href: '/admin/analytics' },
    { id: 'gads', cat: 'ads', name: 'Google Ads', lg: 'Ads', c: '#34A853', d: 'Conversion tags and offline conversions from real deals for smarter bidding.', ...st(on(a.ads_id) || on(s.crm_gads_token)), href: '/admin/crm/integrations#gads' },
    { id: 'meta', cat: 'ads', name: 'Meta Pixel · Conversions API', lg: 'f', c: '#1877F2', d: 'Facebook and Instagram ads see website leads and CRM stages (Qualified, Won).', ...st(on(a.meta_pixel_id)), href: '/admin/analytics' },
    { id: 'ym', cat: 'ads', name: 'Yandex Metrica', lg: 'Я', c: '#FC3F1D', d: 'Visits, goals and Webvisor for Russian-speaking traffic.', ...st(on(a.ym_id)), href: '/admin/analytics' },

    { id: 'gsc', cat: 'seo', name: 'Google Search Console', lg: 'GSC', c: '#4285F4', d: 'Sitemap sent automatically; see which searches bring visitors.', ...st(on(s.gsc_refresh_token)), href: '/admin/seo/gsc' },
    { id: 'yandexwm', cat: 'seo', name: 'Yandex Webmaster · Bing', lg: 'W', c: '#FFCC00', d: 'Site verification for Yandex and Bing search.', ...st(on(s.yandex_verification) || on(s.bing_verification), 'Verified', 'Not set up'), href: '/admin/seo/settings' },

    { id: 'claude', cat: 'ai', name: 'Claude AI', lg: 'AI', c: '#D97757', d: 'Writes descriptions, SEO texts, translations and replies to clients.', ...st(aiOn), href: '/admin/ai' },
    { id: 'mcp', cat: 'ai', name: 'Claude MCP (manage the site from chat)', lg: 'MCP', c: '#111', d: 'Ask Claude in chat to find listings, fix SEO or check leads on your site.', ...st(on(s.mcp_token) || !!process.env.MCP_TOKEN, 'Token created', 'Not set up'), href: '/admin/ai/mcp' },
    { id: 'bots', cat: 'ai', name: 'Chat bots (WhatsApp, Telegram, LINE)', lg: '🤖', c: '#25D366', d: 'Leads from chat bots arrive in the CRM with their source.', ...st(bots > 0, bots + ' bot(s) on', 'Not set up'), href: '/admin/ai/bots' },

    { id: 'google-login', cat: 'login', name: 'Google · LINE · Microsoft sign-in', lg: '🔑', c: '#555', d: 'Your team signs in to the admin with their work Google, LINE or Microsoft account.', ...st(prov.some(p => p.enabled), prov.filter(p => p.enabled).map(p => p.label || p.name || p.id).join(', ') || 'Connected', 'Password only'), href: '/admin/users/sign-in' },

    { id: 'whatsapp-api', cat: 'soon', name: 'WhatsApp Business API', lg: 'WA', c: '#25D366', d: 'Write to clients from the lead card and keep the chat history in the CRM.', state: 'soon', text: 'Planned' },
    { id: 'line-oa', cat: 'soon', name: 'LINE Official Account', lg: 'L', c: '#06C755', d: 'Messages from your LINE OA become leads; reply from the CRM.', state: 'soon', text: 'Planned' },
    { id: 'docusign', cat: 'soon', name: 'DocuSign · e-signature', lg: '✍', c: '#FFCC22', d: 'Send reservation and rental agreements for e-signature from a lead.', state: 'soon', text: 'Planned' },
    { id: 'email', cat: 'soon', name: 'Brevo · Mailchimp', lg: '@', c: '#0B996E', d: 'Add buyers to email lists and send new listings that match their search.', state: 'soon', text: 'Planned' },
    { id: 'gbp', cat: 'soon', name: 'Google Business Profile reviews', lg: '★', c: '#FBBC04', d: 'Show your real Google rating and reviews on the website.', state: 'soon', text: 'Planned' },
    { id: 'backup', cat: 'soon', name: 'Google Drive · Dropbox backup', lg: '⇪', c: '#0061FF', d: 'A nightly copy of the database and photos in your own cloud.', state: 'soon', text: 'Planned' },
  ];
  return C;
}
const CATEGORIES = [
  { key: 'crm', name: 'CRM & leads', d: 'Where your leads go after the website.' },
  { key: 'alerts', name: 'Team alerts', d: 'Know about a new lead in seconds.' },
  { key: 'work', name: 'Agents’ daily work', d: 'Calendar for viewings and designs for social media.' },
  { key: 'intl', name: 'Buyers from abroad', d: 'US, UK, Europe and China: legal cookies, video viewings, WeChat.' },
  { key: 'mkt', name: 'Marketing', d: 'Social media posts, ad catalogues and property portals.' },
  { key: 'ads', name: 'Analytics & ads', d: 'Measure visits and feed real sales to the ad systems.' },
  { key: 'seo', name: 'Search engines', d: 'Google, Yandex and Bing.' },
  { key: 'ai', name: 'AI', d: 'Claude writes texts and helps in chats.' },
  { key: 'login', name: 'Sign-in', d: 'How your team logs in.' },
  { key: 'soon', name: 'Coming soon', d: 'Planned. Tell support which one you need first.' },
];

module.exports = {
  catalogue, CATEGORIES, intlConfig, VIDEO_CHANNELS, CHATS, postChat, notifyChats, leadMessage,
  localToUtc, utcToLocal, googleCalendarLink, ics, calendarFor, userCalToken, teamCalToken, setViewing, upcomingViewings, viewingInfo,
  sheetsToken, leadsCsv, safeEq,
  CANVA_FORMATS, canvaApp, canvaRedirect, canvaAuthUrl, canvaCallback, canvaListingDesign, userToken, saveUserToken, listingCaption, baseUrl,
};
