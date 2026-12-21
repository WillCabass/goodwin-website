// "Sign in with Google" for the CMS (OAuth 2.0 / OpenID Connect, authorization code + PKCE).
// No extra dependencies: uses the built-in fetch and crypto.
//
// Configuration (environment variables win over Admin → Team → Google sign-in):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
//   GOOGLE_ALLOWED_DOMAINS  comma-separated, e.g. "realgoodwin.com,goodwin.properties"
//   GOOGLE_ALLOWED_EMAILS   comma-separated, e.g. "owner@gmail.com"
//   GOOGLE_SIGNUP           off | allowlist | approval   (see SIGNUP_MODES)
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

const SIGNUP_MODES = {
  off: 'Only existing team members (matched by email) can sign in with Google',
  allowlist: 'Existing members + anyone from the allowed emails/domains (new accounts are created automatically)',
  approval: 'Anyone with a Google account can request access; new accounts wait for an admin to activate them (allowed emails/domains are activated at once)',
};

// key in settings table → env var
const FIELDS = {
  google_client_id: 'GOOGLE_CLIENT_ID',
  google_client_secret: 'GOOGLE_CLIENT_SECRET',
  google_allowed_domains: 'GOOGLE_ALLOWED_DOMAINS',
  google_allowed_emails: 'GOOGLE_ALLOWED_EMAILS',
  google_signup: 'GOOGLE_SIGNUP',
  google_default_role: 'GOOGLE_DEFAULT_ROLE',
};

// users.google_sub links a CMS account to a Google account
const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!cols.includes('google_sub')) db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL');

const list = v => String(v || '').split(/[\s,;]+/).map(s => s.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);

function config() {
  const s = getSettings();
  const c = {}, fromEnv = {};
  for (const [key, env] of Object.entries(FIELDS)) {
    fromEnv[key] = !!process.env[env];
    c[key] = process.env[env] || s[key] || '';
  }
  return {
    clientId: c.google_client_id.trim(),
    clientSecret: c.google_client_secret.trim(),
    domains: list(c.google_allowed_domains),
    emails: list(c.google_allowed_emails),
    signup: SIGNUP_MODES[c.google_signup] ? c.google_signup : 'allowlist',
    defaultRole: c.google_default_role === 'admin' ? 'admin' : 'agent',
    raw: c, fromEnv,
  };
}
const enabled = () => { const c = config(); return !!(c.clientId && c.clientSecret); };

function saveSettings(body) {
  for (const key of Object.keys(FIELDS)) {
    if (!(key in body) || process.env[FIELDS[key]]) continue;
    let v = String(body[key] ?? '').trim();
    if (key === 'google_client_secret' && !v) continue; // empty = keep the stored secret
    setSetting(key, v);
  }
  if (body.google_client_secret_clear) setSetting('google_client_secret', '');
}

function redirectUri(req) {
  const base = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  return base + '/admin/auth/google/callback';
}

const b64url = buf => buf.toString('base64url');

// Step 1: build the Google consent URL and remember state/nonce/PKCE verifier in the session.
function startUrl(req) {
  const c = config();
  const state = b64url(crypto.randomBytes(24));
  const nonce = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(32));
  req.session.googleAuth = { state, nonce, verifier, at: Date.now() };
  const q = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: 'openid email profile',
    state, nonce,
    code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  // Hint Google to show only the company workspace when exactly one domain is allowed
  if (c.domains.length === 1) q.set('hd', c.domains[0]);
  return `${AUTH_URL}?${q}`;
}

class AuthError extends Error {}

// Step 2: exchange the code for tokens and return verified identity claims.
async function finish(req) {
  const c = config();
  const saved = req.session.googleAuth;
  delete req.session.googleAuth;
  if (req.query.error) throw new AuthError(req.query.error === 'access_denied' ? 'Google sign-in was cancelled' : 'Google error: ' + req.query.error);
  if (!saved || !req.query.state || req.query.state !== saved.state || Date.now() - saved.at > 10 * 60 * 1000) {
    throw new AuthError('Sign-in session expired, please try again');
  }
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(req.query.code || ''),
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: redirectUri(req),
      grant_type: 'authorization_code',
      code_verifier: saved.verifier,
    }),
  });
  const tok = await r.json().catch(() => ({}));
  if (!r.ok || !tok.id_token) {
    console.error('Google token exchange failed:', r.status, tok.error, tok.error_description);
    throw new AuthError('Google sign-in failed' + (tok.error ? ` (${tok.error})` : ''));
  }
  // The ID token comes straight from Google's token endpoint over TLS, authenticated with our
  // client secret, so per OpenID Connect Core §3.1.3.7 the TLS check replaces signature checking.
  // We still validate the claims.
  const claims = JSON.parse(Buffer.from(tok.id_token.split('.')[1] || '', 'base64url').toString('utf8'));
  const now = Date.now() / 1000;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ISSUERS.includes(claims.iss) || !aud.includes(c.clientId) || !(claims.exp > now) || claims.nonce !== saved.nonce) {
    throw new AuthError('Invalid Google token');
  }
  if (!claims.email || !(claims.email_verified === true || claims.email_verified === 'true')) {
    throw new AuthError('Your Google email is not verified');
  }
  return { sub: String(claims.sub), email: String(claims.email).toLowerCase(), name: claims.name || claims.email.split('@')[0], picture: claims.picture || null, hd: claims.hd || null };
}

function isAllowed(c, email) {
  const domain = email.split('@')[1];
  return c.emails.includes(email) || c.domains.includes(domain);
}

// Step 3: find or create the CMS user. Returns { user } or { pending: true }.
function resolveUser(g) {
  const c = config();
  let u = db.prepare('SELECT * FROM users WHERE google_sub=?').get(g.sub)
       || db.prepare('SELECT * FROM users WHERE email=?').get(g.email);
  if (u) {
    if (u.google_sub && u.google_sub !== g.sub) throw new AuthError('This email is linked to a different Google account');
    if (!u.google_sub) db.prepare('UPDATE users SET google_sub=? WHERE id=?').run(g.sub, u.id);
    if (!u.photo && g.picture) db.prepare('UPDATE users SET photo=? WHERE id=?').run(g.picture, u.id);
    if (!u.active) return { pending: true };
    return { user: u };
  }
  const allowed = isAllowed(c, g.email);
  if (c.signup === 'off' || (c.signup === 'allowlist' && !allowed)) {
    throw new AuthError(`${g.email} has no access to this CMS. Ask an admin to add you to the team.`);
  }
  const active = allowed ? 1 : 0;
  const info = db.prepare(`INSERT INTO users (email, name, password_hash, role, photo, active, google_sub) VALUES (?,?,?,?,?,?,?)`)
    .run(g.email, g.name, '!', c.defaultRole, g.picture, active, g.sub);
  console.log(`Google sign-up: ${g.email} (${active ? 'active' : 'awaiting approval'})`);
  if (!active) return { pending: true };
  return { user: db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid) };
}

module.exports = { SIGNUP_MODES, config, enabled, saveSettings, redirectUri, startUrl, finish, resolveUser, AuthError };
