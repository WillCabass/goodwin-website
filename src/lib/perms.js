// Roles and access rights for CMS users (Admin → Users → Roles & rights).
// users.role holds a role slug. Built-in roles can be edited (except "admin", which always has every
// right); agencies can add their own roles. A role's rights:
//   listings: all | view (sees all, edits own) | own (sees and edits only own) | none
//   publish:  may set listings to Published (otherwise new/edited listings stay drafts for review)
//   leads:    all | own (only leads assigned to them) | none
//   leads_manage: assign leads to others, delete, re-send, export CSV
//   catalog:  projects and areas
//   seo, analytics, ai, marketing, crm (CRM integrations & agent links), team (users, roles, sign-in), settings (site settings)
const { db } = require('../db');

const SCOPES = {
  listings: { all: 'All listings', view: 'Sees all, edits only own', own: 'Only own listings', none: 'No access' },
  leads: { all: 'All leads', own: 'Only leads assigned to them', none: 'No access' },
};
const FLAGS = {
  publish: ['Publish listings', 'Without it new and edited listings stay drafts until someone with this right publishes them.'],
  leads_manage: ['Manage leads', 'Assign leads to other people, delete leads, export to Excel/CSV.'],
  catalog: ['Projects & areas', 'Create and edit buildings/projects and districts with their texts.'],
  seo: ['SEO', 'Page titles, redirects, Google Search Console.'],
  analytics: ['Analytics', 'Google Analytics, Meta Pixel, Yandex and other counters.'],
  ai: ['AI settings', 'Claude key, chat bots, MCP, bulk AI texts. AI buttons in forms work for everyone.'],
  marketing: ['Auto posting', 'Autoposting to Telegram, Facebook, Instagram, LINE; ad and portal feeds.'],
  crm: ['CRM integrations', 'Kommo, webhooks, API tokens, agent links and lead distribution.'],
  team: ['Users & roles', 'Invite people, change roles and rights, sign-in options.'],
  settings: ['Site settings', 'Company details, contacts, lead routing, general settings, setup checklist.'],
};
const FULL = { listings: 'all', leads: 'all', ...Object.fromEntries(Object.keys(FLAGS).map(k => [k, true])) };

const BUILTIN = [
  { slug: 'admin', name: 'Administrator', description: 'Everything, including users, roles and site settings. Give it to the owner and one deputy.', perms: FULL },
  { slug: 'manager', name: 'Sales manager', description: 'Runs the team day to day: all listings and leads, publishes listings, assigns leads, projects and areas.',
    perms: { listings: 'all', publish: true, leads: 'all', leads_manage: true, catalog: true, ai: false } },
  { slug: 'agent', name: 'Agent', description: 'Works with own clients: sees all listings to answer buyers, edits only own listings, sees only leads assigned to them.',
    perms: { listings: 'view', publish: true, leads: 'own' } },
  { slug: 'marketer', name: 'Marketer', description: 'SEO, analytics and ads: sees all listings and leads (to judge campaigns), cannot delete or reassign.',
    perms: { listings: 'all', leads: 'all', seo: true, analytics: true, ai: true, catalog: true, marketing: true } },
];

db.exec(`CREATE TABLE IF NOT EXISTS roles (
  slug TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, perms TEXT NOT NULL DEFAULT '{}',
  builtin INTEGER NOT NULL DEFAULT 0, sort INTEGER DEFAULT 100, created_at TEXT DEFAULT (datetime('now'))
)`);
const ins = db.prepare('INSERT OR IGNORE INTO roles (slug, name, description, perms, builtin, sort) VALUES (?,?,?,?,1,?)');
BUILTIN.forEach((r, i) => ins.run(r.slug, r.name, r.description, JSON.stringify(r.perms), i));

// users: invitation + last sign-in
const ucols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
for (const [c, t] of [['invite_hash', 'TEXT'], ['invite_expires', 'TEXT'], ['invited_by', 'INTEGER'], ['last_login_at', 'TEXT']]) {
  if (!ucols.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} ${t}`);
}

function normalize(p = {}) {
  const out = {};
  out.listings = SCOPES.listings[p.listings] ? p.listings : 'none';
  out.leads = SCOPES.leads[p.leads] ? p.leads : 'none';
  for (const k of Object.keys(FLAGS)) out[k] = !!p[k];
  return out;
}
function roles() {
  return db.prepare('SELECT * FROM roles ORDER BY sort, name').all().map(r => ({ ...r, perms: r.slug === 'admin' ? { ...FULL } : normalize(JSON.parse(r.perms || '{}')) }));
}
function role(slug) {
  const r = db.prepare('SELECT * FROM roles WHERE slug=?').get(slug);
  if (!r) return null;
  return { ...r, perms: r.slug === 'admin' ? { ...FULL } : normalize(JSON.parse(r.perms || '{}')) };
}
// Rights of a user (unknown role = no rights at all)
function of(user) {
  if (!user) return normalize();
  return (role(user.role) || { perms: normalize() }).perms;
}

// Form body → rights
function fromBody(b) {
  const p = { listings: b.listings, leads: b.leads };
  for (const k of Object.keys(FLAGS)) p[k] = !!b['p_' + k];
  return normalize(p);
}
function saveRole({ slug, name, description, perms }) {
  if (slug === 'admin') { db.prepare('UPDATE roles SET name=?, description=? WHERE slug=?').run(name, description, slug); return slug; }
  const exists = slug && db.prepare('SELECT 1 FROM roles WHERE slug=?').get(slug);
  if (exists) {
    db.prepare('UPDATE roles SET name=?, description=?, perms=? WHERE slug=?').run(name, description, JSON.stringify(perms), slug);
    return slug;
  }
  let base = String(name || 'role').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'role', s = base, n = 1;
  while (db.prepare('SELECT 1 FROM roles WHERE slug=?').get(s)) s = `${base}-${++n}`;
  db.prepare('INSERT INTO roles (slug, name, description, perms, builtin, sort) VALUES (?,?,?,?,0,100)').run(s, name, description, JSON.stringify(perms));
  return s;
}

// Express helpers
const need = flag => (req, res, next) => (req.perms && req.perms[flag]) ? next() : deny(req, res);
const needScope = (area, ...allowed) => (req, res, next) => (req.perms && allowed.includes(req.perms[area])) ? next() : deny(req, res);
function deny(req, res) {
  if (req.get('accept')?.includes('application/json') || req.xhr) return res.status(403).json({ ok: false, error: 'No access' });
  res.status(403);
  if (req.method === 'GET') return res.render('admin/no-access', { title: 'No access', section: '' });
  req.session.flash = 'You don\'t have the right to do that. Ask an administrator.';
  res.redirect(req.get('referer') || '/admin');
}

// Can this user change this listing?
function canEditListing(perms, user, l) {
  if (perms.listings === 'all') return true;
  if (perms.listings === 'view' || perms.listings === 'own') return !!l && l.agent_id === user.id;
  return false;
}
function canSeeListing(perms, user, l) {
  if (perms.listings === 'all' || perms.listings === 'view') return true;
  return perms.listings === 'own' && !!l && l.agent_id === user.id;
}
function canSeeLead(perms, user, ld) {
  if (perms.leads === 'all') return true;
  return perms.leads === 'own' && !!ld && ld.assigned_to === user.id;
}

module.exports = { SCOPES, FLAGS, FULL, BUILTIN, roles, role, of, fromBody, saveRole, normalize, need, needScope, deny, canEditListing, canSeeListing, canSeeLead };
