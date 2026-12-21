// Analytics & conversions: GA4, Google Ads, Google Tag Manager, Yandex Metrika, Meta (Facebook) Pixel.
//
// - Public IDs live in settings.analytics_config (JSON) and are rendered by views/partials/analytics.ejs.
// - Tokens and API secrets live in settings.analytics_secrets (JSON) and never reach the browser.
// - Accounts are connected with OAuth (Google, Yandex, Meta): the admin picks a GA4 stream,
//   a GTM container, a Metrika counter or a pixel from a list instead of copying IDs by hand.
// - Server-side conversions: Meta Conversions API (Lead, deduplicated with the browser event_id)
//   and GA4 Measurement Protocol (qualify_lead / close_convert_lead when a lead's status changes in the CMS).
// No extra dependencies: built-in fetch and crypto.
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');

const GRAPH = 'https://graph.facebook.com/v26.0';
const META_DIALOG = 'https://www.facebook.com/v26.0/dialog/oauth';
const GOOGLE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/analytics.edit', 'https://www.googleapis.com/auth/tagmanager.readonly',
  'https://www.googleapis.com/auth/adwords']; // adwords: ad spend for the dashboard (src/lib/adspend.js)

// ---------- Standard conversions of a real-estate catalogue ----------
// One table drives the browser mapping, the admin docs, goal creation and the /api/ev whitelist.
//   ga: GA4 event name (recommended names where GA has one), meta: standard Meta event, ym: Metrika goal id
const EVENTS = [
  { key: 'view_item', ga: 'view_item', meta: 'ViewContent', ym: 'view_item', when: 'Listing page opened', whenRu: 'Открыта карточка объекта' },
  { key: 'view_project', ga: 'view_item_list', meta: 'ViewContent', ym: 'view_project', when: 'Project (condo building) page opened', whenRu: 'Открыта страница проекта (ЖК)' },
  { key: 'search', ga: 'search', meta: 'Search', ym: 'search', when: 'Search / catalogue results shown (filters as search_term)', whenRu: 'Показаны результаты поиска / каталога (фильтры в search_term)' },
  { key: 'add_to_wishlist', ga: 'add_to_wishlist', meta: 'AddToWishlist', ym: 'add_to_wishlist', when: 'Listing added to favourites', whenRu: 'Объект добавлен в избранное' },
  { key: 'add_to_compare', ga: 'add_to_compare', meta: 'AddToCompare', metaCustom: true, ym: 'add_to_compare', when: 'Listing added to comparison', whenRu: 'Объект добавлен в сравнение' },
  { key: 'contact', ga: 'contact', meta: 'Contact', ym: 'contact', key_event: true, when: 'Click on WhatsApp / LINE / Telegram / phone (method = channel)', whenRu: 'Клик по WhatsApp / LINE / Telegram / телефону (method = канал)' },
  { key: 'generate_lead', ga: 'generate_lead', meta: 'Lead', ym: 'generate_lead', key_event: true, capi: true, when: 'Any form sent (lead_source = form type)', whenRu: 'Отправлена любая форма (lead_source = тип формы)' },
  { key: 'schedule_viewing', ga: 'schedule_viewing', meta: 'Schedule', ym: 'schedule_viewing', key_event: true, when: 'Viewing request form sent', whenRu: 'Отправлена заявка на просмотр' },
  { key: 'list_property', ga: 'list_property', meta: 'SubmitApplication', ym: 'list_property', key_event: true, when: 'Owner submitted a property to sell / rent out', whenRu: 'Собственник отправил объект на продажу / сдачу' },
  { key: 'working_lead', ga: 'working_lead', server: true, when: 'CRM: lead moved to “Contacted” (server-side, GA4 Measurement Protocol)', whenRu: 'CRM: заявка переведена в «Связались» (с сервера, GA4 Measurement Protocol)' },
  { key: 'qualify_lead', ga: 'qualify_lead', meta: 'QualifiedLead', server: true, key_event: true, when: 'CRM: lead moved to “Qualified” (GA4 Measurement Protocol + Meta CAPI)', whenRu: 'CRM: заявка переведена в «Квалифицирован» (GA4 Measurement Protocol + Meta CAPI)' },
  { key: 'close_convert_lead', ga: 'close_convert_lead', meta: 'ConvertedLead', server: true, key_event: true, when: 'CRM: lead marked “Won”, value = deal value (GA4 + Meta CAPI)', whenRu: 'CRM: заявка отмечена «Сделка», value = сумма сделки (GA4 + Meta CAPI)' },
  { key: 'disqualify_lead', ga: 'disqualify_lead', server: true, when: 'CRM: lead marked Spam / Not target / Lost as not target (GA4)', whenRu: 'CRM: заявка помечена спам / нецелевой (GA4)' },
  { key: 'close_unconvert_lead', ga: 'close_unconvert_lead', server: true, when: 'CRM: target lead lost (bought elsewhere, postponed…) (GA4)', whenRu: 'CRM: целевая заявка потеряна (купил в другом месте, отложил…) (GA4)' },
];
const BROWSER_EVENTS = EVENTS.filter(e => !e.server).map(e => e.key);

// ---------- Storage ----------
const DEFAULT_CONFIG = {
  ga4_on: true, ga4_id: '', ga4_property: '', ga4_property_name: '', ga4_stream: '', mp_on: true,
  ads_on: true, ads_id: '', ads_lead_label: '', ads_contact_label: '',
  gtm_on: true, gtm_id: '', gtm_container_name: '',
  ym_on: true, ym_id: '', ym_name: '', ym_webvisor: true,
  meta_on: true, meta_pixel_id: '', meta_pixel_name: '', capi_on: true, capi_stages: true,
  lead_value: '', currency: 'THB',
};
const SECRET_KEYS = ['google_refresh_token', 'google_access_token', 'google_token_exp', 'google_email',
  'ga4_api_secret', 'yandex_client_id', 'yandex_client_secret', 'yandex_token', 'yandex_login',
  'meta_app_id', 'meta_app_secret', 'meta_user_token', 'meta_user_name', 'meta_capi_token', 'meta_test_code'];

function readJson(key) { try { return JSON.parse(getSettings()[key] || '{}'); } catch { return {}; } }
function config() { return { ...DEFAULT_CONFIG, ...readJson('analytics_config') }; }
function secrets() { return readJson('analytics_secrets'); }
function saveConfig(patch) { setSetting('analytics_config', JSON.stringify({ ...config(), ...patch })); }
function saveSecrets(patch) {
  const s = { ...secrets(), ...patch };
  for (const k of Object.keys(s)) if (s[k] === '' || s[k] == null) delete s[k];
  setSetting('analytics_secrets', JSON.stringify(s));
}

// First run: move IDs from the old Settings → Analytics card.
(function migrate() {
  const s = getSettings();
  if (s.analytics_config) return;
  setSetting('analytics_config', JSON.stringify({ ...DEFAULT_CONFIG, gtm_id: s.gtm_id || '', meta_pixel_id: s.meta_pixel_id || '' }));
})();

// Leads keep the browser identifiers needed for server-side conversions.
const leadCols = db.prepare('PRAGMA table_info(leads)').all().map(c => c.name);
for (const [c, t] of [['event_id', 'TEXT'], ['ga_client_id', 'TEXT'], ['ym_client_id', 'TEXT'], ['fbp', 'TEXT'], ['fbc', 'TEXT'], ['conversions', 'TEXT']]) {
  if (!leadCols.includes(c)) db.exec(`ALTER TABLE leads ADD COLUMN ${c} ${t}`);
}
// Daily counters of events seen by the site itself — lets the admin check that tracking works.
db.exec(`CREATE TABLE IF NOT EXISTS analytics_events (day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, last_at TEXT, PRIMARY KEY (day, name))`);

function countEvent(name) {
  if (!BROWSER_EVENTS.includes(name) && !EVENTS.some(e => e.key === name)) return false;
  db.prepare(`INSERT INTO analytics_events (day, name, n, last_at) VALUES (date('now'), ?, 1, datetime('now'))
    ON CONFLICT(day, name) DO UPDATE SET n = n + 1, last_at = excluded.last_at`).run(name);
  return true;
}
function eventStats(days = 30) {
  const rows = db.prepare(`SELECT name, SUM(n) n, SUM(CASE WHEN day >= date('now','-6 days') THEN n ELSE 0 END) n7, MAX(last_at) last_at
    FROM analytics_events WHERE day >= date('now', ?) GROUP BY name`).all(`-${days - 1} days`);
  return Object.fromEntries(rows.map(r => [r.name, r]));
}

// ---------- Validation of IDs typed by hand ----------
const ID_RULES = {
  ga4_id: [/^G-[A-Z0-9]{4,15}$/i, 'GA4 Measurement ID looks like G-XXXXXXXXXX'],
  gtm_id: [/^GTM-[A-Z0-9]{4,10}$/i, 'GTM container ID looks like GTM-XXXXXXX'],
  ym_id: [/^\d{5,12}$/, 'Yandex Metrika counter ID is a number'],
  meta_pixel_id: [/^\d{10,20}$/, 'Meta Pixel ID is a 15–16 digit number'],
  ads_id: [/^AW-\d{6,14}$/i, 'Google Ads tag ID looks like AW-123456789'],
  ads_lead_label: [/^[\w-]{6,40}$/, 'Google Ads conversion label looks like AbC-D_efG-h12_34-567'],
  ads_contact_label: [/^[\w-]{6,40}$/, 'Google Ads conversion label looks like AbC-D_efG-h12_34-567'],
};
function cleanIds(body) {
  const out = {}, errors = [];
  for (const [k, [re, msg]] of Object.entries(ID_RULES)) {
    if (!(k in body)) continue;
    let v = String(body[k] || '').trim();
    if (/_id$/.test(k) && k !== 'ym_id' && k !== 'meta_pixel_id') v = v.toUpperCase();
    if (v && !re.test(v)) { errors.push(msg); continue; }
    out[k] = v;
  }
  return { out, errors };
}

// ---------- OAuth helpers ----------
const b64url = buf => buf.toString('base64url');
function baseUrl(req) { return (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, ''); }
function redirectUri(req, provider) { return `${baseUrl(req)}/admin/analytics/${provider}/callback`; }
class ApiError extends Error {}

function newState(req, provider, extra = {}) {
  const state = b64url(crypto.randomBytes(24));
  req.session.analyticsOAuth = { provider, state, at: Date.now(), ...extra };
  return state;
}
function checkState(req, provider) {
  const saved = req.session.analyticsOAuth;
  delete req.session.analyticsOAuth;
  if (req.query.error) throw new ApiError(`${provider}: ${req.query.error_description || req.query.error}`);
  if (!saved || saved.provider !== provider || saved.state !== req.query.state || Date.now() - saved.at > 15 * 60 * 1000) {
    throw new ApiError('Authorization session expired, please try again');
  }
  return saved;
}
async function jfetch(url, opts = {}, label = 'API') {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
  if (!r.ok) {
    const msg = j.error?.message || j.error_description || j.errors?.[0]?.message || j.message || (typeof j.error === 'string' ? j.error : '') || j.raw || r.statusText;
    const e = new ApiError(`${label}: ${msg}`); e.status = r.status; e.body = j; throw e;
  }
  return j;
}

// --- Google (GA4 + GTM). Uses the same OAuth client as “Sign in with Google” (Admin → Team). ---
function googleClient() {
  const s = getSettings();
  return {
    id: (process.env.GOOGLE_CLIENT_ID || s.google_client_id || '').trim(),
    secret: (process.env.GOOGLE_CLIENT_SECRET || s.google_client_secret || '').trim(),
    fromEnv: !!process.env.GOOGLE_CLIENT_ID,
  };
}
function googleAuthUrl(req) {
  const c = googleClient();
  const verifier = b64url(crypto.randomBytes(32));
  const state = newState(req, 'google', { verifier });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: c.id, redirect_uri: redirectUri(req, 'google'), response_type: 'code', scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
  });
}
async function googleCallback(req) {
  const saved = checkState(req, 'google');
  const c = googleClient();
  const tok = await jfetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: String(req.query.code || ''), client_id: c.id, client_secret: c.secret, redirect_uri: redirectUri(req, 'google'), grant_type: 'authorization_code', code_verifier: saved.verifier }),
  }, 'Google');
  let email = '';
  try { email = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString()).email || ''; } catch {}
  saveSecrets({ google_access_token: tok.access_token, google_token_exp: Date.now() + (tok.expires_in - 60) * 1000, google_refresh_token: tok.refresh_token || secrets().google_refresh_token, google_email: email });
}
async function googleToken() {
  const s = secrets();
  if (s.google_access_token && s.google_token_exp > Date.now()) return s.google_access_token;
  if (!s.google_refresh_token) throw new ApiError('Google account is not connected');
  const c = googleClient();
  const tok = await jfetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token: s.google_refresh_token, grant_type: 'refresh_token' }),
  }, 'Google');
  saveSecrets({ google_access_token: tok.access_token, google_token_exp: Date.now() + (tok.expires_in - 60) * 1000 });
  return tok.access_token;
}
async function gapi(url, opts = {}) {
  const token = await googleToken();
  return jfetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } }, 'Google API');
}
const GA = 'https://analyticsadmin.googleapis.com/v1beta';

// All GA4 web streams the connected Google account can see: [{ account, property, propertyName, stream, measurementId, uri }]
async function ga4Streams() {
  const out = [];
  let pageToken = '';
  const props = [];
  do {
    const j = await gapi(`${GA}/accountSummaries?pageSize=200${pageToken ? '&pageToken=' + pageToken : ''}`);
    for (const a of j.accountSummaries || []) for (const p of a.propertySummaries || []) props.push({ account: a.displayName, property: p.property, propertyName: p.displayName });
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  for (const p of props.slice(0, 40)) {
    try {
      const j = await gapi(`${GA}/${p.property}/dataStreams?pageSize=50`);
      for (const s of j.dataStreams || []) {
        if (s.type === 'WEB_DATA_STREAM' && s.webStreamData?.measurementId) out.push({ ...p, stream: s.name, streamName: s.displayName, measurementId: s.webStreamData.measurementId, uri: s.webStreamData.defaultUri || '' });
      }
    } catch (e) { /* property without access to streams */ }
  }
  return out;
}

// Marks the lead events as key events (conversions) and creates a Measurement Protocol secret.
async function ga4Setup() {
  const c = config();
  if (!c.ga4_property || !c.ga4_stream) throw new ApiError('Choose a GA4 stream first');
  const done = [], errors = [];
  for (const e of EVENTS.filter(x => x.key_event)) {
    try {
      await gapi(`${GA}/${c.ga4_property}/keyEvents`, { method: 'POST', body: JSON.stringify({ eventName: e.ga, countingMethod: 'ONCE_PER_EVENT' }) });
      done.push(e.ga);
    } catch (err) {
      if (err.status === 409 || /already exists/i.test(err.message)) done.push(e.ga);
      else errors.push(`${e.ga}: ${err.message}`);
    }
  }
  if (!secrets().ga4_api_secret) {
    try {
      // GA requires this acknowledgement once per property before secrets can be created.
      await gapi(`${GA}/${c.ga4_property}:acknowledgeUserDataCollection`, { method: 'POST', body: JSON.stringify({ acknowledgement: 'I acknowledge that I have the necessary privacy disclosures and rights from my end users for the collection and processing of their data, including the association of such data with the visitation information Google Analytics collects from my site and/or app property.' }) }).catch(() => {});
      const sec = await gapi(`${GA}/${c.ga4_stream}/measurementProtocolSecrets`, { method: 'POST', body: JSON.stringify({ displayName: 'Goodwin CMS (server-side leads)' }) });
      if (sec.secretValue) saveSecrets({ ga4_api_secret: sec.secretValue });
    } catch (err) { errors.push('Measurement Protocol secret: ' + err.message); }
  }
  return { done, errors };
}

async function gtmContainers() {
  const TM = 'https://tagmanager.googleapis.com/tagmanager/v2';
  const out = [];
  const j = await gapi(`${TM}/accounts`);
  for (const a of j.account || []) {
    const cj = await gapi(`${TM}/${a.path}/containers`).catch(() => ({}));
    for (const c of cj.container || []) if ((c.usageContext || []).includes('web')) out.push({ account: a.name, name: c.name, publicId: c.publicId, domains: (c.domainName || []).join(', ') });
  }
  return out;
}

// --- Yandex Metrika ---
function yandexAuthUrl(req) {
  const s = secrets();
  return 'https://oauth.yandex.ru/authorize?' + new URLSearchParams({ response_type: 'code', client_id: s.yandex_client_id, redirect_uri: redirectUri(req, 'yandex'), state: newState(req, 'yandex'), force_confirm: 'yes' });
}
async function yandexCallback(req) {
  checkState(req, 'yandex');
  const s = secrets();
  const tok = await jfetch('https://oauth.yandex.ru/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code || ''), client_id: s.yandex_client_id, client_secret: s.yandex_client_secret }),
  }, 'Yandex');
  let login = '';
  try { login = (await jfetch('https://login.yandex.ru/info?format=json', { headers: { Authorization: `OAuth ${tok.access_token}` } })).login || ''; } catch {}
  saveSecrets({ yandex_token: tok.access_token, yandex_login: login });
}
function ymapi(path, opts = {}) {
  const t = secrets().yandex_token;
  if (!t) return Promise.reject(new ApiError('Yandex account is not connected'));
  return jfetch('https://api-metrika.yandex.net' + path, { ...opts, headers: { Authorization: `OAuth ${t}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } }, 'Yandex Metrika');
}
async function ymCounters() {
  const j = await ymapi('/management/v1/counters?per_page=1000');
  return (j.counters || []).map(c => ({ id: String(c.id), name: c.name, site: c.site2?.site || c.site || '' }));
}
// Creates JavaScript-event goals for every browser conversion that the counter does not have yet.
async function ymSetupGoals() {
  const c = config();
  if (!c.ym_id) throw new ApiError('Choose a Metrika counter first');
  const existing = new Set();
  const j = await ymapi(`/management/v1/counter/${c.ym_id}/goals`);
  for (const g of j.goals || []) for (const cond of g.conditions || []) existing.add(cond.url);
  const created = [], skipped = [], errors = [];
  for (const e of EVENTS.filter(x => x.ym)) {
    if (existing.has(e.ym)) { skipped.push(e.ym); continue; }
    try {
      await ymapi(`/management/v1/counter/${c.ym_id}/goals`, { method: 'POST', body: JSON.stringify({ goal: { name: `Site: ${e.when}`.slice(0, 250), type: 'action', conditions: [{ type: 'exact', url: e.ym }] } }) });
      created.push(e.ym);
    } catch (err) { errors.push(`${e.ym}: ${err.message}`); }
  }
  return { created, skipped, errors };
}

// --- Meta (Facebook) ---
function metaAuthUrl(req) {
  const s = secrets();
  return META_DIALOG + '?' + new URLSearchParams({ client_id: s.meta_app_id, redirect_uri: redirectUri(req, 'meta'), state: newState(req, 'meta'), scope: 'ads_management,business_management', response_type: 'code' });
}
async function metaCallback(req) {
  checkState(req, 'meta');
  const s = secrets();
  const short = await jfetch(`${GRAPH}/oauth/access_token?` + new URLSearchParams({ client_id: s.meta_app_id, client_secret: s.meta_app_secret, redirect_uri: redirectUri(req, 'meta'), code: String(req.query.code || '') }), {}, 'Meta');
  // exchange for a long-lived (~60 days) user token
  const long = await jfetch(`${GRAPH}/oauth/access_token?` + new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: s.meta_app_id, client_secret: s.meta_app_secret, fb_exchange_token: short.access_token }), {}, 'Meta').catch(() => short);
  let name = '';
  try { name = (await jfetch(`${GRAPH}/me?fields=name&access_token=${encodeURIComponent(long.access_token)}`)).name || ''; } catch {}
  saveSecrets({ meta_user_token: long.access_token, meta_user_name: name });
}
async function metaPixels() {
  const t = secrets().meta_user_token;
  if (!t) throw new ApiError('Meta account is not connected');
  const out = new Map();
  const j = await jfetch(`${GRAPH}/me/adaccounts?fields=name,account_id,adspixels.limit(50){id,name}&limit=200&access_token=${encodeURIComponent(t)}`, {}, 'Meta');
  for (const a of j.data || []) for (const p of a.adspixels?.data || []) if (!out.has(p.id)) out.set(p.id, { id: p.id, name: p.name, account: a.name });
  const b = await jfetch(`${GRAPH}/me/businesses?fields=name,owned_pixels.limit(50){id,name}&limit=50&access_token=${encodeURIComponent(t)}`, {}, 'Meta').catch(() => ({}));
  for (const biz of b.data || []) for (const p of biz.owned_pixels?.data || []) if (!out.has(p.id)) out.set(p.id, { id: p.id, name: p.name, account: biz.name });
  return [...out.values()];
}

// ---------- Server-side conversions ----------
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
function gaClientIdFromCookie(v) { const m = /^GA\d\.\d\.(.+)$/.exec(String(v || '')); return m ? m[1] : null; }

// Browser identifiers that /api/leads stores on the lead.
function leadIds(req, body) {
  const ck = req.cookies || {};
  let fbc = ck._fbc || null;
  if (!fbc && body.fbclid) fbc = `fb.1.${Date.now()}.${String(body.fbclid).slice(0, 500)}`;
  const id = v => (v == null ? null : String(v).slice(0, 100) || null);
  return { event_id: id(body.event_id), ga_client_id: id(gaClientIdFromCookie(ck._ga) || body.ga_client_id), ym_client_id: id(ck._ym_uid || body.ym_client_id), fbp: id(ck._fbp), fbc: fbc && fbc.slice(0, 600) };
}

function leadEventName(kind) { return kind === 'viewing' ? 'Schedule' : (kind === 'list_property' ? 'SubmitApplication' : 'Lead'); }

// Meta Conversions API for a new lead. Same event_id as the browser fbq() call → Meta deduplicates.
async function metaCapiLead(lead, req, listing) {
  const c = config(), s = secrets();
  const token = s.meta_capi_token || s.meta_user_token;
  if (!c.meta_on || !c.capi_on || !c.meta_pixel_id || !token) return null;
  const user = { client_ip_address: req.ip, client_user_agent: req.get('user-agent') || undefined, fbp: lead.fbp || undefined, fbc: lead.fbc || undefined };
  if (lead.email) user.em = [sha(lead.email.trim().toLowerCase())];
  const digits = String(lead.phone || '').replace(/\D/g, '');
  if (digits.length >= 8) user.ph = [sha(digits.startsWith('0') ? '66' + digits.slice(1) : digits)];
  if (lead.name) { const [fn, ...ln] = lead.name.trim().toLowerCase().split(/\s+/); user.fn = [sha(fn)]; if (ln.length) user.ln = [sha(ln.join(' '))]; }
  const custom = { lead_source: lead.kind, currency: c.currency || 'THB' };
  if (listing) Object.assign(custom, { content_ids: [listing.ref], content_type: 'home_listing', content_name: listing.title_en });
  if (Number(c.lead_value) > 0) custom.value = Number(c.lead_value);
  const events = [{ event_name: 'Lead', event_time: Math.floor(Date.now() / 1000), event_id: lead.event_id || `lead-${lead.id}`, action_source: 'website', event_source_url: lead.page_url || undefined, user_data: user, custom_data: custom }];
  const extra = leadEventName(lead.kind);
  if (extra !== 'Lead') events.push({ ...events[0], event_name: extra, event_id: (lead.event_id || `lead-${lead.id}`) + '-' + extra.toLowerCase() });
  const body = { data: events };
  if (s.meta_test_code) body.test_event_code = s.meta_test_code;
  const r = await jfetch(`${GRAPH}/${c.meta_pixel_id}/events?access_token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'Meta CAPI');
  return `capi:${r.events_received ?? 'ok'}`;
}

// GA4 Measurement Protocol: lead stage changes made in the CMS (offline conversions).
async function ga4Mp(lead, name, params = {}) {
  const c = config(), s = secrets();
  if (!c.ga4_on || !c.mp_on || !c.ga4_id || !s.ga4_api_secret || !lead.ga_client_id) return null;
  const p = { lead_source: lead.kind || 'enquiry', currency: c.currency || 'THB', ...params };
  if (Number(c.lead_value) > 0 && p.value == null) p.value = Number(c.lead_value);
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(c.ga4_id)}&api_secret=${encodeURIComponent(s.ga4_api_secret)}`;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: lead.ga_client_id, events: [{ name, params: p }] }), signal: AbortSignal.timeout(8000) });
  return `mp:${name}:${r.status}`;
}

function noteConversion(leadId, tag) {
  if (!tag) return;
  const prev = db.prepare('SELECT conversions FROM leads WHERE id=?').get(leadId)?.conversions;
  db.prepare('UPDATE leads SET conversions=? WHERE id=?').run([prev, tag].filter(Boolean).join(','), leadId);
}

// Called by /api/leads after the lead is stored. Never throws.
async function onLeadCreated(lead, req) {
  try {
    const listing = lead.listing_id ? db.prepare('SELECT ref, title_en FROM listings WHERE id=?').get(lead.listing_id) : null;
    noteConversion(lead.id, await metaCapiLead(lead, req, listing));
  } catch (e) { console.error('analytics: lead conversion failed:', e.message); noteConversion(lead.id, 'capi:error'); }
}
// Meta Conversions API: CRM stage events (QualifiedLead / ConvertedLead), action_source = system_generated.
// Matched to the ad click by the same hashed email/phone and the _fbc/_fbp cookies stored with the lead.
async function metaCapiStage(lead, eventName, value) {
  const c = config(), s = secrets();
  const token = s.meta_capi_token || s.meta_user_token;
  if (!c.meta_on || !c.capi_on || c.capi_stages === false || !c.meta_pixel_id || !token) return null;
  const user = { fbp: lead.fbp || undefined, fbc: lead.fbc || undefined };
  if (lead.email) user.em = [sha(lead.email.trim().toLowerCase())];
  const digits = String(lead.phone || '').replace(/\D/g, '');
  if (digits.length >= 8) user.ph = [sha(digits.startsWith('0') ? '66' + digits.slice(1) : digits)];
  if (lead.name) { const [fn, ...ln] = lead.name.trim().toLowerCase().split(/\s+/); user.fn = [sha(fn)]; if (ln.length) user.ln = [sha(ln.join(' '))]; }
  if (!user.em && !user.ph && !user.fbc) return null; // nothing Meta could match
  const custom = { lead_event_source: 'Goodwin CMS', event_source: 'crm', lead_source: lead.kind, currency: c.currency || 'THB' };
  if (value > 0) custom.value = value;
  const body = { data: [{ event_name: eventName, event_time: Math.floor(Date.now() / 1000), event_id: `crm-${lead.id}-${eventName}`, action_source: 'system_generated', user_data: user, custom_data: custom }] };
  if (s.meta_test_code) body.test_event_code = s.meta_test_code;
  const r = await jfetch(`${GRAPH}/${c.meta_pixel_id}/events?access_token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'Meta CAPI');
  return `capi:${eventName}:${r.events_received ?? 'ok'}`;
}

// Which offline conversion a CRM change means (GA4 recommended lead events).
function stageEvent(before, after) {
  const st = after.status, changed = st !== before.status;
  if (changed && st === 'in_progress') return 'working_lead';
  if (changed && st === 'qualified') return 'qualify_lead';
  if (changed && st === 'viewing' && !['qualified', 'won'].includes(before.status)) return 'qualify_lead';
  if (changed && st === 'won') return 'close_convert_lead';
  if (changed && st === 'spam') return 'disqualify_lead';
  if (changed && st === 'lost') return after.quality === 'good' ? 'close_unconvert_lead' : 'disqualify_lead';
  if (!changed && after.quality !== before.quality && (after.quality === 'bad' || after.quality === 'spam')) return 'disqualify_lead';
  if (!changed && after.quality === 'good' && before.quality !== 'good' && ['new', 'in_progress'].includes(st)) return 'qualify_lead';
  return null;
}

// Called by the CRM (src/lib/crm.js) after a status / quality change. Never throws.
async function onLeadStage(leadId, before, after) {
  const name = stageEvent(before, after);
  if (!name) return;
  try {
    const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
    if (!lead) return;
    const done = String(lead.conversions || '');
    const value = name === 'close_convert_lead' && lead.deal_value > 0 ? lead.deal_value : undefined;
    if (!done.includes(`mp:${name}:2`)) {
      const tag = await ga4Mp(lead, name, value ? { value } : {}).catch(e => { console.error('analytics: MP failed:', e.message); return null; });
      noteConversion(leadId, tag);
      if (tag) countEvent(name);
    }
    const metaName = (EVENTS.find(e => e.key === name) || {}).meta;
    if (metaName && !done.includes(`capi:${metaName}:`)) {
      const tag = await metaCapiStage(lead, metaName, value).catch(e => { console.error('analytics: CAPI stage failed:', e.message); return `capi:${metaName}:error`; });
      noteConversion(leadId, tag);
    }
  } catch (e) { console.error('analytics: stage conversion failed:', e.message); }
}
// Back-compat for older callers: status change only.
function onLeadStatus(leadId, oldStatus, newStatus) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (lead) return onLeadStage(leadId, { ...lead, status: oldStatus }, { ...lead, status: newStatus });
}

// What the public pages need (no secrets).
function publicConfig() {
  const c = config();
  return {
    ga4: c.ga4_on && c.ga4_id ? c.ga4_id : null,
    ads: c.ads_on && c.ads_id ? { id: c.ads_id, lead: c.ads_lead_label || null, contact: c.ads_contact_label || null } : null,
    gtm: c.gtm_on && c.gtm_id ? c.gtm_id : null,
    ym: c.ym_on && c.ym_id ? { id: Number(c.ym_id), webvisor: !!c.ym_webvisor } : null,
    fb: c.meta_on && c.meta_pixel_id ? c.meta_pixel_id : null,
    value: Number(c.lead_value) > 0 ? Number(c.lead_value) : null,
    currency: c.currency || 'THB',
  };
}

module.exports = {
  EVENTS, BROWSER_EVENTS, SECRET_KEYS, ApiError,
  config, secrets, saveConfig, saveSecrets, cleanIds, publicConfig, redirectUri,
  googleClient, googleAuthUrl, googleCallback, googleToken, ga4Streams, ga4Setup, gtmContainers,
  yandexAuthUrl, yandexCallback, ymCounters, ymSetupGoals,
  metaAuthUrl, metaCallback, metaPixels,
  leadIds, onLeadCreated, onLeadStatus, onLeadStage, stageEvent, countEvent, eventStats,
};
