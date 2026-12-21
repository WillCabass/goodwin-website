// Sign in / sign up to the CMS with external accounts: Google, LINE, Microsoft.
// OAuth 2.0 / OpenID Connect authorization-code flow with PKCE, state and nonce.
// No extra dependencies: uses the built-in fetch and crypto.
//
// Every value can come from the environment (wins) or from Admin → Team → Sign-in options:
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
//   LINE_CHANNEL_ID / LINE_CHANNEL_SECRET                 (LINE Login channel)
//   MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET / MICROSOFT_TENANT  (common | organizations | consumers | <tenant id>)
//   AUTH_SIGNUP            off | allowlist | approval   (see SIGNUP_MODES)
//   AUTH_ALLOWED_DOMAINS   comma-separated, e.g. "realgoodwin.com"
//   AUTH_ALLOWED_EMAILS    comma-separated, e.g. "owner@gmail.com"
//   AUTH_DEFAULT_ROLE      agent | admin
//   AUTH_REQUIRE_2FA       (empty) | admins | all   — two-step sign-in required (src/routes/admin-security.js)
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');

const MS_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad'; // personal Microsoft accounts

const SIGNUP_MODES = {
  off: 'Only existing team members (matched by email) can sign in',
  allowlist: 'Existing members + anyone from the allowed emails/domains (new accounts are created automatically)',
  approval: 'Anyone can request access; new accounts wait for an admin to activate them (allowed emails/domains are activated at once)',
};

class AuthError extends Error {}

const PROVIDERS = {
  google: {
    label: 'Google',
    fields: { client_id: ['google_client_id', 'GOOGLE_CLIENT_ID'], client_secret: ['google_client_secret', 'GOOGLE_CLIENT_SECRET'] },
    authUrl: () => 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: () => 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
    authParams: (p, policy) => ({ prompt: 'select_account', ...(policy.domains.length === 1 ? { hd: policy.domains[0] } : {}) }),
    // ID token comes straight from the token endpoint over TLS, authenticated with our secret:
    // OpenID Connect Core §3.1.3.7 lets TLS replace the signature check. Claims are still validated.
    identity(c, p) {
      if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)) throw new AuthError('Invalid Google token');
      if (!(c.email_verified === true || c.email_verified === 'true')) throw new AuthError('Your Google email is not verified');
      return { sub: c.sub, email: c.email, name: c.name, picture: c.picture };
    },
    console: 'https://console.cloud.google.com/apis/credentials',
  },
  line: {
    label: 'LINE',
    fields: { client_id: ['line_channel_id', 'LINE_CHANNEL_ID'], client_secret: ['line_channel_secret', 'LINE_CHANNEL_SECRET'] },
    authUrl: () => 'https://access.line.me/oauth2/v2.1/authorize',
    tokenUrl: () => 'https://api.line.me/oauth2/v2.1/token',
    scope: 'openid profile email',
    authParams: () => ({}),
    identity(c, p, idToken) {
      // LINE signs ID tokens with HS256 and the channel secret: verify it.
      const [h, b, s] = idToken.split('.');
      const expected = crypto.createHmac('sha256', p.clientSecret).update(`${h}.${b}`).digest('base64url');
      const head = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
      if (head.alg === 'HS256' && !safeEqual(expected, s)) throw new AuthError('Invalid LINE token');
      if (c.iss !== 'https://access.line.me') throw new AuthError('Invalid LINE token');
      if (!c.email) throw new AuthError('LINE did not share your email. Allow email access when signing in (admin: apply for "Email address permission" in the LINE Login channel).');
      return { sub: c.sub, email: c.email, name: c.name, picture: c.picture };
    },
    console: 'https://developers.line.biz/console/',
  },
  microsoft: {
    label: 'Microsoft',
    fields: { client_id: ['microsoft_client_id', 'MICROSOFT_CLIENT_ID'], client_secret: ['microsoft_client_secret', 'MICROSOFT_CLIENT_SECRET'], tenant: ['microsoft_tenant', 'MICROSOFT_TENANT'] },
    authUrl: p => `https://login.microsoftonline.com/${encodeURIComponent(p.tenant || 'common')}/oauth2/v2.0/authorize`,
    tokenUrl: p => `https://login.microsoftonline.com/${encodeURIComponent(p.tenant || 'common')}/oauth2/v2.0/token`,
    scope: 'openid email profile',
    authParams: (p, policy) => ({ prompt: 'select_account', ...(policy.domains.length === 1 && p.tenant !== 'consumers' ? { domain_hint: policy.domains[0] } : {}) }),
    identity(c, p) {
      const tenant = (p.tenant || 'common').toLowerCase();
      if (!c.tid || c.iss !== `https://login.microsoftonline.com/${c.tid}/v2.0`) throw new AuthError('Invalid Microsoft token');
      if (tenant === 'consumers' && c.tid !== MS_CONSUMER_TENANT) throw new AuthError('Only personal Microsoft accounts are allowed');
      if (tenant === 'organizations' && c.tid === MS_CONSUMER_TENANT) throw new AuthError('Only work or school Microsoft accounts are allowed');
      if (/^[0-9a-f-]{36}$/.test(tenant) && c.tid !== tenant) throw new AuthError('This Microsoft organization is not allowed');
      // The `email` claim of work accounts is not verified by Microsoft, so it must not be trusted
      // for matching users. Work/school accounts: use the UPN (its domain is verified by the tenant).
      // Personal accounts: the email claim is the verified Microsoft account email.
      const email = c.tid === MS_CONSUMER_TENANT ? c.email : c.preferred_username;
      if (!email || !/^[^@\s#]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AuthError('Microsoft did not return a usable email for this account');
      return { sub: c.sub, email, name: c.name, picture: null };
    },
    console: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  },
};

const POLICY_FIELDS = {
  auth_signup: 'AUTH_SIGNUP',
  auth_allowed_domains: 'AUTH_ALLOWED_DOMAINS',
  auth_allowed_emails: 'AUTH_ALLOWED_EMAILS',
  auth_default_role: 'AUTH_DEFAULT_ROLE',
  auth_require_2fa: 'AUTH_REQUIRE_2FA', // '' | admins | all  (Admin → Security)
  auth_login_buttons: 'AUTH_LOGIN_BUTTONS', // all | set — show not-yet-configured providers on the login page
};

// Linked external accounts. One CMS user can link several providers.
db.exec(`CREATE TABLE IF NOT EXISTS user_identities (
  provider TEXT NOT NULL, sub TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT, created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (provider, sub)
)`);

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const list = v => String(v || '').split(/[\s,;]+/).map(s => s.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
const val = ([key, env], s) => (process.env[env] || s[key] || '').trim();

function policy(s = getSettings()) {
  const raw = {}, fromEnv = {};
  for (const [key, env] of Object.entries(POLICY_FIELDS)) { raw[key] = process.env[env] || s[key] || ''; fromEnv[key] = !!process.env[env]; }
  return {
    signup: SIGNUP_MODES[raw.auth_signup] ? raw.auth_signup : 'allowlist',
    domains: list(raw.auth_allowed_domains),
    emails: list(raw.auth_allowed_emails),
    defaultRole: raw.auth_default_role && require('./perms').role(raw.auth_default_role) ? raw.auth_default_role : 'agent',
    require2fa: ['admins', 'all'].includes(raw.auth_require_2fa) ? raw.auth_require_2fa : '',
    loginButtons: raw.auth_login_buttons === 'set' ? 'set' : 'all',
    raw, fromEnv,
  };
}

function provider(id, s = getSettings()) {
  const def = PROVIDERS[id];
  if (!def) return null;
  const p = { id, ...def, raw: {}, fromEnv: {} };
  for (const [name, f] of Object.entries(def.fields)) { p.raw[f[0]] = val(f, s); p.fromEnv[f[0]] = !!process.env[f[1]]; }
  p.clientId = val(def.fields.client_id, s);
  p.clientSecret = val(def.fields.client_secret, s);
  p.tenant = def.fields.tenant ? val(def.fields.tenant, s) : '';
  p.enabled = !!(p.clientId && p.clientSecret);
  return p;
}
const providers = () => { const s = getSettings(); return Object.keys(PROVIDERS).map(id => provider(id, s)); };
const enabledProviders = () => providers().filter(p => p.enabled);
// Buttons for the login page: switched-on providers, plus (setting "all") the ones not set up yet, shown as "off".
const loginButtons = () => { const all = providers(); return policy().loginButtons === 'all' ? all : all.filter(p => p.enabled); };

function saveSettings(body) {
  const keys = [...Object.keys(POLICY_FIELDS).map(k => [k, POLICY_FIELDS[k]])];
  for (const def of Object.values(PROVIDERS)) keys.push(...Object.values(def.fields));
  for (const [key, env] of keys) {
    if (!(key in body) || process.env[env]) continue;
    const v = String(body[key] ?? '').trim();
    if (/secret/.test(key) && !v) continue; // empty = keep the stored secret
    setSetting(key, v);
  }
  for (const k of [].concat(body.clear_secret || [])) if (/^[a-z]+_(client|channel)_secret$/.test(k)) setSetting(k, '');
}

function redirectUri(req, id) {
  const base = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  return `${base}/admin/auth/${id}/callback`;
}

const b64url = buf => buf.toString('base64url');

// Step 1: consent URL; state/nonce/PKCE verifier are kept in the session.
// opts.purpose = 'buyer' → a site visitor signs in to /account (same callback URL; the admin route hands it over)
function startUrl(req, id, opts = {}) {
  const p = provider(id);
  if (!p || !p.enabled) return null;
  const state = b64url(crypto.randomBytes(24)), nonce = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(32));
  req.session.oauth = { provider: id, state, nonce, verifier, at: Date.now(), purpose: opts.purpose || 'team', back: opts.back || null, lang: opts.lang || null };
  const q = new URLSearchParams({
    client_id: p.clientId, redirect_uri: redirectUri(req, id), response_type: 'code', scope: p.scope, state, nonce,
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
    ...(opts.purpose === 'buyer' ? (id === 'google' ? { prompt: 'select_account' } : {}) : p.authParams(p, policy())),
  });
  return `${p.authUrl(p)}?${q}`;
}

// Step 2: exchange the code, validate the ID token, return { provider, sub, email, name, picture }.
async function finish(req, id) {
  const p = provider(id);
  const saved = req.session.oauth;
  delete req.session.oauth;
  if (!p || !p.enabled) throw new AuthError('This sign-in method is turned off');
  if (req.query.error) throw new AuthError(/access_denied|cancel/.test(req.query.error) ? `${p.label} sign-in was cancelled` : `${p.label} error: ${req.query.error}`);
  if (!saved || saved.provider !== id || !req.query.state || req.query.state !== saved.state || Date.now() - saved.at > 10 * 60 * 1000) {
    throw new AuthError('Sign-in session expired, please try again');
  }
  const r = await fetch(p.tokenUrl(p), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      code: String(req.query.code || ''), client_id: p.clientId, client_secret: p.clientSecret,
      redirect_uri: redirectUri(req, id), grant_type: 'authorization_code', code_verifier: saved.verifier,
    }),
  });
  const tok = await r.json().catch(() => ({}));
  if (!r.ok || !tok.id_token) {
    console.error(`${p.label} token exchange failed:`, r.status, tok.error, tok.error_description);
    throw new AuthError(`${p.label} sign-in failed` + (tok.error ? ` (${tok.error})` : ''));
  }
  let claims;
  try { claims = JSON.parse(Buffer.from(tok.id_token.split('.')[1] || '', 'base64url').toString('utf8')); } catch { throw new AuthError(`Invalid ${p.label} token`); }
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(p.clientId) || !(claims.exp > Date.now() / 1000) || claims.nonce !== saved.nonce) throw new AuthError(`Invalid ${p.label} token`);
  const who = p.identity(claims, p, tok.id_token);
  const email = String(who.email).toLowerCase().trim();
  return { provider: id, label: p.label, sub: String(who.sub), email, name: who.name || email.split('@')[0], picture: who.picture || null, purpose: saved.purpose || 'team', back: saved.back, lang: saved.lang };
}

// Step 3: find or create the CMS user. Returns { user } or { pending: true }.
function resolveUser(g) {
  const pol = policy();
  const link = db.prepare('SELECT user_id FROM user_identities WHERE provider=? AND sub=?').get(g.provider, g.sub);
  let u = link ? db.prepare('SELECT * FROM users WHERE id=?').get(link.user_id) : db.prepare('SELECT * FROM users WHERE email=?').get(g.email);
  if (u) {
    if (!link) {
      const other = db.prepare('SELECT 1 FROM user_identities WHERE user_id=? AND provider=?').get(u.id, g.provider);
      if (other) throw new AuthError(`This email is linked to a different ${g.label} account`);
      db.prepare('INSERT INTO user_identities (provider, sub, user_id, email) VALUES (?,?,?,?)').run(g.provider, g.sub, u.id, g.email);
    }
    if (!u.photo && g.picture) db.prepare('UPDATE users SET photo=? WHERE id=?').run(g.picture, u.id);
    return u.active ? { user: u } : { pending: true };
  }
  const allowed = pol.emails.includes(g.email) || pol.domains.includes(g.email.split('@')[1]);
  if (pol.signup === 'off' || (pol.signup === 'allowlist' && !allowed)) {
    throw new AuthError(`${g.email} has no access to this CMS. Ask an admin to add you to the team.`);
  }
  const active = allowed ? 1 : 0;
  const id = db.transaction(() => {
    const info = db.prepare('INSERT INTO users (email, name, password_hash, role, photo, active) VALUES (?,?,?,?,?,?)')
      .run(g.email, g.name, '!', pol.defaultRole, g.picture, active);
    db.prepare('INSERT INTO user_identities (provider, sub, user_id, email) VALUES (?,?,?,?)').run(g.provider, g.sub, info.lastInsertRowid, g.email);
    return info.lastInsertRowid;
  })();
  console.log(`${g.label} sign-up: ${g.email} (${active ? 'active' : 'awaiting approval'})`);
  if (!active) try { require('./tg-notify').teamSignup(g.name, g.email, g.label); } catch {}
  return active ? { user: db.prepare('SELECT * FROM users WHERE id=?').get(id) } : { pending: true };
}

module.exports = { PROVIDERS, SIGNUP_MODES, policy, provider, providers, enabledProviders, loginButtons, saveSettings, redirectUri, startUrl, finish, resolveUser, AuthError };
