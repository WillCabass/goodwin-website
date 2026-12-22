// Catalogue quality: favourites in three languages, privacy policy, closed and rental listings, grouping of
// similar units, tidy names, card / description contradictions, photo watermark.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const sharp = require('sharp');
const Database = require('better-sqlite3');
const { startServer, Client } = require('./helpers');

let srv, c, db;
before(async () => { srv = await startServer(); c = new Client(srv.base); await c.login(); db = new Database(path.join(srv.dataDir, 'site.db')); });
after(async () => { db.close(); await srv.stop(); });
const html = async u => { const r = await c.get(u); assert.equal(r.status, 200, u); return r.text(); };
const count = (s, re) => (s.match(re) || []).length;
// copy a listing row, with changes
function copy(row, over) {
  const r = { ...row, ...over }; delete r.id;
  const k = Object.keys(r);
  return db.prepare(`INSERT INTO listings (${k.join(',')}) VALUES (${k.map(x => '@' + x).join(',')})`).run(r).lastInsertRowid;
}
const base = () => db.prepare(`SELECT * FROM listings WHERE status='published' AND deal='sale' AND type='condo' AND project_id IS NOT NULL ORDER BY id LIMIT 1`).get();

test('saved and compared listings load in every language', async () => {
  const ids = db.prepare(`SELECT id FROM listings WHERE status='published' LIMIT 2`).all().map(x => x.id).join(',');
  for (const lang of ['en', 'ru', 'th']) for (const mode of ['favorites', 'compare']) {
    const r = await c.get(`/api/cards?ids=${ids}&mode=${mode}&lang=${lang}`);
    assert.equal(r.status, 200, lang + ' ' + mode);
    assert.match(await r.text(), /property\//);
  }
});

test('privacy policy is a real text in three languages and can be replaced', async () => {
  for (const [u, re] of [['/privacy', /Your rights/], ['/ru/privacy', /Ваши права/], ['/th/privacy', /สิทธิของคุณ/]]) {
    const p = await html(u);
    assert.match(p, re); assert.match(p, /PDPA/); assert.match(p, /GDPR/); assert.doesNotMatch(p, /Placeholder/);
  }
  const put = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  put.run('privacy_body_en', '<p>Text of our lawyer</p>');
  assert.match(await html('/privacy'), /Text of our lawyer/);
  put.run('privacy_body_en', '');
});

test('a sold listing offers similar units instead of a viewing', async () => {
  const l = base();
  copy(l, { slug: 'test-sold', ref: 'TSOLD', status: 'sold' });
  const p = await html('/property/test-sold');
  assert.match(p, /already been sold|already sold/i);
  const badges = p.match(/<div class="l-badges">[\s\S]*?<\/div>/)[0];
  assert.equal(count(badges, /class="bdg/g), 1); assert.match(badges, /Sold/i); assert.doesNotMatch(badges, /For sale/i);
  assert.doesNotMatch(p, /I would like to view/);
});

test('a rental listing promises a contract check, not a title check', async () => {
  copy(base(), { slug: 'test-rent', ref: 'TRENT', deal: 'rent', price_rent: 20000 });
  assert.match(await html('/ru/property/test-rent'), /Проверка договора аренды и защита депозита/);
  assert.doesNotMatch(await html('/property/test-rent'), /free for buyers/);
});

test('identical units of one project become one card', async () => {
  const l = base(), over = { price_sale: 7654321, area_sqm: 34.9, bedrooms: 1, status: 'published' };
  for (let i = 1; i <= 5; i++) copy(l, { ...over, slug: 'test-same-' + i, ref: 'SAME' + i });
  const p = await html('/buy?price_min=7654321&price_max=7654321');
  assert.equal(count(p, /href="[^"]*\/property\/test-same-\d"[^>]*class="lc-/g) || new Set(p.match(/\/property\/test-same-\d/g)).size, 1);
  const more = p.match(/href="([^"]*like=[^"]*)"/);
  assert.ok(more); assert.match(p, /5 similar units/);
  const all = await html(more[1].replace(/&amp;/g, '&'));
  assert.equal(new Set(all.match(/\/property\/test-same-\d/g)).size, 5, 'the link opens every unit');
});

test('names, counting words and card titles', () => {
  const n = require('../src/lib/names');
  assert.equal(n.projectName('panchalae boutique residences'), 'Panchalae Boutique Residences');
  assert.equal(n.projectName('Baan Mea ( Sale) .'), 'Baan Mea');
  assert.equal(n.projectName('LK Legend'), 'LK Legend');
  assert.equal(n.developerName('Mr. Maimon David Marsiano,'), 'Mr. Maimon David Marsiano');
  assert.equal(n.listingTitle('removed', 'copacabana'), 'Copacabana');
  assert.deepEqual([1, 2, 5, 21].map(x => n.units('ru', x)), ['1 объект', '2 объекта', '5 объектов', '21 объект']);
  assert.equal(n.units('en', 1), '1 unit');
  assert.equal(n.cardTitle({ type: 'condo', bedrooms: 2, project_name: 'Del Mare', title_en: 'x' }), 'Condo · 2 bedrooms · Del Mare');
});

test('no more than two units of one project in a row', () => {
  const { spread } = require('../src/lib/search');
  const rows = [1, 1, 1, 1, 2, 3, 2].map((p, i) => ({ id: i, project_id: p }));
  const out = spread(rows);
  assert.equal(out.length, rows.length); assert.deepEqual(new Set(out.map(r => r.id)).size, rows.length);
  assert.equal(out.some((r, i) => i > 1 && r.project_id === out[i - 1].project_id && r.project_id === out[i - 2].project_id), false);
});

test('contradictions between the card and the text are listed in the admin', async () => {
  const { conflicts } = require('../src/lib/listing-conflicts');
  const bad = { deal: 'sale', type: 'house', price_sale: 49900000, ownership: 'thai', description_ru: null, description_en: 'Listed for sale for price - 58 800 000 THB. Registered in Thai Company name.' };
  assert.equal(conflicts({ ...base(), ...bad }).length, 2);
  assert.equal(conflicts({ ...base(), ...bad, description_en: 'Listed for sale for price - 49 900 000 THB.' }).length, 0);
  copy(base(), { ...bad, slug: 'test-conflict', ref: 'TCONF' });
  const p = await html('/admin/dashboard/catalog?issue=conflict');
  assert.match(p, /TCONF/); assert.match(p, /58,800,000/);
});

test('watermark: old mark is taken off, ours is small and in the corner', async () => {
  const { clean, stamp } = require('../src/lib/watermark');
  const W = 1200, H = 800;
  const plain = await sharp({ create: { width: W, height: H, channels: 3, background: '#7090a0' } }).jpeg().toBuffer();
  const same = await clean(plain);
  assert.equal(!!same.found, false, 'a photo without the mark is not touched');
  const { data } = await (await stamp(sharp(plain), { wm_on: '1', wm_opacity: '30', wm_size: '16' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let left = W, top = H, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.abs(data[(y * W + x) * 3] - 0x70) > 12) { n++; if (x < left) left = x; if (y < top) top = y; }
  assert.ok(n > 100, 'the mark is there'); assert.ok(left > W * 0.75 && top > H * 0.75, `corner only: ${left},${top}`);
});

test('photo copy starts after a deploy even if the old lock names a live process', () => {
  const fs = require('fs');
  const { spawnSync } = require('child_process');
  const lock = path.join(srv.dataDir, 'localize-photos.lock');
  const run = () => spawnSync(process.execPath, ['src/localize-photos.js'], { cwd: path.join(__dirname, '..'), encoding: 'utf8', env: { ...process.env, DATA_DIR: srv.dataDir } });
  fs.writeFileSync(lock, String(process.pid)); // alive, but not a photo copy
  assert.match(run().stdout, /finished/);
  assert.equal(fs.existsSync(lock), false);
});
