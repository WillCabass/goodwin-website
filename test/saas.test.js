// Admin and CRM for resale: deal + AI reply inside the CRM card, one notifications page, plain statuses with the
// technical part folded, phone install (manifest, icons), "Powered by" line that can be switched off.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const Database = require('better-sqlite3');
const { startServer, Client } = require('./helpers');

let srv, c;
before(async () => { srv = await startServer({ ANTHROPIC_API_KEY: '' }); c = new Client(srv.base); await c.login(); });
after(async () => { await srv.stop(); });
const db = () => new Database(path.join(srv.dataDir, 'site.db'));
const json = { accept: 'application/json' };
const html = async u => { const r = await c.get(u); assert.equal(r.status, 200, u); return r.text(); };

test('deal and viewing are filled in inside the CRM card', async () => {
  const id = db().prepare('SELECT id FROM leads ORDER BY id LIMIT 1').get().id;
  await c.post(`/crm/leads/${id}/viewing`, { form: { at: '2030-05-01T14:00', note: 'Lobby' } });
  await c.post(`/crm/leads/${id}/viewing`, { form: { at: '2030-05-02T15:30', note: 'Gate' } });
  const r = await c.post(`/crm/leads/${id}/deal`, { form: { deal_stage: 'contract', deal_value: '4,500,000', deal_deposit: '100,000', deal_commission_pct: '4', deal_contract_at: '2030-05-10' } });
  assert.equal(r.headers.get('location'), `/crm/leads/${id}#deal`);
  const l = db().prepare('SELECT * FROM leads WHERE id=?').get(id);
  assert.deepEqual([l.deal_stage, l.deal_value, l.deal_deposit, l.deal_commission_pct, l.status, l.viewing_note], ['contract', 4500000, 100000, 4, 'won', 'Gate']);
  const card = await html(`/crm/leads/${id}`);
  assert.match(card, /value="2030-05-02T15:30"/, 'the viewing can be changed');
  assert.match(card, /value="contract" checked/);
  assert.match(card, /placeholder="180,000"/, 'commission is counted');
  assert.match(card, /AI replies are not switched on yet/);
  const ai = await c.post(`/crm/leads/${id}/ai-reply`, { json: { channel: 'whatsapp' }, headers: json });
  assert.equal((await ai.json()).ok, false, 'no key: a clear error, not a crash');
});

test("an agent can't save a deal or ask AI about another agent's lead", async () => {
  const d = db(), other = d.prepare('SELECT id FROM leads ORDER BY id DESC LIMIT 1').get().id;
  d.prepare('UPDATE leads SET assigned_to=NULL, deal_stage=NULL WHERE id=?').run(other);
  const ag = new Client(srv.base); await ag.login('anna@goodwin.local', 'agent2026');
  assert.equal((await ag.post(`/crm/leads/${other}/deal`, { form: { deal_stage: 'paid' } })).status, 404);
  assert.equal((await ag.post(`/crm/leads/${other}/ai-reply`, { json: {}, headers: json })).status, 404);
  assert.equal(d.prepare('SELECT deal_stage s FROM leads WHERE id=?').get(other).s, null);
  const n = await (await ag.get('/admin/crm/notifications')).text();
  assert.doesNotMatch(n, /notify_slack_url/, 'agents do not see company chat addresses');
});

test('board has a tab per stage', async () => {
  const b = await html('/crm');
  for (const k of ['new', 'in_progress', 'qualified', 'viewing']) assert.match(b, new RegExp(`data-st="${k}"`));
});

test('one notifications page, old addresses lead to it', async () => {
  for (const u of ['/admin/crm/telegram', '/admin/integrations/chat']) assert.equal((await c.get(u)).headers.get('location'), '/admin/crm/notifications', u);
  const r = await c.post('/admin/integrations/chat', { form: { notify_slack_url: 'https://hooks.slack.com/services/T/B/x', kind: 'slack' } });
  assert.equal(r.headers.get('location'), '/admin/crm/notifications#slack');
  const p = await html('/admin/crm/notifications');
  assert.match(p, /@BotFather/); assert.match(p, /hooks\.slack\.com\/services\/T\/B\/x/);
});

test('technical instructions are folded', async () => {
  for (const u of ['/admin/analytics', '/admin/users/sign-in', '/admin/crm/integrations', '/admin/setup']) {
    const p = await html(u);
    assert.match(p, /Not connected/, u);
    const open = p.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<aside class="hdr"[\s\S]*?<\/aside>/, '');
    let depth = 0, visible = '';
    for (const t of open.split(/(<details\b[^>]*>|<\/details>)/)) { if (/^<details\b[^>]*it-how/.test(t) || (depth && /^<details/.test(t))) depth++; else if (t === '</details>') { if (depth) depth--; } else if (!depth) visible += t; }
    const bad = visible.replace(/<[^>]*>/g, ' ').match(/.{0,80}(OAuth|gclid|SHA-256|dataLayer|webhook).{0,40}/i);
    assert.equal(bad && bad[0], null, u);
  }
});

test('phone install: manifest and icons', async () => {
  const m = await (await c.get('/app.webmanifest?for=crm')).json();
  assert.equal(m.start_url, '/crm'); assert.equal(m.display, 'standalone');
  const i = await c.get(m.icons[0].src); assert.equal(i.status, 200); assert.equal(i.headers.get('content-type'), 'image/png');
  assert.equal((await c.get('/app-icon-7.png')).status, 404);
  assert.match(await html('/admin/app'), /Add to Home Screen/);
});

test('"Powered by" line can be switched off, copyright stays', async () => {
  assert.match(await html('/'), /Powered by <b>Netrunners/);
  await c.post('/admin/settings', { form: { brand_nrf: '0' } });
  for (const u of ['/', '/admin']) { const p = await html(u); assert.doesNotMatch(p, /Powered by <b>/, u); assert.match(p, /©/, u); }
  assert.doesNotMatch(await (await new Client(srv.base).get('/admin/login')).text(), /Powered by <b>/);
});

test('interface language is switched from the top bar and returns to the same page', async () => {
  assert.match(await html('/admin/listings'), /data-tb-lang/);
  const r = await c.post('/admin/lang', { form: { lang: 'ru' }, headers: { referer: srv.base + '/admin/analytics' } });
  assert.equal(r.headers.get('location'), '/admin/analytics');
  assert.match(await html('/admin/analytics'), /Инструкция и настройки для IT-специалиста/);
});
