// Map data for clusters, 404 page, agent photos with an initials fallback, one-button home search.
const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { startServer, Client } = require('./helpers');

let srv;
test.before(async () => { srv = await startServer(); });
test.after(async () => { await srv.stop(); });
const html = async (c, p) => (await c.get(p)).text();

test('map returns every published listing, not just the first page', async () => {
  const c = new Client(srv.base);
  const all = await (await c.get('/api/map?deal=sale&page=3')).json();
  const total = Number((await html(c, '/buy')).match(/data-count="(\d+)"/)[1]);
  assert.ok(total > 24);
  assert.equal(all.length, total);
  assert.equal((await c.get('/vendor/markercluster/leaflet.markercluster-global.js')).status, 200);
});

test('404 is a plain page with links to the catalogue, in each language', async () => {
  const c = new Client(srv.base);
  for (const [p, h1, buy] of [['/nope', 'Page not found', '/buy'], ['/ru/nope', 'Страница не найдена', '/ru/buy'], ['/th/nope', 'ไม่พบหน้านี้', '/th/buy']]) {
    const h = await html(c, p);
    assert.match(h, new RegExp(`<h1[^>]*>${h1}</h1>`));
    assert.ok(h.includes(`class="nf-c" href="${buy}"`), p);
    assert.doesNotMatch(h, /Vincent|nr404|whacked/);
  }
});

test('agents: demo portrait, uploaded photo, initials after removal', async () => {
  const c = new Client(srv.base), pub = new Client(srv.base);
  assert.match(await html(pub, '/agents'), /src="\/img\/agents\/demo-anna\.webp"/);
  assert.equal((await pub.get('/img/agents/demo-anna.webp')).status, 200);
  await c.login();
  const id = (await html(c, '/admin/users')).match(/\?edit=(\d+)"[\s\S]*?$/) && (await html(c, '/admin/users')).split('Anna Petrova')[1].match(/\?edit=(\d+)/)[1];
  const save = async extra => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ id, name: 'Anna Petrova', email: 'anna.t@example.com', role: 'agent', active: '1', public_profile: '1', ...extra })) typeof v === 'string' ? fd.append(k, v) : fd.append(k, v, 'photo.jpg');
    const r = await fetch(srv.base + '/admin/users/save', { method: 'POST', body: fd, redirect: 'manual', headers: { cookie: c.cookieHeader(), origin: srv.base } });
    assert.equal(r.status, 302);
  };
  const jpg = await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#a08070' } }).jpeg().toBuffer();
  await save({ photo: new Blob([jpg], { type: 'image/jpeg' }) });
  const m = (await html(pub, '/agents')).match(/<img src="(\/uploads\/u-[^"]+-sm\.webp)" alt="Anna Petrova"/);
  assert.ok(m, 'photo on /agents');
  const meta = await sharp(Buffer.from(await (await pub.get(m[1])).arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height], [400, 400]);
  await save({ photo: new Blob(['not an image'], { type: 'image/jpeg' }) }); // bad file: the old photo stays
  assert.match(await html(pub, '/agents'), /alt="Anna Petrova"/);
  await save({ photo_remove: '1' });
  const after = await html(pub, '/agents');
  assert.doesNotMatch(after, /<img[^>]+alt="Anna Petrova"/);
  assert.match(after, /aria-label="Anna Petrova"><i[^>]*>AP<\/i><\/span>/);
});

test('home search: typed words and picked filters end up in one URL', async () => {
  const c = new Client(srv.base);
  const h = await html(c, '/');
  assert.equal((h.split('class="band"')[0].split('data-sbar-fix')[0].match(/data-ai-search/g) || []).length, 0, 'no second search bar in the hero');
  const url = async (q, base) => (await (await c.req('POST', '/api/ai-search', { json: { q, lang: 'en', base } })).json()).url;
  assert.equal(await url('2 bed sea view', { deal: 'rent', area: 'jomtien' }), '/rent/jomtien?beds=2&view=sea');
  assert.equal(await url('villa under 20M', { deal: 'sale', type: 'condo', pmax: '5000000' }), '/buy/villa?pmax=20000000');
  assert.equal(await url('buy a condo', { deal: 'rent', pmax: '25000' }), '/buy/condo');
  assert.equal(await url('condo', { area: "x' OR 1=1", type: 'nope' }), '/buy/condo');
});
