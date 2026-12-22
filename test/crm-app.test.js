// Standalone CRM (/crm): sign-in redirect, every screen renders with the "Back to website admin" button,
// pipeline moves, quick add, profile, linked listings, notes, tasks, agent scope, RU translation.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const path = require('path');
const { startServer, Client } = require('./helpers');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });
const db = () => new Database(path.join(srv.dataDir, 'site.db'));
const json = { accept: 'application/json' };

test('anonymous visitor is sent to sign in and comes back to the CRM', async () => {
  const c = new Client(srv.base);
  const r = await c.get('/crm/tasks');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/admin/login');
  const l = await c.login();
  assert.equal(l.headers.get('location'), '/crm/tasks', 'after sign-in the person lands on the CRM page they asked for');
  const again = await c.login();
  assert.equal(again.headers.get('location'), '/admin', 'the return address is used only once');
});

test('every CRM screen renders with the big back-to-admin button', async () => {
  const c = new Client(srv.base);
  await c.login();
  const id = db().prepare('SELECT id FROM leads ORDER BY id LIMIT 1').get().id;
  for (const u of ['/crm', '/crm?view=list', `/crm/leads/${id}`, '/crm/tasks', '/crm/tasks?when=done', '/crm/contacts', '/crm/chats', '/crm/stats', '/crm/stats?days=365']) {
    const r = await c.get(u);
    assert.equal(r.status, 200, u);
    const html = await r.text();
    assert.match(html, /class="back-admin"[^>]*href="\/admin"|href="\/admin"[^>]*data-back-admin/, u + ' has the back button');
    assert.match(html, /Back to website admin/, u);
    assert.match(r.headers.get('cache-control') || '', /no-store/, u + ' is not cached');
  }
  const nf = await c.get('/crm/leads/999999');
  assert.equal(nf.status, 404);
  const admin = await (await c.get('/admin')).text();
  assert.match(admin, /href="\/crm"/, 'the site admin links to the CRM');
});

test('quick add, move through the pipeline, lost reason, profile, objects, note, task', async () => {
  const c = new Client(srv.base);
  await c.login();
  const add = await c.post('/crm/leads', { form: { name: 'Test Buyer', phone: '+66 81 000 1122', want: 'buy', deal_value: '5,000,000', source: 'phone' }, headers: json });
  const { id } = await add.json();
  assert.ok(id);
  let l = db().prepare('SELECT * FROM leads WHERE id=?').get(id);
  assert.equal(l.want, 'buy');
  assert.equal(l.deal_value, 5000000);
  assert.equal(l.status, 'new');
  assert.equal(l.channel, 'offline');

  const mv = await c.post(`/crm/leads/${id}/stage`, { json: { status: 'qualified' }, headers: json });
  assert.deepEqual(await mv.json(), { ok: true, status: 'qualified' });
  const lost = await c.post(`/crm/leads/${id}/stage`, { json: { status: 'lost', lost_reason: 'out_of_budget' }, headers: json });
  assert.equal(lost.status, 200);
  l = db().prepare('SELECT status, lost_reason, quality FROM leads WHERE id=?').get(id);
  assert.deepEqual([l.status, l.lost_reason, l.quality], ['lost', 'out_of_budget', 'bad']);
  await c.post(`/crm/leads/${id}/stage`, { form: { status: 'in_progress' } });

  await c.post(`/crm/leads/${id}`, { form: { prop_type: 'condo', beds: '2', area_pref: 'Jomtien', timeframe: '1m' } });
  l = db().prepare('SELECT prop_type, beds, area_pref, timeframe FROM leads WHERE id=?').get(id);
  assert.deepEqual({ ...l }, { prop_type: 'condo', beds: 2, area_pref: 'Jomtien', timeframe: '1m' });

  const listing = db().prepare(`SELECT id, ref FROM listings WHERE status='published' LIMIT 1`).get();
  await c.post(`/crm/leads/${id}/objects`, { form: { ref: listing.ref } });
  await c.post(`/crm/leads/${id}/objects/${listing.id}`, { form: { state: 'sent' } });
  assert.equal(db().prepare('SELECT state FROM lead_listings WHERE lead_id=? AND listing_id=?').get(id, listing.id).state, 'sent');

  await c.post(`/crm/leads/${id}/note`, { form: { text: 'Wants a high floor <script>x</script>' } });
  await c.post(`/crm/leads/${id}/task`, { form: { title: 'Send shortlist', due: 'tomorrow' } });
  const card = await (await c.get(`/crm/leads/${id}`)).text();
  assert.match(card, /Wants a high floor &lt;script&gt;/, 'notes are escaped');
  assert.match(card, /Send shortlist/);
  assert.match(card, new RegExp(listing.ref));
  const task = db().prepare(`SELECT id FROM lead_tasks WHERE lead_id=? AND title='Send shortlist'`).get(id);
  const done = await c.post(`/crm/tasks/${task.id}/done`, { json: {}, headers: json });
  assert.deepEqual(await done.json(), { ok: true });
  assert.ok(db().prepare('SELECT done_at FROM lead_tasks WHERE id=?').get(task.id).done_at);

  const s = await (await c.get('/crm/search.json?q=Test%20Buyer')).json();
  assert.equal(s[0].id, id);
});

test('an agent sees only own leads in the CRM', async () => {
  const d = db();
  const anna = d.prepare(`SELECT id FROM users WHERE email='anna@goodwin.local'`).get();
  const other = d.prepare('SELECT id FROM leads WHERE assigned_to IS NOT ? OR assigned_to IS NULL LIMIT 1').get(anna.id);
  d.prepare('UPDATE leads SET assigned_to=NULL WHERE id=?').run(other.id);
  const ag = new Client(srv.base);
  await ag.login('anna@goodwin.local', 'agent2026');
  assert.equal((await ag.get(`/crm/leads/${other.id}`)).status, 404);
  const mv = await ag.post(`/crm/leads/${other.id}/stage`, { json: { status: 'won' }, headers: json });
  assert.equal(mv.status, 404);
  assert.notEqual(d.prepare('SELECT status FROM leads WHERE id=?').get(other.id).status, 'won');
  const search = await (await ag.get('/crm/search.json?q=' + encodeURIComponent(d.prepare('SELECT name FROM leads WHERE id=?').get(other.id).name || 'zz'))).json();
  assert.ok(!search.some(x => x.id === other.id), 'search does not leak other leads');
  const board = await (await ag.get('/crm')).text();
  assert.doesNotMatch(board, new RegExp(`data-id="${other.id}"`));
});

test('CRM interface follows the chosen language', async () => {
  const c = new Client(srv.base);
  await c.login();
  const r = await c.post('/admin/lang', { form: { lang: 'ru', back: '/crm/tasks' } });
  assert.equal(r.headers.get('location'), '/crm/tasks', 'language switch returns to the CRM');
  const html = await (await c.get('/crm')).text();
  assert.match(html, /Вернуться в админку сайта/);
  assert.match(html, /Воронка/);
});

test('listings in the CRM: demand, matching buyers, offer, send a selection, viewing, calendar', async () => {
  const c = new Client(srv.base);
  await c.login();
  const d = db();
  const l = d.prepare(`SELECT l.id, l.ref, l.deal, l.type, l.bedrooms, COALESCE(l.price_sale, l.price_rent) price FROM listings l WHERE status='published' AND deal IN ('sale','both') AND price_sale > 0 LIMIT 1`).get();
  const add = await c.post('/crm/leads', { form: { name: 'Match Buyer', phone: '+66 89 111 2233', want: 'buy', deal_value: String(l.price) }, headers: json });
  const { id } = await add.json();
  await c.post(`/crm/leads/${id}`, { form: { prop_type: l.type } });
  const page = await c.get(`/crm/listings/${l.id}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), new RegExp(`/crm/leads/${id}"`), 'the buyer is listed as matching');
  assert.equal((await c.get('/crm/listings')).status, 200);
  await c.post(`/crm/listings/${l.id}/offer`, { form: { lead_id: String(id) } });
  assert.equal(d.prepare('SELECT state FROM lead_listings WHERE lead_id=? AND listing_id=?').get(id, l.id).state, 'shortlist');
  const sent = await c.post(`/crm/leads/${id}/send`, { form: { ids: String(l.id), via: 'wa' } });
  assert.match(sent.headers.get('location'), /^https:\/\/wa\.me\/66891112233\?text=/);
  assert.equal(d.prepare('SELECT state FROM lead_listings WHERE lead_id=? AND listing_id=?').get(id, l.id).state, 'sent');
  await c.post(`/crm/leads/${id}/viewing`, { form: { at: '2030-01-10T11:00', note: 'Lobby' } });
  assert.ok(d.prepare('SELECT viewing_at FROM leads WHERE id=?').get(id).viewing_at);
  assert.equal(d.prepare('SELECT status FROM leads WHERE id=?').get(id).status, 'viewing');
  assert.equal((await c.get('/crm/calendar?days=30')).status, 200);
  const adm = await (await c.get(`/admin/listings/${l.id}`)).text();
  assert.match(adm, new RegExp(`/crm/listings/${l.id}`), 'listing form links to the CRM');
});

test('tags: add in the card, filter the pipeline, bulk tag and untag, manage the list', async () => {
  const c = new Client(srv.base);
  await c.login();
  const d = db();
  const [a, b] = d.prepare(`SELECT id FROM leads WHERE status IN ('new','in_progress','qualified','viewing') ORDER BY id LIMIT 2`).all().map(r => r.id);
  const r = await c.post(`/crm/leads/${a}/tags`, { form: { name: 'Pet owner, Hot' }, headers: json });
  const tags = (await r.json()).tags.filter(t => !t.auto).map(t => t.name).sort();
  assert.deepEqual(tags, ['Hot', 'Pet owner']);
  const pet = d.prepare(`SELECT id FROM crm_tags WHERE name='Pet owner'`).get().id;
  const card = await (await c.get(`/crm/leads/${a}`)).text();
  assert.match(card, /Pet owner/);
  assert.match(d.prepare(`SELECT text FROM lead_events WHERE lead_id=? ORDER BY id DESC LIMIT 1`).get(a).text, /Tag added/);
  let board = await (await c.get('/crm?tag=' + pet)).text();
  assert.match(board, new RegExp(`data-id="${a}"`));
  assert.doesNotMatch(board, new RegExp(`data-id="${b}"`), 'the tag filter hides other leads');
  assert.match(await (await c.get('/crm?q=Pet+owner')).text(), new RegExp(`data-id="${a}"`), 'search finds leads by tag name');

  await c.post('/crm/bulk', { form: [['ids', a], ['ids', b], ['action', 'tag'], ['tag', 'Investor'], ['back', '/crm?view=list']] });
  const inv = d.prepare(`SELECT id FROM crm_tags WHERE name='Investor'`).get().id;
  assert.equal(d.prepare('SELECT COUNT(*) n FROM lead_tags WHERE tag_id=? AND lead_id IN (?,?)').get(inv, a, b).n, 2);
  await c.post('/crm/bulk', { form: [['ids', a], ['ids', b], ['action', 'untag'], ['tag_id', inv]] });
  assert.equal(d.prepare('SELECT COUNT(*) n FROM lead_tags WHERE tag_id=? AND lead_id IN (?,?)').get(inv, a, b).n, 0);
  const list = await (await c.get('/crm?view=list&tag=' + pet)).text();
  assert.match(list, /data-bulk/);

  await c.post(`/crm/leads/${a}/tags`, { form: { remove: String(pet) } });
  assert.equal(d.prepare('SELECT COUNT(*) n FROM lead_tags WHERE lead_id=? AND tag_id=?').get(a, pet).n, 0);
  await c.post('/crm/tags', { form: { id: String(pet), name: 'Pets', color: '#d7f5e3' } });
  assert.deepEqual({ ...d.prepare('SELECT name, color FROM crm_tags WHERE id=?').get(pet) }, { name: 'Pets', color: '#d7f5e3' });
  assert.equal((await c.get('/crm/tags')).status, 200);
  await c.post('/crm/tags', { form: { delete: String(pet) } });
  assert.equal(d.prepare('SELECT COUNT(*) n FROM crm_tags WHERE id=?').get(pet).n, 0);

  // an agent cannot tag somebody else's lead in bulk or rename tags
  const anna = d.prepare(`SELECT id FROM users WHERE email='anna@goodwin.local'`).get().id;
  d.prepare('UPDATE leads SET assigned_to=NULL WHERE id=?').run(b);
  const ag = new Client(srv.base);
  await ag.login('anna@goodwin.local', 'agent2026');
  await ag.post('/crm/bulk', { form: [['ids', b], ['action', 'tag'], ['tag', 'Sneaky']] });
  assert.equal(d.prepare(`SELECT COUNT(*) n FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE t.name='Sneaky'`).get().n, 0);
  const hot = d.prepare(`SELECT id FROM crm_tags WHERE name='Hot'`).get().id;
  await ag.post('/crm/tags', { form: { id: String(hot), name: 'Renamed' } });
  assert.equal(d.prepare('SELECT name FROM crm_tags WHERE id=?').get(hot).name, 'Hot');
  assert.equal((await ag.get('/crm/channels')).status, 403, 'channels need the CRM settings right');
  void anna;
});

test('channels: Meta webhook (WhatsApp, Instagram) creates chats and leads, TikTok lead form webhook', async () => {
  const crypto = require('crypto');
  const c = new Client(srv.base);
  await c.login();
  const page = await (await c.get('/crm/channels')).text();
  assert.match(page, /\/api\/crm-channels\/meta/);
  await c.post('/crm/channels', { form: { ch_meta_app_secret: 'test-secret', ch_wa_phone_id: '1234567890', back: 'meta' } });
  const d = db();
  const verify = d.prepare(`SELECT value FROM settings WHERE key='ch_meta_verify'`).get().value;
  const hs = await fetch(`${srv.base}/api/crm-channels/meta?hub.mode=subscribe&hub.verify_token=${verify}&hub.challenge=42`);
  assert.equal(await hs.text(), '42');
  assert.equal((await fetch(`${srv.base}/api/crm-channels/meta?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=42`)).status, 403);

  const send = body => {
    const raw = JSON.stringify(body);
    const sig = 'sha256=' + crypto.createHmac('sha256', 'test-secret').update(raw).digest('hex');
    return fetch(`${srv.base}/api/crm-channels/meta`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body: raw });
  };
  const bad = await fetch(`${srv.base}/api/crm-channels/meta`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=00' }, body: '{}' });
  assert.equal(bad.status, 401, 'unsigned events are refused');
  const wa = await send({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { contacts: [{ wa_id: '66810001234', profile: { name: 'Ivan WA' } }], messages: [{ from: '66810001234', id: 'w1', type: 'text', text: { body: 'Hi, is the Jomtien condo available?' } }] } }] }] });
  assert.equal(wa.status, 200);
  const ig = await send({ object: 'instagram', entry: [{ id: '999', messaging: [{ sender: { id: '555' }, recipient: { id: '999' }, message: { mid: 'm1', text: 'Price for villa?' } }, { sender: { id: '999' }, recipient: { id: '555' }, message: { mid: 'm2', text: 'echo', is_echo: true } }] }] });
  assert.equal(ig.status, 200);
  let lw, li;
  for (let i = 0; i < 40 && !(lw && li); i++) {
    await new Promise(r => setTimeout(r, 50));
    lw = d.prepare(`SELECT * FROM leads WHERE name='Ivan WA'`).get();
    li = d.prepare(`SELECT ld.* FROM inbox_messages m JOIN leads ld ON ld.id=m.lead_id WHERE m.channel='instagram' AND m.peer='555'`).get();
  }
  assert.ok(lw, 'WhatsApp message made a lead');
  assert.equal(lw.phone, '+66810001234');
  assert.equal(lw.utm_source, 'whatsapp');
  assert.ok(li, 'Instagram message made a lead');
  assert.equal(d.prepare(`SELECT COUNT(*) n FROM inbox_messages WHERE channel='instagram' AND dir='in'`).get().n, 1, 'echoes of our own replies are skipped');
  const chat = await (await c.get('/crm/chats?c=' + encodeURIComponent('whatsapp:66810001234'))).text();
  assert.match(chat, /Jomtien condo/);
  assert.match(chat, /Reply window|Окно ответа/);

  const key = d.prepare(`SELECT value FROM settings WHERE key='ch_tiktok_key'`).get().value;
  assert.equal((await fetch(`${srv.base}/api/crm-channels/tiktok?key=wrong`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  const tt = await fetch(`${srv.base}/api/crm-channels/tiktok?key=${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lead_id: 't1', campaign_name: 'Villas Dec', fields: [{ name: 'full_name', value: 'Mei TikTok' }, { name: 'phone_number', value: '+66 89 111 2233' }, { name: 'Budget', value: '10-15M' }] }) });
  const tj = await tt.json();
  assert.ok(tj.ok);
  const lt = d.prepare('SELECT * FROM leads WHERE id=?').get(tj.id);
  assert.equal(lt.name, 'Mei TikTok');
  assert.equal(lt.utm_source, 'tiktok');
  assert.match(lt.message, /budget: 10-15M/i);
});

test('tags from site listings: set from the enquiry and linked listings, follow changes, keep hand-made tags', async () => {
  const c = new Client(srv.base);
  await c.login();
  const d = db();
  const add = await c.post('/crm/leads', { form: { name: 'Listing Tags Buyer', phone: '+66 81 555 0001' }, headers: json });
  const { id } = await add.json();
  const villa = d.prepare(`SELECT l.id, l.ref, l.type, a.name_en AS area FROM listings l JOIN areas a ON a.id=l.area_id WHERE l.status='published' AND l.type='villa' LIMIT 1`).get()
    || d.prepare(`SELECT l.id, l.ref, l.type, a.name_en AS area FROM listings l JOIN areas a ON a.id=l.area_id WHERE l.status='published' LIMIT 1`).get();
  const auto = () => d.prepare('SELECT t.name, t.kind FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE lt.lead_id=? AND lt.auto=1').all(id);
  await c.post(`/crm/leads/${id}/tags`, { form: { name: 'VIP' } });
  await c.post(`/crm/leads/${id}/objects`, { form: { ref: villa.ref } });
  const names = auto().map(t => t.name);
  assert.ok(names.includes(villa.area), 'area tag from the listing');
  assert.ok(auto().some(t => t.kind === 'l:type'), 'type tag');
  assert.ok(auto().some(t => t.kind === 'l:price'), 'price band tag');
  const card = await (await c.get(`/crm/leads/${id}`)).text();
  assert.match(card, /class="tag auto"/);
  await c.post(`/crm/leads/${id}/objects/${villa.id}`, { form: { state: 'rejected' } });
  assert.equal(auto().length, 0, 'a rejected listing no longer tags the lead');
  assert.equal(d.prepare(`SELECT COUNT(*) n FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE lt.lead_id=? AND t.name='VIP'`).get(id).n, 1, 'hand-made tag kept');
  const area = d.prepare('SELECT id FROM crm_tags WHERE name=?').get(villa.area).id;
  await c.post('/crm/tags', { form: { delete: String(area) } });
  assert.ok(d.prepare('SELECT id FROM crm_tags WHERE id=?').get(area), 'listing tags cannot be deleted');
});

test('CRM sub-domain: crm.* opens the CRM, sends the rest of the site to the main host', async () => {
  const http = require('http');
  const u = new URL(srv.base);
  const get = (p, host) => new Promise((ok, no) => http.get({ host: u.hostname, port: u.port, path: p, headers: { host } }, r => { r.resume(); ok(r); }).on('error', no));
  const prev = process.env.BASE_URL;
  // the test server has no BASE_URL: the CRM host still serves the CRM and sign-in
  let r = await get('/', 'crm.example.test');
  assert.equal(r.statusCode, 302);
  assert.equal(r.headers.location, '/crm');
  r = await get('/crm', 'crm.example.test');
  assert.equal(r.statusCode, 302);
  assert.equal(r.headers.location, '/admin/login');
  assert.equal((await get('/admin/login', 'crm.example.test')).statusCode, 200);
  assert.match(String((await get('/robots.txt', 'crm.example.test')).headers['x-robots-tag']), /noindex/);
  void prev;
});

test('CRM sub-domain redirects (CRM_HOST + BASE_URL)', () => {
  const saved = { b: process.env.BASE_URL, c: process.env.CRM_HOST };
  process.env.BASE_URL = 'https://listings.example.com'; process.env.CRM_HOST = 'crm.example.com';
  const H = require('../src/lib/crm-host');
  const run = (host, path, method = 'GET') => {
    const out = {}; const req = { method, path: path.split('?')[0], originalUrl: path, get: () => host };
    const res = { locals: {}, set() {}, type() { return this; }, send(b) { out.body = b; }, redirect(a, b) { out.to = b || a; } };
    H.middleware(req, res, () => { out.next = true; });
    return { ...out, locals: res.locals };
  };
  try {
    assert.equal(run('listings.example.com', '/crm/tasks').to, 'https://crm.example.com/crm/tasks', 'main host sends /crm to the CRM host');
    assert.ok(run('listings.example.com', '/crm/leads/1/note', 'POST').next, 'posts are not redirected');
    assert.ok(run('listings.example.com', '/admin').next);
    assert.equal(run('crm.example.com', '/admin/listings').to, 'https://listings.example.com/admin/listings', 'admin pages open on the main host');
    assert.equal(run('crm.example.com', '/property/x').to, 'https://listings.example.com/property/x');
    const c = run('crm.example.com', '/crm/tasks');
    assert.ok(c.next);
    assert.equal(c.locals.adminBase, 'https://listings.example.com', 'back button goes to the main admin');
    assert.ok(run('crm.example.com', '/css/crm-app.css').next);
    assert.ok(run('crm.example.com', '/admin/login/2fa').next);
  } finally {
    process.env.BASE_URL = saved.b ?? ''; process.env.CRM_HOST = saved.c ?? '';
    if (saved.b === undefined) delete process.env.BASE_URL; if (saved.c === undefined) delete process.env.CRM_HOST;
  }
});
