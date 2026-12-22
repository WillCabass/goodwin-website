// The CMS menu in one place: left sidebar (groups), top bar (sections of the open group) and the tab
// strips of the CRM pages. Six groups on purpose: a new section goes INTO a group, not next to it.
//
// Item: [key, href, label, allowed(perms), extra path prefixes that belong to it]
// The person sees only what the role allows; a group with one visible section opens it directly and takes
// its name (an agent sees "Integrations" instead of "Settings").
const has = flag => p => !!p[flag] && p[flag] !== 'none';
const allLeads = p => p.leads === 'all';
const leads = p => p.leads === 'all' || p.leads === 'own';
const reports = p => leads(p) && (allLeads(p) || !!p.crm);

const GROUPS = [
  { key: 'dash', label: 'Dashboard', icon: 'nav-dash', items: [['dash', '/admin', 'Dashboard', () => true, ['/admin/dashboard']]] },
  { key: 'listings', label: 'Listings', icon: 'nav-listings', items: [
    ['listings', '/admin/listings', 'Listings', has('listings'), ['/admin/sync']],
    ['projects', '/admin/projects', 'Projects', has('catalog')],
    ['areas', '/admin/areas', 'Areas', has('catalog')]] },
  { key: 'leads', label: 'CRM', icon: 'nav-crm', items: [
    ['pipeline', '/crm', 'Pipeline', leads, ['/admin/leads/']],
    ['reports', p => (reports(p) ? '/admin/crm/report' : '/admin/crm/deals'), 'Reports', leads, ['/admin/crm/report', '/admin/crm/deals', '/admin/leads']],
    ['buyers', '/admin/buyers', 'Buyers', allLeads],
    ['crmset', p => crmSettings(p)[0][1], 'CRM settings', leads, ['/admin/crm']]] },
  { key: 'marketing', label: 'Marketing', icon: 'nav-marketing', items: [
    ['marketing', '/admin/marketing', 'Posts & feeds', has('marketing')],
    ['seo', '/admin/seo', 'SEO', has('seo')],
    ['analytics', '/admin/analytics', 'Analytics', has('analytics')]] },
  { key: 'ai', label: 'AI', icon: 'nav-ai', items: [['ai', '/admin/ai', 'AI', has('ai')]] },
  { key: 'settings', label: 'Settings', icon: 'nav-settings', items: [
    ['settings', '/admin/settings', 'General', has('settings'), ['/admin/setup']],
    ['team', '/admin/users', 'Users', has('team')],
    ['integrations', '/admin/integrations', 'Integrations', () => true],
    ['languages', '/admin/languages', 'Languages', has('settings')]] },
];

// Tab strips: [key, href, label]
const crmReports = p => [
  reports(p) && ['report', '/admin/crm/report', 'Sources & quality'],
  ['deals', '/admin/crm/deals', 'Deals'],
  ['leads', '/admin/leads', 'All leads'],
].filter(Boolean);
const crmSettings = p => [
  p.crm && ['integrations', '/admin/crm/integrations', 'Integrations'],
  p.crm && ['channels', '/crm/channels', 'Channels'],
  ['telegram', '/admin/crm/telegram', 'Telegram alerts'],
  p.crm && ['sequences', '/admin/crm/sequences', 'Follow-up plans'],
  reports(p) && ['agents', '/admin/crm/agents', 'Agents & links'],
  ['tags', '/crm/tags', 'Tags'],
].filter(Boolean);
const crmTabs = (p, tab) => [crmReports(p), crmSettings(p)].find(t => t.some(x => x[0] === tab)) || [];

const under = (path, prefix) => path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : prefix + '/');

function menu(perms, path = '') {
  path = path.replace(/(.)\/+$/, '$1');
  const groups = GROUPS.map(g => ({ ...g, items: g.items.filter(i => i[3](perms)).map(([key, href, label, , extra = []]) => {
    href = typeof href === 'function' ? href(perms) : href;
    return { key, href, label, prefixes: [href, ...extra] };
  }) })).filter(g => g.items.length);
  // the longest matching prefix wins: /admin is the start of every address
  let best = null;
  for (const g of groups) for (const i of g.items) for (const pre of i.prefixes) {
    if ((pre === '/admin' ? path === pre : under(path, pre)) && (!best || pre.length > best.len)) best = { g, i, len: pre.length };
  }
  for (const g of groups) {
    g.on = !!best && best.g === g;
    g.href = g.items[0].href;
    if (g.items.length === 1 && g.key === 'settings') g.label = g.items[0].label;
    for (const i of g.items) i.on = !!best && best.i === i;
  }
  return { groups, open: best ? best.g : null };
}

// every section the person can open, for the ⌘K search: [label, href]
const pages = perms => menu(perms).groups.flatMap(g => g.items.map(i => [i.label === 'General' ? 'Settings' : i.label, i.href]))
  .concat(leads(perms) ? [...crmReports(perms), ...crmSettings(perms)].map(([, href, label]) => ['CRM · ' + label, href]) : []);

module.exports = { menu, pages, crmTabs };
