// The CMS menu (src/lib/admin-nav.js): six groups, follows the rights, every link opens, old addresses redirect.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client } = require('./helpers');
const { menu, pages, crmTabs } = require('../src/lib/admin-nav');

const FULL = { listings: 'all', leads: 'all', publish: true, catalog: true, seo: true, analytics: true, ai: true, marketing: true, crm: true, team: true, settings: true };
const AGENT = { listings: 'view', leads: 'own', publish: true };
const open = (perms, path) => { const m = menu(perms, path); return m.open && [m.open.key, m.open.items.find(i => i.on).key].join('/'); };

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });

test('six groups; the current page highlights its group and section', () => {
  assert.deepEqual(menu(FULL).groups.map(g => g.key), ['dash', 'listings', 'leads', 'marketing', 'ai', 'settings']);
  for (const [path, want] of Object.entries({
    '/admin': 'dash/dash', '/admin/': 'dash/dash', '/admin/dashboard/spend': 'dash/dash', '/admin/listings/12': 'listings/listings', '/admin/sync': 'listings/listings',
    '/admin/areas': 'listings/areas', '/admin/leads': 'leads/reports', '/admin/leads/5': 'leads/pipeline', '/admin/crm/deals': 'leads/reports',
    '/admin/crm/telegram': 'leads/crmset', '/admin/buyers': 'leads/buyers', '/admin/seo/gsc': 'marketing/seo', '/admin/ai/chats': 'ai/ai',
    '/admin/users/roles': 'settings/team', '/admin/languages': 'settings/languages', '/admin/security': null })) assert.equal(open(FULL, path), want, path);
});

test('an agent sees only allowed sections', () => {
  const g = menu(AGENT).groups;
  assert.deepEqual(g.map(x => x.key), ['dash', 'listings', 'leads', 'settings']);
  assert.equal(g[3].label, 'Integrations');
  assert.deepEqual(g[2].items.map(i => i.href), ['/crm', '/admin/crm/deals', '/admin/crm/telegram']);
  assert.deepEqual(crmTabs(AGENT, 'tags').map(t => t[0]), ['telegram', 'tags']);
  assert.ok(!menu({ listings: 'view', leads: 'none' }).groups.some(x => x.key === 'leads'));
});

test('every link of the menu opens', async () => {
  const c = new Client(srv.base); await c.login();
  for (const [label, href] of pages(FULL)) assert.equal((await c.get(href)).status, 200, label + ' ' + href);
  const html = await (await c.get('/admin/seo/yandex')).text();
  assert.equal((html.match(/<a [^>]*data-k="/g) || []).length, 6);
  assert.match(html, /data-s="seo" class="on"/);
});

test('screens that moved to the CRM redirect with their filters', async () => {
  const c = new Client(srv.base); await c.login();
  for (const [from, to] of [['/admin/crm/tasks?when=done', '/crm/tasks?when=done'], ['/admin/crm/inbox?c=telegram:5', '/crm/chats?c=telegram%3A5']]) {
    const r = await c.get(from); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), to);
  }
  const r = await c.post('/admin/crm/inbox/settings', { form: { inbox_on: '1', inbox_autoreply_en: 'Hello there' } });
  assert.equal(r.headers.get('location'), '/crm/channels#inbox');
  assert.match(await (await c.get('/crm/channels')).text(), /value="Hello there"/);
});

test('a role without leads gets a plain "no access" page in the CRM', async () => {
  const c = new Client(srv.base); await c.login();
  await c.post('/admin/users/roles/save', { form: { name: 'Texts only', p_listings: 'all', p_leads: 'none' } });
  const html = await (await c.get('/admin/users/roles')).text();
  const slug = (html.match(/texts-only/) || [])[0]; assert.ok(slug, 'role created');
  await c.post('/admin/users/save', { form: { name: 'Tex', email: 'tex@goodwin.local', password: 'texpass2026', role: slug, active: '1' } });
  const t = new Client(srv.base); await t.login('tex@goodwin.local', 'texpass2026');
  assert.equal((await t.get('/crm')).status, 403);
  assert.doesNotMatch(await (await t.get('/admin')).text(), /data-k="leads"/);
});
