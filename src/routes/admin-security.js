// Admin → Security: change your email and password, two-factor sign-in (Google Authenticator & co.),
// linked Google / LINE / Microsoft accounts. Also the second login step for people with 2FA turned on.
const express = require('express');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const { db, getSettings } = require('../db');
const totp = require('../lib/totp');
const oauth = require('../lib/oauth');

// users: 2FA secret, last used time step (blocks code reuse), backup code hashes
const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
for (const [c, t] of [['totp_secret', 'TEXT'], ['totp_last_step', 'INTEGER'], ['totp_backup', 'TEXT'], ['totp_enabled_at', 'TEXT'], ['password_changed_at', 'TEXT']]) {
  if (!cols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${t}`);
}

const getUser = id => db.prepare('SELECT * FROM users WHERE id=?').get(id);
const hasPassword = u => /^\$2[aby]\$/.test(u.password_hash || '');
const flash = (req, msg) => { req.session.flash = msg; };
const MAX_TRIES = 5;

// Is two-factor required for this user by Admin → Team → Sign-in options?
function twoFactorRequired(u) {
  const r = oauth.policy().require2fa;
  return r === 'all' || (r === 'admins' && u.role === 'admin');
}

// A 6-digit app code or a one-time backup code. Updates the user on success.
function checkSecondFactor(u, code) {
  const c = String(code || '').trim();
  const step = totp.verify(u.totp_secret, c, u.totp_last_step);
  if (step) { db.prepare('UPDATE users SET totp_last_step=? WHERE id=?').run(step, u.id); return 'app'; }
  const hashes = JSON.parse(u.totp_backup || '[]');
  const i = c.length >= 8 ? hashes.indexOf(totp.hashBackup(c)) : -1;
  if (i >= 0) { hashes.splice(i, 1); db.prepare('UPDATE users SET totp_backup=? WHERE id=?').run(JSON.stringify(hashes), u.id); return 'backup'; }
  return null;
}

// Remember the sign-in; an unused invitation link stops working once the person is in.
function markLogin(u) {
  db.prepare(`UPDATE users SET last_login_at=datetime('now'), invite_hash=NULL, invite_expires=NULL WHERE id=?`).run(u.id);
}
// "Keep me signed in" on the login page: 30 days instead of Settings → General → session hours.
const REMEMBER_MS = 30 * 864e5;
function setUser(req, u, remember) {
  req.session.user = { id: u.id, name: u.name, email: u.email, role: u.role };
  if (remember) { req.session.remember = true; req.session.cookie.maxAge = REMEMBER_MS; }
}
const wantsRemember = req => !!(req.loginRemember || (req.body && req.body.remember) || (req.session && req.session.loginRemember));
// Where to go after signing in: the CRM app (/crm) remembers the page that asked for a sign-in.
function afterLogin(req, res) {
  const next = String((req.cookies && req.cookies.gw_next) || '');
  if (next) res.clearCookie('gw_next');
  return /^\/crm(\/|$|\?)/.test(next) && !next.includes('//') ? next : '/admin';
}
function startSession(req, res, u) {
  markLogin(u);
  const remember = wantsRemember(req);
  req.session.regenerate(() => {
    setUser(req, u, remember);
    res.redirect(afterLogin(req, res));
  });
}

// Called after a correct password or Google/LINE/Microsoft sign-in.
function completeLogin(req, res, u) {
  if (!u.totp_secret) return startSession(req, res, u);
  const remember = wantsRemember(req);
  req.session.regenerate(() => {
    req.session.mfa = { uid: u.id, at: Date.now(), tries: 0, remember };
    res.redirect('/admin/login/2fa');
  });
}

// a***@realgoodwin.com — shown on the code screen so people see which account they are finishing.
const maskEmail = u => { const [a, d] = String((u && u.email) || '').split('@'); return d ? `${a.slice(0, 1)}${'•'.repeat(Math.min(5, Math.max(1, a.length - 1)))}@${d}` : ''; };

// ---------- second login step (before the auth guard) ----------
const login = express.Router();
const pending = req => {
  const m = req.session.mfa;
  return m && Date.now() - m.at < 10 * 60 * 1000 ? m : null;
};
login.get('/login/2fa', (req, res) => {
  if (!pending(req)) return res.redirect('/admin/login');
  res.render('admin/login-2fa', { title: 'Two-step sign-in', error: null, email: maskEmail(getUser(pending(req).uid)) });
});
login.post('/login/2fa', (req, res) => {
  const m = pending(req);
  if (!m) { req.session.loginError = 'Sign-in took too long, please start again'; return res.redirect('/admin/login'); }
  const u = getUser(m.uid);
  if (!u || !u.active) return res.redirect('/admin/login');
  const b = req.body || {};
  const code = String(b.backup || '').trim() || String(b.code || '').trim() || [].concat(b.d || []).join(''); // backup code, or the 6 boxes
  const ok = checkSecondFactor(u, code);
  if (!ok) {
    m.tries++;
    if (m.tries >= MAX_TRIES) { delete req.session.mfa; req.session.loginError = 'Too many wrong codes. Sign in again.'; return res.redirect('/admin/login'); }
    return res.status(401).render('admin/login-2fa', { title: 'Two-step sign-in', error: `Wrong code. ${MAX_TRIES - m.tries} attempt(s) left.`, email: maskEmail(u) });
  }
  markLogin(u);
  const msg = ok === 'backup' ? `You used a backup code. Codes left: ${JSON.parse(getUser(u.id).totp_backup || '[]').length}. Create new ones in Security if you are running low.` : null;
  const remember = m.remember;
  req.session.regenerate(() => {
    setUser(req, u, remember);
    if (msg) req.session.flash = msg;
    res.redirect(afterLogin(req, res));
  });
});

// ---------- enforce "2FA required" (after the auth guard) ----------
function enforce(req, res, next) {
  const u = getUser(req.session.user.id);
  if (!u || !u.active) return req.session.destroy(() => res.redirect('/admin/login'));
  req.me = u;
  res.locals.my2fa = !!u.totp_secret;
  if (!u.totp_secret && twoFactorRequired(u) && !/^\/(security|logout)\b/.test(req.path)) return res.redirect('/admin/security?required=1');
  next();
}

// ---------- Security page ----------
const page = express.Router();

// Re-check who is at the keyboard before sensitive changes.
function confirmIdentity(u, b) {
  if (hasPassword(u)) return bcrypt.compareSync(String(b.current_password || ''), u.password_hash) ? null : 'Current password is wrong';
  if (u.totp_secret) return checkSecondFactor(u, b.confirm_code) ? null : 'Code from the app is wrong';
  return null; // signed in with Google/LINE/Microsoft and no password yet
}

page.get('/', async (req, res) => {
  const u = getUser(req.session.user.id);
  let setup = null;
  if (req.session.totpSetup && !u.totp_secret) {
    const secret = req.session.totpSetup;
    const link = totp.uri(secret, u.email, getSettings().company_name || 'CMS');
    setup = { secret: secret.replace(/(.{4})/g, '$1 ').trim(), qr: await QRCode.toString(link, { type: 'svg', margin: 1, width: 200 }) };
  }
  const backup = req.session.newBackupCodes || null;
  delete req.session.newBackupCodes;
  res.render('admin/security', {
    title: 'Security', section: 'security', u, hasPassword: hasPassword(u), setup, backup,
    backupLeft: JSON.parse(u.totp_backup || '[]').length,
    required: twoFactorRequired(u), forced: !u.totp_secret && twoFactorRequired(u),
    identities: db.prepare('SELECT provider, email, created_at FROM user_identities WHERE user_id=? ORDER BY created_at').all(u.id),
    providers: Object.fromEntries(Object.entries(oauth.PROVIDERS).map(([k, p]) => [k, p.label])),
    error: req.session.secError || null,
  });
  delete req.session.secError;
});
const back = (req, res, err, msg) => { if (err) req.session.secError = err; else if (msg) flash(req, msg); res.redirect('/admin/security'); };

page.post('/email', (req, res) => {
  const u = getUser(req.session.user.id);
  const email = String(req.body.email || '').toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return back(req, res, 'Enter a valid email');
  if (email === u.email) return back(req, res, null, 'Email is unchanged');
  const err = confirmIdentity(u, req.body);
  if (err) return back(req, res, err);
  if (db.prepare('SELECT 1 FROM users WHERE email=? AND id<>?').get(email, u.id)) return back(req, res, 'Another team member already uses this email');
  db.prepare('UPDATE users SET email=? WHERE id=?').run(email, u.id);
  req.session.user.email = email;
  back(req, res, null, 'Email changed. Use the new email to sign in with a password.');
});

page.post('/password', (req, res) => {
  const u = getUser(req.session.user.id);
  const p1 = String(req.body.new_password || ''), p2 = String(req.body.new_password2 || '');
  if (p1.length < 8) return back(req, res, 'The new password must be at least 8 characters');
  if (p1 !== p2) return back(req, res, 'The two new passwords do not match');
  const err = confirmIdentity(u, req.body);
  if (err) return back(req, res, err);
  db.prepare(`UPDATE users SET password_hash=?, password_changed_at=datetime('now') WHERE id=?`).run(bcrypt.hashSync(p1, 10), u.id);
  back(req, res, null, hasPassword(u) ? 'Password changed' : 'Password set. You can now also sign in with email and password.');
});

page.post('/2fa/start', (req, res) => {
  const u = getUser(req.session.user.id);
  if (u.totp_secret) return back(req, res, null);
  req.session.totpSetup = totp.newSecret();
  res.redirect('/admin/security#twofa');
});
page.post('/2fa/cancel', (req, res) => { delete req.session.totpSetup; res.redirect('/admin/security'); });
page.post('/2fa/enable', (req, res) => {
  const u = getUser(req.session.user.id);
  const secret = req.session.totpSetup;
  if (!secret || u.totp_secret) return res.redirect('/admin/security');
  const step = totp.verify(secret, req.body.code);
  if (!step) { req.session.secError = 'The code does not match. Check that the time on your phone is set automatically and try the newest code.'; return res.redirect('/admin/security#twofa'); }
  const { codes, hashes } = totp.newBackupCodes();
  db.prepare(`UPDATE users SET totp_secret=?, totp_last_step=?, totp_backup=?, totp_enabled_at=datetime('now') WHERE id=?`).run(secret, step, JSON.stringify(hashes), u.id);
  delete req.session.totpSetup;
  req.session.newBackupCodes = codes;
  back(req, res, null, 'Two-step sign-in is on');
});
page.post('/2fa/backup', (req, res) => {
  const u = getUser(req.session.user.id);
  if (!u.totp_secret) return res.redirect('/admin/security');
  if (!checkSecondFactor(u, req.body.confirm_code)) return back(req, res, 'Code from the app is wrong');
  const { codes, hashes } = totp.newBackupCodes();
  db.prepare('UPDATE users SET totp_backup=? WHERE id=?').run(JSON.stringify(hashes), u.id);
  req.session.newBackupCodes = codes;
  back(req, res, null, 'New backup codes created. The old ones no longer work.');
});
page.post('/2fa/disable', (req, res) => {
  const u = getUser(req.session.user.id);
  if (!u.totp_secret) return res.redirect('/admin/security');
  if (twoFactorRequired(u)) return back(req, res, 'Your company requires two-step sign-in, so it cannot be turned off');
  if (!checkSecondFactor(u, req.body.confirm_code)) return back(req, res, 'Code from the app is wrong');
  db.prepare('UPDATE users SET totp_secret=NULL, totp_last_step=NULL, totp_backup=NULL, totp_enabled_at=NULL WHERE id=?').run(u.id);
  back(req, res, null, 'Two-step sign-in is off');
});

page.post('/unlink', (req, res) => {
  const u = getUser(req.session.user.id);
  const n = db.prepare('SELECT COUNT(*) n FROM user_identities WHERE user_id=?').get(u.id).n;
  if (!hasPassword(u) && n <= 1) return back(req, res, 'Set a password first, otherwise you could not sign in any more');
  db.prepare('DELETE FROM user_identities WHERE user_id=? AND provider=?').run(u.id, String(req.body.provider || ''));
  back(req, res, null, 'Account unlinked');
});

// Admin → Team: reset a member's 2FA when they lost their phone
function resetTwoFactor(userId) {
  db.prepare('UPDATE users SET totp_secret=NULL, totp_last_step=NULL, totp_backup=NULL, totp_enabled_at=NULL WHERE id=?').run(userId);
}

module.exports = { login, page, enforce, completeLogin, resetTwoFactor, twoFactorRequired };
