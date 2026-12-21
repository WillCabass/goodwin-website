// Crawls the public site (EN + RU) and the whole admin as an administrator.
// Fails on any 5xx, any broken internal link (4xx) and any page without basic SEO tags.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client, links } = require('./helpers');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });

const SKIP = [/^\/admin\/(logout|auth\/)/, /\/logout/, /^\/account\/(logout|signout)/, /[?&](delete|remove)=/, /\/(delete|remove)(\/|$|\?)/];
const MAX = Number(process.env.CRAWL_MAX || 700);

async function crawl(client, starts, allow) {
  const seen = new Map(); // url -> status
  const from = new Map();
  const queue = [...starts];
  while (queue.length && seen.size < MAX) {
    const url = queue.shift();
    if (seen.has(url) || SKIP.some(r => r.test(url))) continue;
    const res = await client.get(url);
    seen.set(url, res.status);
    const ct = res.headers.get('content-type') || '';
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (loc) { const u = new URL(loc, srv.base + url); if (u.origin === srv.base && !seen.has(u.pathname + u.search)) { queue.push(u.pathname + u.search); from.set(u.pathname + u.search, url); } }
      continue;
    }
    if (!ct.includes('text/html')) { await res.arrayBuffer(); continue; }
    const html = await res.text();
    for (const l of links(html, srv.base + url, srv.base)) {
      if (!seen.has(l) && allow(l)) { queue.push(l); if (!from.has(l)) from.set(l, url); }
    }
  }
  return { seen, from };
}

test('public site: no server errors, no broken internal links', async () => {
  const c = new Client(srv.base);
  const isAsset = l => /^\/(css|js|img|fonts|uploads|vendor|media)\//.test(l) || /\.(css|js|png|jpe?g|webp|svg|ico|woff2?)(\?|$)/.test(l);
  const { seen, from } = await crawl(c, ['/', '/ru', '/sitemap.xml', '/robots.txt'], l => !l.startsWith('/admin') && !/^\/(api|mcp)\b/.test(l) && (!/[?&]page=\d{2,}/.test(l)));
  const bad = [...seen].filter(([u, s]) => s >= 400 && !(s === 404 && u === '/does-not-exist'));
  if (process.env.CRAWL_DEBUG) console.log('public crawled', seen.size);
  assert.ok(seen.size > 50, `crawled only ${seen.size} URLs`);
  assert.deepEqual(bad.map(([u, s]) => `${s} ${u}  (linked from ${from.get(u)})`), [], 'broken URLs');
  assert.ok([...seen.keys()].some(isAsset), 'assets were checked');
});

test('every sitemap URL answers 200', async () => {
  const c = new Client(srv.base);
  const idx = await (await c.get('/sitemap.xml')).text();
  let locs = [...idx.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const nested = locs.filter(l => /sitemap[^/]*\.xml/.test(l));
  for (const n of nested) {
    const xml = await (await c.get(new URL(n).pathname)).text();
    locs.push(...[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]));
  }
  locs = locs.filter(l => !nested.includes(l));
  assert.ok(locs.length > 20, 'sitemap has URLs');
  const bad = [];
  for (const l of locs) {
    const u = new URL(l);
    const r = await c.get(u.pathname + u.search);
    if (r.status !== 200) bad.push(`${r.status} ${u.pathname}`);
    await r.arrayBuffer();
  }
  assert.deepEqual(bad, []);
});

test('public HTML pages carry title, description, canonical, lang and one h1', async () => {
  const c = new Client(srv.base);
  const pages = ['/', '/ru', '/buy', '/rent', '/ru/buy', '/areas', '/projects', '/about', '/guide', '/contact', '/list-your-property', '/privacy'];
  const prop = (await (await c.get('/buy')).text()).match(/href="(\/property\/[^"?]+)"/);
  if (prop) pages.push(prop[1]);
  const problems = [];
  for (const p of pages) {
    const r = await c.get(p);
    if (r.status !== 200) { problems.push(`${p}: ${r.status}`); continue; }
    const h = await r.text();
    if (!/<title>[^<]{5,}<\/title>/.test(h)) problems.push(`${p}: no <title>`);
    if (!/<meta name="description" content="[^"]{20,}"/.test(h)) problems.push(`${p}: no meta description`);
    if (!/<link rel="canonical" href="[^"]+"/.test(h)) problems.push(`${p}: no canonical`);
    if (!/<html[^>]+lang="(en|ru)"/.test(h)) problems.push(`${p}: no <html lang>`);
    if (!/hreflang="ru"/.test(h)) problems.push(`${p}: no hreflang`);
    const h1 = (h.match(/<h1[\s>]/g) || []).length;
    if (h1 !== 1) problems.push(`${p}: ${h1} <h1>`);
  }
  assert.deepEqual(problems, []);
});

test('unknown page: 404 status with the site layout', async () => {
  const c = new Client(srv.base);
  for (const p of ['/does-not-exist', '/ru/does-not-exist', '/property/no-such-listing']) {
    const r = await c.get(p);
    assert.equal(r.status, 404, p);
    assert.match(await r.text(), /<html/);
  }
});

test('admin: every screen opens for an administrator without errors', async () => {
  const c = new Client(srv.base);
  await c.login();
  const { seen, from } = await crawl(c, ['/admin'], l => l.startsWith('/admin'));
  const bad = [...seen].filter(([, s]) => s >= 500 || s === 404);
  if (process.env.CRAWL_DEBUG) console.log('admin crawled', seen.size);
  assert.ok(seen.size > 30, `crawled only ${seen.size} admin URLs`);
  assert.deepEqual(bad.map(([u, s]) => `${s} ${u}  (from ${from.get(u)})`), []);
  assert.doesNotMatch(srv.log(), /TypeError|ReferenceError|SqliteError/, 'no errors logged');
});
