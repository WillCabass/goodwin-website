// Languages and SEO texts: phrase patterns, Russian CMS and CRM, page titles, descriptions, old blog redirects.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Client } = require('./helpers');

let srv, site, admin;
const page = async (c, url) => { const r = await c.get(url); assert.equal(r.status, 200, url); return r.text(); };
const title = html => html.match(/<title>([^<]*)</)[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const desc = html => (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
const visible = html => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '\n').replace(/[ \t]+/g, ' ');

before(async () => {
  srv = await startServer();
  site = new Client(srv.base);
  admin = new Client(srv.base); await admin.login();
  await admin.post('/admin/lang', { form: { lang: 'ru' } });
});
after(async () => { await srv.stop(); });

test('phrases with numbers and names are translated, word forms included', () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gw-i18n-'));
  const { translateHtml, uiClient, stats } = require('../src/lib/ui-i18n');
  const ru = s => translateHtml(`<p>${s}</p>`, 'ru').slice(3, -4);
  assert.equal(ru('1 new lead'), '1 новая заявка');
  assert.equal(ru('3 new leads'), '3 новые заявки');
  assert.equal(ru('12 new leads'), '12 новых заявок');
  assert.equal(ru('Good morning, Anna'), 'Доброе утро, Anna');
  assert.equal(ru('No such phrase here'), 'No such phrase here');
  assert.match(translateHtml(`<a onclick="return confirm('Delete this photo?')">x</a>`, 'ru'), /confirm\('Удалить это фото\?'\)/);
  assert.equal(translateHtml('<option selected>published</option>', 'ru'), '<option selected value="published">опубликован</option>');
  // a name inside a phrase cannot break out of the page or of the script
  assert.ok(!ru('Good morning, &lt;img src=x&gt;').includes('<img'));
  assert.ok(!translateHtml(`<a onclick="return confirm('Disconnect “a&#39;b”?')">x</a>`, 'ru').includes("a'b"));
  const w = {}; new Function('window', uiClient('ru'))(w);
  assert.equal(w.UT('Moved to {}', 'X'), 'Перенесено: X');
  assert.equal(w.UT('unknown'), 'unknown');
  assert.ok(stats('ru').done / stats('ru').total > 0.99, `untranslated CMS phrases: ${stats('ru').missing}`);
});

test('Russian dashboard and CRM have no English headings', async () => {
  const text = visible(await page(admin, '/admin'));
  for (const s of ['Good morning', 'Good afternoon', 'Good evening', 'What to do today', 'Sales funnel', 'Agent rating', 'Catalogue quality', 'System status', 'Latest leads']) assert.ok(!text.includes(s), s);
  assert.ok(text.includes('Воронка продаж'));
  assert.ok(visible(await page(admin, '/crm')).includes('Квалифицирован'));
});

test('AI summary without a key is in Russian too', async () => {
  const j = await (await admin.post('/admin/dashboard/brief', { json: { force: 1, lang: 'ru' } })).json();
  assert.ok(j.ok && j.brief.focus.length);
  for (const f of j.brief.focus) assert.match(f.text, /[а-я]/i);
});

test('listing title has type, area, deal and price, and differs by language', async () => {
  const href = (await page(site, '/buy')).match(/href="(\/property\/[^"?#]+)"/)[1];
  const en = title(await page(site, href)), ru = title(await page(site, '/ru' + href)), th = title(await page(site, '/th' + href));
  assert.match(en, /for sale/i); assert.match(en, /฿/);
  assert.match(ru, /[а-я]/i); assert.match(ru, /฿/);
  assert.match(th, /[\u0e00-\u0e7f]/);
});

test('fixed pages have their own meta descriptions in every language', async () => {
  for (const l of ['', '/ru', '/th']) {
    const all = [];
    for (const p of ['/projects', '/contact', '/list-your-property', '/guide', '/agents', '/areas']) all.push(desc(await page(site, l + p)));
    assert.ok(all.every(d => d.length > 60), l + ' short description');
    assert.equal(new Set(all).size, all.length, l + ' repeated description');
  }
});

test('old blog articles lead to the matching section', async () => {
  for (const [from, to] of [
    ['/articles/how-to-buy-property-in-pattaya-as-a-foreigner-in-2026', '/guide'],
    ['/articles/cost-of-buying-property-in-pattaya-taxes-fees-and-transfer-costs-2026', '/guide'],
    ['/articles/best-areas-to-buy-a-property-in-pattaya', '/areas'],
  ]) {
    const r = await site.get(from);
    assert.equal(r.status, 301, from);
    assert.equal(new URL(r.headers.get('location'), srv.base).pathname, to);
  }
});
