// Basic / Pro view of the CMS (switch in the top bar and in the account menu).
//   pro   — the full menu, as the person's rights allow
//   basic — short menu for everyday agent work: dashboard, listings, leads, tasks, chats
// The mode only changes what the menus show. It never adds or removes rights: those live in perms.js,
// and every page still opens by its address in both modes.
// The choice is personal (users.ui_mode). Until a person chooses, the role decides: see defaultMode().
const { db } = require('../db');

const MODES = ['basic', 'pro'];
// Rights that open a section of the full menu; someone with none of them works only with listings and leads
const PRO_RIGHTS = ['catalog', 'seo', 'analytics', 'ai', 'marketing', 'crm', 'team', 'settings', 'leads_manage'];
const defaultMode = p => (PRO_RIGHTS.some(k => p && p[k]) ? 'pro' : 'basic');
const modeOf = (user, p) => (user && MODES.includes(user.ui_mode) ? user.ui_mode : defaultMode(p));
const setMode = (uid, mode) => db.prepare('UPDATE users SET ui_mode=? WHERE id=?').run(mode, uid);

// [key, address, icon, label, right] — same shape as NAV in views/v2/admin/_head.ejs
const BASIC_NAV = [
  ['dash', '/admin', 'nav-dash', 'Dashboard'],
  ['listings', '/admin/listings', 'nav-listings', 'Listings', 'listings'],
  ['leads', '/admin/leads', 'nav-crm', 'Leads', 'leads'],
  ['tasks', '/admin/crm/tasks', 'check', 'Tasks', 'leads'],
  ['inbox', '/admin/crm/inbox', 'chat', 'Chats', 'leads'],
];
// Which Basic menu item is lit, when it differs from the page's section
const basicKey = path => (/^\/crm\/tasks(\/|$)/.test(path) ? 'tasks' : /^\/crm\/inbox(\/|$)/.test(path) ? 'inbox' : null);
// Pages of the short view and personal pages: switching to Basic there keeps the person on the page
const inBasic = path => /^\/admin(\/?$|\/?\?|\/(listings|leads|security|support|app)([/?]|$)|\/crm\/(tasks|inbox|deals|agents|notifications)([/?]|$)|\/integrations\/calendar([/?]|$))/.test(path);

module.exports = { MODES, BASIC_NAV, modeOf, setMode, defaultMode, basicKey, inBasic };
