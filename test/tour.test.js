// Guided tour with the mascot (src/lib/admin-tour.js): offered on the first visit, steps follow the
// person's rights, "done" is remembered per person.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client } = require('./helpers');
const { STEPS, UI } = require('../src/lib/admin-tour');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });

test('every step has English text and a known pose; every UI language has all keys', () => {
  const ids = new Set();
  for (const s of STEPS) {
    assert.ok(!ids.has(s.id), 'duplicate step ' + s.id); ids.add(s.id);
    assert.ok(Array.isArray(s.text.en) && s.text.en.length === 2 && s.text.en[1], s.id + ': text.en');
    for (const [l, t] of Object.entries(s.text)) assert.equal(t.length, 2, `${s.id}: text.${l}`);
    if (s.pose) assert.ok(['wave', 'point', 'think', 'cheer'].includes(s.pose), s.id + ': pose');
  }
  for (const l of Object.keys(UI)) for (const k of Object.keys(UI.en)) assert.ok(UI[l][k], `UI.${l}.${k}`);
});

test('first visit offers the tour, done is remembered, the tour can be reset', async () => {
  const c = new Client(srv.base); await c.login();
  let html = await (await c.get('/admin')).text();
  assert.match(html, /admin-tour\.js[^"]*" data-auto="1"/);
  assert.match(html, /data-tour-start/);
  const cfg = await (await c.get('/admin/tour.json')).json();
  assert.ok(cfg.steps.length > 10 && cfg.ui.en && cfg.name);
  assert.equal((await c.post('/admin/tour', { json: { done: 1 } })).status, 200);
  html = await (await c.get('/admin')).text();
  assert.match(html, /data-auto="0"/);
  await c.post('/admin/tour', { json: { done: 0 } });
  assert.match(await (await c.get('/admin')).text(), /data-auto="1"/);
});

test('tour endpoints need a signed-in person', async () => {
  const c = new Client(srv.base);
  assert.equal((await c.get('/admin/tour.json')).status, 302);
  assert.equal((await c.post('/admin/tour', { json: { done: 1 } })).status, 302);
});
