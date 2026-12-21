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
