// Admin → Users: team members, invitations by link, roles & rights (see src/lib/perms.js).
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { db, getSettings } = require('../db');
const { processAvatar, removeImage } = require('../lib/images');
const { toInt } = require('../lib/util');
const oauth = require('../lib/oauth');
const perms = require('../lib/perms');
const security = require('./admin-security');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const INVITE_DAYS = 7;
const flash = (req, msg) => { req.session.flash = msg; };
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const getUser = id => db.prepare('SELECT * FROM users WHERE id=?').get(id);
const validEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
const origin = req => new URL(oauth.redirectUri(req, 'x')).origin;

// New one-time link; only its hash is stored, so the link itself is shown once.
function newInvite(userId, byId, ttl = `+${INVITE_DAYS} days`) {
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare(`UPDATE users SET invite_hash=?, invite_expires=datetime('now', ?), invited_by=? WHERE id=?`).run(hash(token), ttl, byId, userId);
  return token;
}
function inviteMessage(req, u, token) {
  const company = getSettings().company_name || 'our CMS';
  const link = `${origin(req)}/admin/invite/${token}`;
  return { link, text: `Hi ${u.name}! You are invited to ${company} CMS. Open this link to set your password and sign in (valid ${INVITE_DAYS} days): ${link}` };
}
// At least one active administrator must always remain.
function otherActiveAdmins(id) {
  return db.prepare(`SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1 AND id<>?`).get(id).n;
}

// ---------- Accept an invitation (before sign-in) ----------
const invite = express.Router();
function findInvite(token) {
  const u = token && db.prepare('SELECT * FROM users WHERE invite_hash=?').get(hash(token));
  if (!u) return { error: 'This invitation link is not valid any more. It may have been used already or replaced by a newer one. Ask your administrator to send a new link.' };
  if (!u.active) return { error: 'This account is switched off. Ask your administrator.' };
  if (u.invite_expires && u.invite_expires < db.prepare(`SELECT datetime('now') t`).get().t) return { error: 'This invitation link has expired. Ask your administrator to send a new one.' };
  return { u };
}
const renderInvite = (res, data) => res.render('admin/invite', { title: data.u && data.u.last_login_at ? 'New password' : 'Join the team', company: getSettings().company_name || '', error: null, u: null, ...data });
invite.get('/invite/:token', (req, res) => {
  const { u, error } = findInvite(req.params.token);
  renderInvite(res.status(u ? 200 : 410), { u, error, token: req.params.token });
});
invite.post('/invite/:token', (req, res) => {
  const { u, error } = findInvite(req.params.token);
  if (!u) return renderInvite(res.status(410), { error });
  const name = String(req.body.name || '').trim() || u.name;
  const pw = String(req.body.password || '');
  if (pw.length < 8) return renderInvite(res.status(400), { u: { ...u, name }, token: req.params.token, error: 'The password needs at least 8 characters.' });
  if (pw !== String(req.body.password2 || '')) return renderInvite(res.status(400), { u: { ...u, name }, token: req.params.token, error: 'The two passwords are different.' });
  db.prepare(`UPDATE users SET name=?, password_hash=?, password_changed_at=datetime('now'), invite_hash=NULL, invite_expires=NULL WHERE id=?`).run(name, bcrypt.hashSync(pw, 10), u.id);
  security.completeLogin(req, res, getUser(u.id));
});

// ---------- Forgot password (login page) ----------
// Emails a one-hour link to the same "set your password" page as invitations. Needs SMTP
// (Buyers → Channels → Email). Always answers the same way, so nobody can test which emails exist.
const RESET_TTL = '+1 hour';
const resetHits = new Map(); // ip -> [times]
function resetLimited(ip) {
  const now = Date.now(), list = (resetHits.get(ip) || []).filter(t => now - t < 15 * 60e3);
  list.push(now); resetHits.set(ip, list);
  if (resetHits.size > 5000) resetHits.clear();
  return list.length > 5;
}
const mailReady = () => { const s = getSettings(); return !!(s.smtp_host && s.smtp_from); };
invite.get('/login/forgot', (req, res) => {
  res.render('v2/admin/login-forgot', { title: 'Reset password', canMail: mailReady(), sent: false, email: String(req.query.email || ''), error: null });
});
invite.post('/login/forgot', (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const view = extra => res.render('v2/admin/login-forgot', { title: 'Reset password', canMail: mailReady(), email, error: null, sent: false, ...extra });
  if (!mailReady()) return view({});
  if (!validEmail(email)) return view({ error: 'Enter the email you use to sign in.' });
  if (resetLimited(req.ip)) return view({ error: 'Too many requests. Wait 15 minutes and try again.' });
  const u = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email);
  if (u) {
    try {
      const token = newInvite(u.id, u.invited_by || null, RESET_TTL);
      const link = `${origin(req)}/admin/invite/${token}`;
      const company = getSettings().company_name || 'CMS';
      const { transport, from } = require('../lib/alerts').mailer();
      // not awaited: the answer takes the same time whether the email exists or not
      transport.sendMail({
        from, to: u.email, subject: `Reset your ${company} CMS password`,
        text: `Hi ${u.name},\n\nSomeone (hopefully you) asked to reset the password for ${u.email}.\nOpen this link within 1 hour to choose a new password:\n${link}\n\nIf it wasn't you, ignore this email: your password stays the same.`,
        html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:520px"><p>Hi ${escHtml(u.name)},</p><p>Someone (hopefully you) asked to reset the password for <b>${escHtml(u.email)}</b>.</p><p><a href="${escHtml(link)}" style="display:inline-block;background:#111;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Choose a new password</a></p><p style="color:#777;font-size:13px">The link works for 1 hour. If it wasn't you, ignore this email: your password stays the same.</p></div>`,
      }).catch(e => console.error('password reset email failed:', e.message));
    } catch (e) { console.error('password reset email failed:', e.message); }
  }
  view({ sent: true });
});
const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Users ----------
const router = express.Router();
router.use(/^\/users\b/, perms.need('team'));

function status(u) {
  if (!u.active && u.providers && !u.last_login_at && u.password_hash === '!') return 'pending';
  if (!u.active) return 'off';
  if (u.invite_hash && !u.last_login_at) return 'invited';
  return 'active';
}
router.get('/users', (req, res) => {
  const roles = perms.roles();
  const rows = db.prepare(`SELECT u.*, (SELECT group_concat(provider, ', ') FROM user_identities i WHERE i.user_id=u.id) AS providers,
    (SELECT COUNT(*) FROM listings l WHERE l.agent_id=u.id) AS n_listings, (SELECT COUNT(*) FROM leads ld WHERE ld.assigned_to=u.id) AS n_leads
    FROM users u ORDER BY u.active DESC, u.name`).all().map(u => ({ ...u, status: status(u) }));
  const edit = req.query.edit ? rows.find(u => u.id === toInt(req.query.edit)) || null : null;
  const invited = req.session.invited || null; delete req.session.invited;
  const counts = Object.fromEntries(roles.map(r => [r.slug, rows.filter(u => u.role === r.slug && u.active).length]));
  res.render('admin/users', { title: 'Users', rows, edit, roles, counts, invited, adding: req.query.new === '1', inviteDays: INVITE_DAYS });
});

// Invite: the person gets a link, sets their own password (or uses Google/LINE/Microsoft with that email).
router.post('/users/invite', (req, res) => {
  const b = req.body;
  const email = String(b.email || '').toLowerCase().trim(), name = String(b.name || '').trim();
  if (!name || !validEmail(email)) { flash(req, 'Enter a name and a valid email.'); return res.redirect('/admin/users?new=1'); }
  if (!perms.role(b.role)) { flash(req, 'Choose a role.'); return res.redirect('/admin/users?new=1'); }
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) { flash(req, 'Someone with this email is already in Users.'); return res.redirect('/admin/users'); }
  const id = db.prepare(`INSERT INTO users (email, name, password_hash, role, phone, active) VALUES (?,?,?,?,?,1)`).run(email, name, '!', b.role, b.phone || null).lastInsertRowid;
  const u = getUser(id);
  req.session.invited = { id, name, email, phone: u.phone, ...inviteMessage(req, u, newInvite(id, req.me.id)) };
  res.redirect('/admin/users');
});
router.post('/users/:id/invite', (req, res) => {
  const u = getUser(req.params.id);
  if (!u) return res.redirect('/admin/users');
  req.session.invited = { id: u.id, name: u.name, email: u.email, phone: u.phone, again: true, ...inviteMessage(req, u, newInvite(u.id, req.me.id)) };
  res.redirect('/admin/users');
});

router.post('/users/save', upload.single('photo'), async (req, res) => {
  const b = req.body, id = toInt(b.id);
  const cur = id ? getUser(id) : null;
  if (id && !cur) return res.redirect('/admin/users');
  const v = { name: String(b.name || '').trim(), email: String(b.email || '').toLowerCase().trim(), role: perms.role(b.role) ? b.role : (cur?.role || 'agent'),
    phone: b.phone || null, whatsapp: b.whatsapp || null, line_id: b.line_id || null, languages: b.languages || null, active: b.active ? 1 : 0,
    title_en: b.title_en || null, title_ru: b.title_ru || null, bio_en: b.bio_en || null, bio_ru: b.bio_ru || null, public_profile: b.public_profile ? 1 : 0 };
  const back = () => res.redirect('/admin/users' + (id ? '?edit=' + id : '?new=1'));
  if (!v.name || !validEmail(v.email)) { flash(req, 'Enter a name and a valid email.'); return back(); }
  // Never lock the agency out: keep at least one active administrator.
  if (cur && cur.role === 'admin' && cur.active && (v.role !== 'admin' || !v.active) && !otherActiveAdmins(cur.id)) {
    flash(req, 'This is the only active administrator. Make someone else an administrator first.'); return back();
  }
  if (req.file) {
    try { v.photo = await processAvatar(req.file.buffer); } catch { flash(req, 'Could not read this photo. Use a JPG, PNG or WebP file.'); return back(); }
  } else if (cur && b.photo_remove) v.photo = null;
  if (b.password) {
    if (String(b.password).length < 8) { flash(req, 'The password needs at least 8 characters.'); return back(); }
    v.password_hash = bcrypt.hashSync(b.password, 10);
  }
  if (id && b.reset_2fa) security.resetTwoFactor(id);
  try {
    if (id) db.prepare(`UPDATE users SET ${Object.keys(v).map(k => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...v, id });
    else {
      if (!v.password_hash) { flash(req, 'Set a password, or use “Invite by link” so the person sets it.'); return back(); }
      db.prepare(`INSERT INTO users (${Object.keys(v).join(',')}) VALUES (${Object.keys(v).map(k => '@' + k).join(',')})`).run(v);
    }
    if (cur && cur.photo && 'photo' in v) removeImage(cur.photo);
    flash(req, 'Saved');
  } catch (e) { flash(req, /UNIQUE/.test(e.message) ? 'Someone with this email is already in Users.' : 'Error: ' + e.message); return back(); }
  res.redirect('/admin/users');
});

// Remove a person: their listings and leads go to whoever you choose.
router.post('/users/:id/delete', (req, res) => {
  const u = getUser(req.params.id);
  if (!u) return res.redirect('/admin/users');
  if (u.id === req.me.id) { flash(req, 'You can\'t remove yourself.'); return res.redirect('/admin/users?edit=' + u.id); }
  if (u.role === 'admin' && u.active && !otherActiveAdmins(u.id)) { flash(req, 'This is the only active administrator.'); return res.redirect('/admin/users?edit=' + u.id); }
  const to = toInt(req.body.transfer_to) || null;
  if (to && (to === u.id || !getUser(to))) { flash(req, 'Choose who gets the listings and leads.'); return res.redirect('/admin/users?edit=' + u.id); }
  db.transaction(() => {
    db.prepare('UPDATE listings SET agent_id=? WHERE agent_id=?').run(to, u.id);
    db.prepare('UPDATE leads SET assigned_to=? WHERE assigned_to=?').run(to, u.id);
    for (const t of ['user_identities']) db.prepare(`DELETE FROM ${t} WHERE user_id=?`).run(u.id);
    db.prepare('UPDATE users SET invited_by=NULL WHERE invited_by=?').run(u.id);
    db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  })();
  flash(req, `${u.name} removed.` + (to ? ` Listings and leads moved to ${getUser(to).name}.` : ''));
  res.redirect('/admin/users');
});

// ---------- Roles & rights ----------
router.get('/users/roles', (req, res) => {
  const roles = perms.roles();
  const counts = Object.fromEntries(db.prepare('SELECT role, COUNT(*) n FROM users GROUP BY role').all().map(r => [r.role, r.n]));
  const edit = req.query.edit === 'new' ? { slug: '', name: '', description: '', perms: perms.normalize({ listings: 'view', leads: 'own', publish: true }) } : (req.query.edit ? perms.role(req.query.edit) : null);
  res.render('admin/roles', { title: 'Roles & rights', roles, counts, edit, SCOPES: perms.SCOPES, FLAGS: perms.FLAGS });
});
router.post('/users/roles/save', (req, res) => {
  const b = req.body;
  const name = String(b.name || '').trim();
  if (!name) { flash(req, 'Give the role a name.'); return res.redirect('/admin/users/roles?edit=' + (b.slug || 'new')); }
  const slug = perms.saveRole({ slug: b.slug || '', name, description: String(b.description || '').trim(), perms: perms.fromBody(b) });
  flash(req, b.slug === 'admin' ? 'Saved. Administrators always have every right.' : 'Role saved. It applies to everyone with this role straight away.');
  res.redirect('/admin/users/roles?edit=' + slug);
});
router.post('/users/roles/:slug/delete', (req, res) => {
  const r = perms.role(req.params.slug);
  if (!r || r.builtin) { flash(req, 'Built-in roles can be changed but not deleted.'); return res.redirect('/admin/users/roles'); }
  const n = db.prepare('SELECT COUNT(*) n FROM users WHERE role=?').get(r.slug).n;
  if (n) { flash(req, `${n} person(s) still have this role. Give them another role first.`); return res.redirect('/admin/users/roles?edit=' + r.slug); }
  db.prepare('DELETE FROM roles WHERE slug=?').run(r.slug);
  flash(req, 'Role deleted');
  res.redirect('/admin/users/roles');
});

module.exports = { invite, router };
