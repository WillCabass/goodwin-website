// Security checks before release: access control, roles, CSRF, XSS/SQL injection probes,
// brute-force limits, security headers, cookies, file access.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const path = require('path');
const { startServer, Client, links } = require('./helpers');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });
const db = () => new Database(path.join(srv.dataDir, 'site.db'), { readonly: true });

test('security headers on public and admin pages', async () => {
  const c = new Client(srv.base);
  for (const p of ['/', '/admin/login']) {
    const r = await c.get(p);
    const h = r.headers;
    assert.equal(h.get('x-content-type-options'), 'nosniff', p);
    assert.match(h.get('x-frame-options') || '', /SAMEORIGIN|DENY/, p + ' clickjacking');
    assert.ok(h.get('referrer-policy'), p + ' referrer-policy');
    assert.ok(h.get('permissions-policy'), p + ' permissions-policy');
    assert.equal(h.get('x-powered-by'), null);
  }
  const admin = await c.get('/admin/login');
  assert.match(admin.headers.get('cache-control') || '', /no-store/, 'admin pages are not cached');
});

test('every admin screen is closed to anonymous visitors', async () => {
  const a = new Client(srv.base);
  await a.login();
  const urls = new Set();
  for (const start of ['/admin', '/admin/listings', '/admin/leads', '/admin/settings', '/admin/seo', '/admin/ai', '/admin/users']) {
    const r = await a.get(start);
    if (r.status === 200) for (const l of links(await r.text(), srv.base + start, srv.base)) if (l.startsWith('/admin/') && !/^\/admin\/(login|logout|auth|invite)/.test(l)) urls.add(l);
  }
  assert.ok(urls.size > 25, `found ${urls.size} admin URLs`);
  const anon = new Client(srv.base);
  const open = [];
  for (const u of urls) {
    const r = await anon.get(u);
    const loc = r.headers.get('location') || '';
    if (!((r.status === 302 && loc.includes('/admin/login')) || r.status === 401 || r.status === 403)) open.push(`${r.status} ${u}`);
  }
  assert.deepEqual(open, [], 'admin URLs open without login');
  // and POSTs
  for (const u of ['/admin/settings', '/admin/listings/new', '/admin/users/new']) {
    const r = await anon.post(u, { form: { company_name: 'hacked' } });
    assert.ok(r.status === 302 || r.status === 401 || r.status === 403, `POST ${u} → ${r.status}`);
  }
  const d = db(); assert.notEqual(d.prepare("SELECT value FROM settings WHERE key='company_name'").get()?.value, 'hacked'); d.close();
});

test('agent role cannot open admin-only sections or other agents\' leads', async () => {
  const ag = new Client(srv.base);
  await ag.login('anna@goodwin.local', 'agent2026');
  for (const u of ['/admin/settings', '/admin/users', '/admin/users/roles', '/admin/seo', '/admin/analytics', '/admin/marketing', '/admin/sync', '/admin/crm/integrations', '/admin/leads.csv']) {
    const r = await ag.get(u);
    assert.ok(r.status === 403 || (r.status === 302 && !(r.headers.get('location') || '').endsWith(u)), `agent GET ${u} → ${r.status}`);
  }
  const r = await ag.post('/admin/settings', { form: { company_name: 'agent was here' } });
  assert.ok([302, 403].includes(r.status));
  const d = db();
  assert.notEqual(d.prepare("SELECT value FROM settings WHERE key='company_name'").get()?.value, 'agent was here', 'agent changed site settings');
  const me = d.prepare("SELECT id FROM users WHERE email='anna@goodwin.local'").get().id;
  const other = d.prepare('SELECT id FROM leads WHERE assigned_to IS NOT NULL AND assigned_to != ? LIMIT 1').get(me)
    || d.prepare('SELECT id FROM leads WHERE assigned_to IS NULL LIMIT 1').get();
  d.close();
  if (other) {
    const lr = await ag.get('/admin/leads/' + other.id);
    assert.ok(lr.status === 403 || lr.status === 404 || lr.status === 302, `agent opened lead ${other.id}: ${lr.status}`);
  }
});

test('CSRF: admin POST from another site is refused', async () => {
  const a = new Client(srv.base);
  await a.login();
  const r = await a.post('/admin/settings', { form: { company_name: 'csrf' }, headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
  const r2 = await a.post('/admin/settings', { form: { company_name: 'csrf' }, headers: { origin: '', referer: 'https://evil.example/x' } });
  assert.equal(r2.status, 403);
  const d = db(); assert.notEqual(d.prepare("SELECT value FROM settings WHERE key='company_name'").get()?.value, 'csrf'); d.close();
  // the same request from our own pages still works
  const ok = await a.post('/admin/logout');
  assert.equal(ok.status, 302);
});

test('login: wrong password is refused and brute force is throttled', async () => {
  const c = new Client(srv.base);
  const headers = { 'x-forwarded-for': '10.66.0.1' }; // own IP, so other tests are not locked out
  const first = await c.post('/admin/login', { form: { email: 'admin@goodwin.local', password: 'nope' }, headers });
  assert.equal(first.status, 401);
  let last;
  for (let i = 0; i < 12; i++) last = await c.post('/admin/login', { form: { email: 'admin@goodwin.local', password: 'nope' + i }, headers });
  assert.equal(last.status, 429, 'too many attempts must be blocked');
  // even the right password is blocked for this IP until the window passes
  const right = await c.post('/admin/login', { form: { email: 'admin@goodwin.local', password: 'goodwin2026' }, headers });
  // other IPs are not affected
  assert.equal((await new Client(srv.base).post('/admin/login', { form: { email: 'admin@goodwin.local', password: 'goodwin2026' } })).status, 302);
  assert.equal(right.status, 429);
});

test('session cookie is httpOnly + SameSite, and Secure behind HTTPS', async () => {
  const c = new Client(srv.base);
  await c.get('/admin/login');
  const r = await c.req('POST', '/admin/login', { form: { email: 'mark@goodwin.local', password: 'agent2026' }, headers: { 'x-forwarded-proto': 'https' } });
  const ck = (r.headers.getSetCookie() || []).find(s => s.startsWith('connect.sid') || /sid=/.test(s));
  assert.ok(ck, 'session cookie set');
  assert.match(ck, /HttpOnly/i);
  assert.match(ck, /SameSite=Lax|SameSite=Strict/i);
  assert.match(ck, /Secure/i);
});

const XSS = '"><script>alert(1)</script><svg onload=alert(2)>';
test('XSS: query parameters are never echoed unescaped', async () => {
  const c = new Client(srv.base);
  const pages = ['/buy', '/rent', '/ru/buy', '/projects', '/does-not-exist', '/map', '/contact', '/property/x'];
  const params = ['q', 'area', 'type', 'price_min', 'price_max', 'beds', 'sort', 'page', 'utm_source', 'collection', 'design'];
  for (const p of pages) {
    const qs = params.map(k => `${k}=${encodeURIComponent(XSS)}`).join('&');
    const r = await c.get(`${p}?${qs}`);
    assert.ok(r.status < 500, `${p} → ${r.status}`);
    const html = await r.text();
    assert.ok(!html.includes('<script>alert(1)</script>') && !html.includes('<svg onload=alert(2)>'), `${p} reflects raw HTML`);
  }
});

test('XSS: lead data shown in admin is escaped', async () => {
  const c = new Client(srv.base);
  const r = await c.post('/api/leads', { json: { name: XSS, phone: '+66 81 000 0000', message: XSS }, headers: { 'x-forwarded-for': '10.9.9.9' } });
  assert.equal(r.status, 200);
  const { id } = await r.json();
  const a = new Client(srv.base);
  await a.login();
  for (const u of ['/admin/leads', '/admin/leads/' + id, '/admin', '/admin/dashboard']) {
    const h = await (await a.get(u)).text();
    assert.ok(!h.includes('<script>alert(1)</script>'), `${u} shows lead name unescaped`);
  }
});

test('SQL injection probes do not break search or leak data', async () => {
  const c = new Client(srv.base);
  const probes = ["'", "1' OR '1'='1", '1; DROP TABLE listings;--', "') UNION SELECT email,password_hash FROM users--", '%', '\\', '0x7fffffff', '-1', '1e309'];
  const keys = ['q', 'area', 'type', 'price_min', 'price_max', 'beds', 'sort', 'page', 'size_min', 'project', 'poly', 'bbox'];
  for (const v of probes) {
    const qs = keys.map(k => `${k}=${encodeURIComponent(v)}`).join('&');
    for (const p of ['/buy', '/api/search', '/api/map']) {
      const r = await c.get(`${p}?${qs}`);
      assert.ok(r.status < 500, `${p}?…${v} → ${r.status}`);
      const body = await r.text();
      assert.ok(!/\$2[aby]\$\d\d\$/.test(body), 'password hash leaked');
    }
  }
  const d = db(); assert.ok(d.prepare('SELECT COUNT(*) n FROM listings').get().n > 0); d.close();
});

test('lead API: validation, honeypot, size and rate limits', async () => {
  const c = new Client(srv.base);
  const ip = { 'x-forwarded-for': '10.1.2.3' };
  assert.equal((await c.post('/api/leads', { json: {}, headers: ip })).status, 400);
  const hp = await c.post('/api/leads', { json: { phone: '1', website: 'http://spam' }, headers: { 'x-forwarded-for': '10.1.2.4' } });
  assert.equal(hp.status, 200);
  const big = await c.post('/api/leads', { body: JSON.stringify({ phone: '1', message: 'x'.repeat(3 * 1024 * 1024) }), headers: { ...ip, 'content-type': 'application/json' } });
  assert.equal(big.status, 413);
  let last;
  for (let i = 0; i < 8; i++) last = await c.post('/api/leads', { json: { phone: '+6681' + i }, headers: { 'x-forwarded-for': '10.7.7.7' } });
  assert.equal(last.status, 429);
});

test('private files are not downloadable', async () => {
  const c = new Client(srv.base);
  for (const u of ['/site.db', '/data/site.db', '/uploads/../site.db', '/uploads/%2e%2e/site.db', '/.env', '/package.json', '/server.js', '/src/db.js', '/.git/config', '/node_modules/express/package.json', '/views/home.ejs']) {
    const r = await c.get(u);
    const b = Buffer.from(await r.arrayBuffer());
    assert.ok(r.status !== 200 || !(b.toString('latin1', 0, 15) === 'SQLite format 3' || b.includes('"dependencies"') || b.includes('require(')), `${u} is downloadable`);
  }
});

test('server errors do not leak stack traces', async () => {
  const c = new Client(srv.base);
  const r = await c.post('/api/leads', { body: '{bad json', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.3.3.3' } });
  assert.ok(r.status === 400, `bad JSON → ${r.status}`);
  const t = await r.text();
  assert.doesNotMatch(t, /at .+\.js:\d+|node_modules|SyntaxError/);
});

test('MCP and CRM APIs need a token', async () => {
  const c = new Client(srv.base);
  const m = await c.post('/mcp', { json: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers: { accept: 'application/json, text/event-stream' } });
  assert.ok([401, 403, 404, 503].includes(m.status), `/mcp → ${m.status}`);
  const k = await c.get('/api/crm/leads');
  assert.ok([401, 403, 404].includes(k.status), `/api/crm/leads → ${k.status}`);
  const b = await c.post('/api/bot-lead', { json: { phone: '1' } });
  assert.equal(b.status, 401);
});
