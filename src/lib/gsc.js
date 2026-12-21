// Google Search Console integration (like Tilda's "Connect Google Search Console"):
// OAuth sign-in → verify the site automatically (meta tag) → add the property → submit sitemap.xml → show status.
// Uses the same Google OAuth client as "Sign in with Google" (env GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
// or settings google_client_id / google_client_secret). In Google Cloud enable "Google Search Console API"
// and "Site Verification API", and add the redirect URI <BASE_URL>/admin/seo/gsc/callback.
const { getSettings, setSetting } = require('../db');

const SCOPES = ['https://www.googleapis.com/auth/webmasters', 'https://www.googleapis.com/auth/siteverification', 'openid', 'email'];
const API = 'https://www.googleapis.com';

function creds(s = getSettings()) {
  return {
    id: process.env.GOOGLE_CLIENT_ID || s.google_client_id || '',
    secret: process.env.GOOGLE_CLIENT_SECRET || s.google_client_secret || '',
    fromEnv: !!process.env.GOOGLE_CLIENT_ID,
  };
}
const redirectUri = base => base + '/admin/seo/gsc/callback';

function authUrl(base, state) {
  const c = creds();
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: redirectUri(base), response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + q;
}

async function tokenRequest(params) {
  const c = creds();
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...params }) });
  const j = await r.json();
  if (!r.ok) throw new Error('Google: ' + (j.error_description || j.error || r.status));
  return j;
}

async function exchangeCode(code, base) {
  const j = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri(base) });
  if (j.refresh_token) setSetting('gsc_refresh_token', j.refresh_token);
  let email = '';
  try { email = JSON.parse(Buffer.from(j.id_token.split('.')[1], 'base64url').toString()).email || ''; } catch {}
  setSetting('gsc_email', email);
  cache = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  return email;
}

let cache = null;
async function accessToken() {
  if (cache && cache.exp > Date.now()) return cache.token;
  const rt = getSettings().gsc_refresh_token;
  if (!rt) throw new Error('Google Search Console is not connected');
  const j = await tokenRequest({ refresh_token: rt, grant_type: 'refresh_token' });
  cache = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  return cache.token;
}

async function api(method, path, body) {
  const r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + await accessToken(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let j = null; try { j = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) throw new Error(`Google API ${r.status}: ${j?.error?.message || text.slice(0, 200)}`);
  return j;
}
const enc = encodeURIComponent;

const listSites = async () => (await api('GET', '/webmasters/v3/sites'))?.siteEntry || [];
const listSitemaps = async site => (await api('GET', `/webmasters/v3/sites/${enc(site)}/sitemaps`))?.sitemap || [];
const submitSitemap = (site, url) => api('PUT', `/webmasters/v3/sites/${enc(site)}/sitemaps/${enc(url)}`);
const addSite = site => api('PUT', `/webmasters/v3/sites/${enc(site)}`);

// Verify ownership with a <meta name="google-site-verification"> tag that the site renders from settings
async function verifySite(siteUrl) {
  const t = await api('POST', '/siteVerification/v1/token', { site: { type: 'SITE', identifier: siteUrl }, verificationMethod: 'META' });
  const m = String(t.token || '').match(/content="([^"]+)"/);
  if (!m) throw new Error('Unexpected verification token from Google');
  setSetting('google_site_verification', m[1]);
  await api('POST', '/siteVerification/v1/webResource?verificationMethod=META', { site: { type: 'SITE', identifier: siteUrl } });
  await addSite(siteUrl);
  setSetting('gsc_site', siteUrl);
  return siteUrl;
}

function disconnect() {
  const rt = getSettings().gsc_refresh_token;
  if (rt) fetch('https://oauth2.googleapis.com/revoke?token=' + enc(rt), { method: 'POST' }).catch(() => {});
  for (const k of ['gsc_refresh_token', 'gsc_email', 'gsc_site']) setSetting(k, '');
  cache = null;
}

const connected = () => !!getSettings().gsc_refresh_token;

// One click: make sure the property exists & is verified, then submit /sitemap.xml
async function submitOwnSitemap(base) {
  const s = getSettings();
  let site = s.gsc_site;
  if (!site) {
    const sites = await listSites();
    const host = new URL(base).host;
    const match = sites.find(x => x.siteUrl === base + '/' || x.siteUrl === `sc-domain:${host}` || x.siteUrl === `sc-domain:${host.replace(/^www\./, '')}`);
    site = match && match.permissionLevel !== 'siteUnverifiedUser' ? match.siteUrl : await verifySite(base + '/');
    setSetting('gsc_site', site);
  }
  const url = base + '/sitemap.xml';
  await submitSitemap(site, url);
  setSetting('gsc_last_submit', new Date().toISOString());
  return { site, sitemap: url };
}

module.exports = { creds, authUrl, exchangeCode, listSites, listSitemaps, submitSitemap, verifySite, disconnect, connected, submitOwnSitemap, redirectUri };
