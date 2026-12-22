// Basic / Pro view of the CMS (src/lib/admin-mode.js): short or full menu per person, rights unchanged.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { startServer, Client, ADMIN } = require('./helpers');

let srv, admin, agent;
const menu = html => [...html.match(/<aside class="sb"[\s\S]*?<\/aside>/)[0].matchAll(/data-k="(\w+)" class="([^"]*)"/g)].map(m => ({ k: m[1], on: /\bon\b/.test(m[2]) }));
const keys = html => menu(html).map(m => m.k);
const lit = html => menu(html).filter(m => m.on).map(m => m.k);
const BASIC = ['dash', 'listings', 'leads', 'tasks', 'inbox'];
const page = async (c, url) => { const r = await c.get(url); assert.equal(r.status, 200, url); return r.text(); };

before(async () => {
  srv = await startServer();
  const db = new Database(path.join(srv.dataDir, require('fs').readdirSync(srv.dataDir).find(f => /\.(db|sqlite)$/.test(f))));
  db.prepare("INSERT INTO users (email, name, role, password_hash, active) VALUES ('agent@test.local', 'Test Agent', 'agent', ?, 1)").run(bcrypt.hashSync('agent-pass-1', 4));
  db.close();
  admin = new Client(srv.base); await admin.login(ADMIN.email, ADMIN.password);
  agent = new Client(srv.base); await agent.login('agent@test.local', 'agent-pass-1');
});
after(async () => { await srv.stop(); });

test('without a choice: owner gets the full menu, agent the short one', async () => {
  assert.equal(keys(await page(admin, '/admin')).length, 13);
  assert.deepEqual(keys(await page(agent, '/admin')), BASIC);
});

test('Basic: short menu, right item lit, choice is remembered and personal', async () => {
  const r = await admin.post('/admin/mode', { form: { mode: 'basic' }, headers: { referer: srv.base + '/admin/listings?status=draft' } });
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/admin/listings?status=draft');
  assert.deepEqual(keys(await page(admin, '/admin')), BASIC);
  for (const [url, k] of [['/admin', 'dash'], ['/admin/listings', 'listings'], ['/admin/leads', 'leads'], ['/admin/crm/tasks', 'tasks'], ['/admin/crm/inbox', 'inbox'], ['/admin/crm/deals', 'leads']]) {
    assert.deepEqual(lit(await page(admin, url)), [k], url);
  }
  const tabs = (await page(admin, '/admin/leads')).match(/<nav class="tabs-u crm-tabs">[\s\S]*?<\/nav>/)[0];
  assert.deepEqual([...tabs.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['/admin/leads', '/admin/crm/tasks', '/admin/crm/inbox', '/admin/crm/deals']);
  const again = new Client(srv.base); await again.login();
  assert.deepEqual(keys(await page(again, '/admin')), BASIC);
  await page(admin, '/admin/seo'); // hidden from the menu, still open by address
});

test('switching to Basic on a page outside the short menu goes to the dashboard', async () => {
  for (const [from, to] of [['/admin/seo', '/admin'], ['https://evil.example/x', '/admin']]) {
    const r = await admin.post('/admin/mode', { form: { mode: 'basic' }, headers: { referer: from.startsWith('http') ? from : srv.base + from } });
    assert.equal(r.headers.get('location'), to, from);
  }
});

test('Pro brings the full menu back and gives an agent no extra rights', async () => {
  await admin.post('/admin/mode', { form: { mode: 'pro' } });
  assert.equal(keys(await page(admin, '/admin')).length, 13);
  await agent.post('/admin/mode', { form: { mode: 'pro' } });
  assert.deepEqual(keys(await page(agent, '/admin')), ['dash', 'listings', 'leads', 'integrations']);
  assert.equal((await agent.get('/admin/settings')).status, 403);
});

test('the switch needs a signed-in person', async () => {
  const r = await new Client(srv.base).post('/admin/mode', { form: { mode: 'basic' } });
  assert.equal(r.headers.get('location'), '/admin/login');
});
