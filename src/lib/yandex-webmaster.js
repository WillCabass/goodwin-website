// Yandex Webmaster (like the Google Search Console button): OAuth → add the site → verify it with the
// <meta name="yandex-verification"> tag (rendered automatically) → submit sitemap.xml → show status.
// Uses the Yandex OAuth app from Admin → Analytics (yandex_client_id / secret) or its own (settings yw_client_id / yw_client_secret).
// In the app (oauth.yandex.ru) enable the Yandex Webmaster permissions and add the redirect URI <BASE_URL>/admin/seo/yandex/callback.
const { getSettings, setSetting } = require('../db');

const API = 'https://api.webmaster.yandex.net/v4';
const redirectUri = base => base + '/admin/seo/yandex/callback';

function app(s = getSettings()) {
  let a = {};
  try { a = require('./analytics').secrets(); } catch {}
  const own = !!s.yw_client_id;
  return { id: own ? s.yw_client_id : a.yandex_client_id || '', secret: own ? s.yw_client_secret || '' : a.yandex_client_secret || '', fromAnalytics: !own && !!a.yandex_client_id };
}
const connected = () => !!getSettings().yw_token;

function authUrl(base, state) {
  return 'https://oauth.yandex.ru/authorize?' + new URLSearchParams({ response_type: 'code', client_id: app().id, redirect_uri: redirectUri(base), state, force_confirm: 'yes' });
}
async function jfetch(url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  let j; try { j = text ? JSON.parse(text) : {}; } catch { j = { raw: text.slice(0, 300) }; }
  if (!r.ok) { const e = new Error('Yandex: ' + (j.error_message || j.error_description || j.error_code || j.error || j.raw || r.status)); e.status = r.status; e.body = j; throw e; }
  return j;
}
async function exchangeCode(code) {
  const a = app();
  const tok = await jfetch('https://oauth.yandex.ru/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: a.id, client_secret: a.secret }) });
  setSetting('yw_token', tok.access_token);
  const u = await api('/user');
  setSetting('yw_user_id', String(u.user_id));
  let login = ''; try { login = (await jfetch('https://login.yandex.ru/info?format=json', { headers: { Authorization: 'OAuth ' + tok.access_token } })).login || ''; } catch {}
  setSetting('yw_login', login);
}
function api(path, opts = {}) {
  const t = getSettings().yw_token;
  if (!t) return Promise.reject(new Error('Yandex Webmaster is not connected'));
  return jfetch(API + path, { ...opts, headers: { Authorization: 'OAuth ' + t, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
}
const uid = () => getSettings().yw_user_id;
const hostOf = base => new URL(base).host.toLowerCase();

// Find or add the site, put the verification code into the page head and start the META_TAG check.
async function connectSite(base) {
  const u = uid(), host = hostOf(base);
  const { hosts = [] } = await api(`/user/${u}/hosts`);
  let h = hosts.find(x => hostOf(x.ascii_host_url) === host);
  let hostId = h && h.host_id, verified = h && h.verified;
  if (!hostId) {
    try { hostId = (await api(`/user/${u}/hosts`, { method: 'POST', body: JSON.stringify({ host_url: base.replace(/\/$/, '') }) })).host_id; }
    catch (e) { if (e.body && e.body.host_id) { hostId = e.body.host_id; verified = e.body.verified; } else throw e; }
  }
  setSetting('yw_host_id', hostId);
  if (!verified) {
    const v = await api(`/user/${u}/hosts/${encodeURIComponent(hostId)}/verification`);
    if (v.verification_state !== 'VERIFIED') {
      if (v.verification_uin) setSetting('yandex_verification', v.verification_uin); // rendered as <meta name="yandex-verification">
      await api(`/user/${u}/hosts/${encodeURIComponent(hostId)}/verification?verification_type=META_TAG`, { method: 'POST' });
    }
  }
  return hostId;
}
async function submitSitemap(base) {
  const s = getSettings();
  const hostId = s.yw_host_id || await connectSite(base);
  try { await api(`/user/${uid()}/hosts/${encodeURIComponent(hostId)}/user-added-sitemaps`, { method: 'POST', body: JSON.stringify({ url: base.replace(/\/$/, '') + '/sitemap.xml' }) }); }
  catch (e) {
    if (e.body && e.body.error_code === 'SITEMAP_ALREADY_ADDED') { /* fine */ }
    else if (e.body && e.body.error_code === 'HOST_NOT_VERIFIED') throw new Error('Yandex has not verified the site yet. Wait a few minutes and press the button again.');
    else throw e;
  }
  setSetting('yw_last_submit', new Date().toISOString());
}
async function status() {
  const s = getSettings(), id = s.yw_host_id;
  if (!id) return null;
  const p = `/user/${uid()}/hosts/${encodeURIComponent(id)}`;
  const safe = x => x.catch(e => ({ error: e.message }));
  const [info, verification, summary, sitemaps] = await Promise.all([safe(api(p)), safe(api(p + '/verification')), safe(api(p + '/summary')), safe(api(p + '/user-added-sitemaps'))]);
  return { info, verification, summary, sitemaps: sitemaps.sitemaps || [], error: info.error };
}
function disconnect() { for (const k of ['yw_token', 'yw_user_id', 'yw_login', 'yw_host_id', 'yw_last_submit']) setSetting(k, ''); }

module.exports = { app, connected, authUrl, exchangeCode, connectSite, submitSitemap, status, disconnect, redirectUri };
