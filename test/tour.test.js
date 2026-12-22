// Guided tours with the mascot (src/lib/admin-tour.js): one for Basic, one for Pro. Offered on the first visit
// in each view, steps follow the menu, "done" is remembered per person and view.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client } = require('./helpers');
const { TOURS, UI, clientConfig } = require('../src/lib/admin-tour');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });
const LANGS = Object.keys(UI);

test('every step is written in all interface languages and has a known pose', () => {
  for (const [tour, steps] of Object.entries(TOURS)) {
    const ids = new Set();
    for (const s of steps) {
      const at = tour + '/' + s.id;
      assert.ok(!ids.has(s.id), 'duplicate step ' + at); ids.add(s.id);
      for (const l of LANGS) { assert.ok(s.text[l] && s.text[l].length === 2 && s.text[l][1], `${at}: text.${l}`); if (s.phone) assert.ok(s.phone[l], `${at}: phone.${l}`); }
      assert.ok(['wave', 'point', 'think', 'cheer'].includes(s.pose), at + ': pose');
    }
    assert.ok(steps.at(-1).final, tour + ': last step');
  }
  for (const l of LANGS) for (const k of Object.keys(UI.en)) assert.ok(UI[l][k], `UI.${l}.${k}`);
});

test('labels in the texts are the ones the interface shows', () => {
  for (const l of ['ru', 'th']) {
    const dict = require(`../src/locales/${l}.json`);
    for (const s of Object.values(TOURS).flat()) for (const m of JSON.stringify([s.text, s.phone || '']).matchAll(/\[\[(.+?)\]\]/g)) assert.ok(dict[m[1]], `${l}: no translation of "${m[1]}" (step ${s.id})`);
  }
  const ru = clientConfig(1, {}, 'ru', 'basic').steps.find(s => s.id === 'status').body;
  assert.match(ru, /«Продан»/);
  assert.doesNotMatch(LANGS.flatMap(l => ['basic', 'pro'].flatMap(m => clientConfig(1, {}, l, m).steps.flatMap(s => [s.title, s.body, s.phone]))).join('\n'), /\[\[|\{name\}|\{short\}/);
});

test('each view has its own tour: it covers the whole menu and is offered and finished separately', async () => {
  const c = new Client(srv.base); await c.login();
  for (const mode of ['basic', 'pro']) {
    await c.post('/admin/mode', { form: { mode } });
    const html = await (await c.get('/admin')).text();
    assert.match(html, /admin-tour\.js[^"]*" data-auto="1"/, mode + ': offered');
    assert.match(html, /data-tour-start/);
    const cfg = await (await c.get('/admin/tour.json')).json();
    assert.equal(cfg.tour, mode);
    const menu = [...html.matchAll(/data-k="([a-z]+)"/g)].map(m => m[1]);
    assert.ok(menu.length >= 5);
    for (const k of menu) assert.ok(cfg.steps.some(s => s.nav === k), `${mode}: menu section "${k}" has no step in src/lib/admin-tour.js`);
    for (const s of cfg.steps) if (s.nav) assert.ok(menu.includes(s.nav), `${mode}/${s.id}: no menu item "${s.nav}"`);
    for (const p of new Set(cfg.steps.map(s => s.path).filter(Boolean))) assert.equal((await c.get(p)).status, 200, p);
    assert.equal((await c.post('/admin/tour', { json: { done: 1, tour: mode } })).status, 200);
    assert.match(await (await c.get('/admin')).text(), /data-auto="0"/, mode + ': finished');
  }
  await c.post('/admin/tour', { json: { done: 0, tour: 'pro' } });
  assert.match(await (await c.get('/admin')).text(), /data-auto="1"/);
  await c.post('/admin/mode', { form: { mode: 'basic' } });
  assert.match(await (await c.get('/admin')).text(), /data-auto="0"/, 'resetting Pro leaves Basic finished');
});

test('tour endpoints need a signed-in person', async () => {
  const c = new Client(srv.base);
  assert.equal((await c.get('/admin/tour.json')).status, 302);
  assert.equal((await c.post('/admin/tour', { json: { done: 1 } })).status, 302);
});
