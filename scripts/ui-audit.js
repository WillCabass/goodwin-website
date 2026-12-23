#!/usr/bin/env node
/*
 * UI audit: opens every key page at common screen sizes and reports layout and
 * usability problems (horizontal scroll, elements sticking out of the screen,
 * small tap targets, tiny text, clipped text, broken images, JS errors,
 * overlapping fixed bars, missing labels). Saves screenshots and a report.
 *
 *   node scripts/ui-audit.js                       # against http://localhost:3000
 *   BASE=https://listings.netrunners.dev node scripts/ui-audit.js
 *   OUT=/tmp/audit ADMIN_EMAIL=… ADMIN_PASS=… node scripts/ui-audit.js
 *
 * Exit code is 0 even when problems are found; read report.md / report.json.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const OUT = process.env.OUT || path.join(process.cwd(), 'ui-audit-out');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@goodwin.local';
const ADMIN_PASS = process.env.ADMIN_PASS || 'goodwin2026';
const SHOTS = process.env.SHOTS !== '0';
const PERF = process.env.PERF !== '0';
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean); // e.g. ONLY=mobile-375,laptop-1280

const VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 568, mobile: true },
  { name: 'mobile-375', width: 375, height: 667, mobile: true },
  { name: 'mobile-414', width: 414, height: 896, mobile: true },
  { name: 'tablet-768', width: 768, height: 1024, mobile: true },
  { name: 'tablet-1024', width: 1024, height: 768, mobile: false },
  { name: 'laptop-1280', width: 1280, height: 800, mobile: false },
  { name: 'desktop-1440', width: 1440, height: 900, mobile: false },
  { name: 'desktop-1920', width: 1920, height: 1080, mobile: false },
];

// Speed on a phone over a slow mobile network (Lighthouse "slow 4G": 1.6 Mbps, 150 ms RTT, 4x CPU slowdown).
const PERF_PAGES = ['home', 'buy', 'listing', 'project', 'ru-home', 'areas'];
const LIMITS = { lcp: 4000, fcp: 3000, kb: 3000, ttfb: 1800, cls: 0.1 };
async function perfPass(browser, pages) {
  const rows = [];
  for (const [name, url] of pages.filter(p => PERF_PAGES.includes(p[0]))) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0, reqs = 0; const big = [];
    cdp.on('Network.loadingFinished', e => { bytes += e.encodedDataLength; reqs++; });
    cdp.on('Network.responseReceived', e => { const l = +(e.response.headers['content-length'] || e.response.headers['Content-Length'] || 0); if (l > 300 * 1024) big.push(`${e.response.url.replace(BASE, '').slice(0, 70)} (${Math.round(l / 1024)} KB)`); });
    await page.addInitScript(() => {
      window.__lcp = 0; window.__cls = 0;
      new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    try {
      await page.goto(BASE + url, { waitUntil: 'load', timeout: 90000 });
      await page.waitForTimeout(2500);
      const m = await page.evaluate(() => {
        const n = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        return { ttfb: Math.round(n.responseStart), fcp: Math.round(fcp ? fcp.startTime : 0), lcp: Math.round(window.__lcp), load: Math.round(n.loadEventEnd), cls: +window.__cls.toFixed(3), html: Math.round(n.encodedBodySize / 1024) };
      });
      rows.push({ name, url, ...m, kb: Math.round(bytes / 1024), reqs, big: [...new Set(big)].slice(0, 5) });
    } catch (e) { rows.push({ name, url, error: e.message.split('\n')[0] }); }
    await ctx.close();
  }
  return rows;
}

async function discover(page) {
  // Pick one real listing, project and area from the live data.
  const pick = async (url, re) => {
    try {
      await page.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const hrefs = await page.$$eval('a[href]', as => as.map(a => a.getAttribute('href')));
      return hrefs.find(h => re.test(h)) || null;
    } catch { return null; }
  };
  return {
    listing: await pick('/buy', /^\/property\/[^/?#]+$/),
    rental: await pick('/rent', /^\/property\/[^/?#]+$/),
    project: await pick('/projects', /^\/projects\/[^/?#]+$/),
  };
}

function pageList(found) {
  const p = [
    ['home', '/'], ['buy', '/buy'], ['rent', '/rent'], ['buy-condo-jomtien', '/buy/condo/jomtien'],
    ['projects', '/projects'], ['areas', '/areas'], ['about', '/about'], ['guide', '/guide'],
    ['contact', '/contact'], ['list-property', '/list-your-property'], ['favorites', '/favorites'],
    ['compare', '/compare'], ['collection-hot', '/collections/hot'], ['404', '/no-such-page-xyz'],
    ['ru-home', '/ru'], ['ru-buy', '/ru/buy'], ['ru-contact', '/ru/contact'],
    ['th-home', '/th'], ['th-buy', '/th/buy'],
  ];
  if (found.listing) p.push(['listing', found.listing], ['ru-listing', '/ru' + found.listing], ['th-listing', '/th' + found.listing]);
  if (found.rental) p.push(['listing-rent', found.rental]);
  if (found.project) p.push(['project', found.project]);
  return p;
}
const ADMIN_PAGES = [
  ['admin-login', '/admin/login', false], ['admin-dashboard', '/admin', true], ['admin-listings', '/admin/listings', true],
  ['admin-listing-new', '/admin/listings/new', true], ['admin-leads', '/admin/leads', true], ['admin-settings', '/admin/settings', true],
];

// Runs inside the page. Returns a list of {type, severity, msg, sel}.
function inPageChecks(opts) {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const sel = el => {
    if (!el || !el.tagName) return '';
    let s = el.tagName.toLowerCase();
    if (el.id) return s + '#' + el.id;
    const c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3);
    if (c.length) s += '.' + c.join('.');
    const p = el.parentElement;
    if (p && p !== document.body) {
      const pc = (p.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean)[0];
      s = (p.id ? p.tagName.toLowerCase() + '#' + p.id : p.tagName.toLowerCase() + (pc ? '.' + pc : '')) + ' > ' + s;
    }
    return s;
  };
  const visible = el => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // Is the element inside a horizontally scrollable / clipping container (carousel)?
  const inScroller = el => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(cs.overflowX)) return true;
      if (cs.position === 'fixed') return true;
    }
    return false;
  };

  // 1. Horizontal scroll of the whole page
  const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  if (sw > vw + 1) out.push({ type: 'h-scroll', severity: 'high', msg: `Page scrolls sideways: content ${sw}px wide, screen ${vw}px` });

  const all = Array.from(document.body.querySelectorAll('*'));
  let offCount = 0;
  for (const el of all) {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'svg', 'path', 'OPTION'].includes(el.tagName)) continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    // 2. Elements sticking out of the screen (not inside carousels)
    if ((r.right > vw + 2 || r.left < -2) && r.width < vw * 3 && !inScroller(el) && offCount < 8) {
      // report only the outermost offender
      const par = el.parentElement && el.parentElement.getBoundingClientRect();
      if (!par || !(par.right > vw + 2 || par.left < -2)) {
        offCount++;
        out.push({ type: 'off-screen', severity: 'high', msg: `Sticks out of screen (left ${Math.round(r.left)}, right ${Math.round(r.right)} of ${vw})`, sel: sel(el) });
      }
    }
    // 3. Clipped text: overflow hidden + text wider than the box, without ellipsis
    const cs = getComputedStyle(el);
    if ((cs.overflowX === 'hidden' || cs.overflow === 'hidden') && el.children.length === 0 && el.textContent.trim().length > 2 &&
        el.scrollWidth > el.clientWidth + 2 && cs.textOverflow !== 'ellipsis' && !inScroller(el.parentElement || el)) {
      out.push({ type: 'clipped-text', severity: 'medium', msg: `Text cut off: "${el.textContent.trim().slice(0, 40)}"`, sel: sel(el) });
    }
    // 4. Tiny text
    if (el.children.length === 0 && el.textContent.trim().length > 1) {
      const fs = parseFloat(cs.fontSize);
      if (fs < 11) out.push({ type: 'tiny-text', severity: 'low', msg: `Font ${fs}px: "${el.textContent.trim().slice(0, 30)}"`, sel: sel(el) });
    }
  }

  // 5. Small tap targets on touch screens (WCAG 2.2 min 24px; recommend 44)
  if (opts.mobile) {
    const targets = document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], label[for]');
    let n = 0;
    for (const el of targets) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > document.documentElement.scrollHeight) continue;
      // inline text links inside paragraphs are fine
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p, li, td')) continue;
      const tiny = r.width < 24 && r.height < 24, thin = Math.min(r.width, r.height) < 24 && Math.max(r.width, r.height) < 44;
      if ((tiny || thin) && n < 15) {
        if (el.tagName === 'INPUT' && /checkbox|radio/.test(el.type) && el.closest('label')) continue;
        n++;
        out.push({ type: 'small-target', severity: tiny ? 'medium' : 'low', msg: `Tap target ${Math.round(r.width)}×${Math.round(r.height)}px`, sel: sel(el) });
      }
    }
  }

  // 6. Broken images
  for (const img of document.images) {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src') && img.loading !== 'lazy' && !(opts.skipTiles && img.classList.contains('leaflet-tile')))
      out.push({ type: 'broken-img', severity: 'medium', msg: `Image did not load: ${img.getAttribute('src').slice(0, 80)}`, sel: sel(img) });
    if (!img.hasAttribute('alt')) out.push({ type: 'a11y', severity: 'low', msg: 'Image without alt', sel: sel(img) });
  }

  // 7. Inputs without a label / buttons without accessible name
  for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=submit]), select, textarea')) {
    if (!visible(el)) continue;
    const named = el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title');
    if (!named) out.push({ type: 'a11y', severity: 'low', msg: `Field without label (${el.name || el.type})`, sel: sel(el) });
  }
  for (const el of document.querySelectorAll('button, a[href]')) {
    if (!visible(el)) continue;
    if (!el.textContent.trim() && !el.getAttribute('aria-label') && !el.getAttribute('title') && !el.querySelector('img[alt]:not([alt=""])'))
      out.push({ type: 'a11y', severity: 'low', msg: 'Button/link without text or aria-label', sel: sel(el) });
  }

  // 8. Fixed bars covering too much of a phone screen (top-level fixed elements only, scrolled down)
  if (opts.mobile) {
    const bands = [];
    for (const el of all) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' || !visible(el)) continue;
      if (el.parentElement && el.parentElement.closest('*') && (() => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).position === 'fixed') return true; return false; })()) continue;
      const r = el.getBoundingClientRect();
      if (r.width < vw * 0.6 || r.height >= vh * 0.9) continue; // open drawers / overlays are intentional
      bands.push([Math.max(r.top, 0), Math.min(r.bottom, vh)]);
    }
    bands.sort((a, b) => a[0] - b[0]);
    let covered = 0, end = -1;
    for (const [t, b] of bands) { if (b <= end) continue; covered += b - Math.max(t, end); end = b; }
    if (covered > vh * 0.3) out.push({ type: 'fixed-bars', severity: 'medium', msg: `Fixed bars cover ${Math.round(covered / vh * 100)}% of the screen` });
  }

  // 9. Viewport meta
  if (!document.querySelector('meta[name=viewport]')) out.push({ type: 'meta', severity: 'high', msg: 'No <meta name=viewport>' });
  return out;
}

async function auditPage(page, name, url, vp, report) {
  const errors = [];
  const onErr = e => errors.push(String(e.message || e).slice(0, 200));
  const onConsole = m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); };
  page.on('pageerror', onErr); page.on('console', onConsole);
  let status = 0;
  try {
    const resp = await page.goto(BASE + url, { waitUntil: 'networkidle', timeout: 45000 });
    status = resp ? resp.status() : 0;
  } catch (e) {
    try { await page.waitForLoadState('domcontentloaded'); } catch {}
    errors.push('Navigation: ' + e.message.split('\n')[0]);
  }
  // trigger lazy content
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise(r => setTimeout(r, 120)); } window.scrollTo({ top: 0, behavior: 'instant' }); }).catch(() => {});
  await page.waitForTimeout(300);
  let issues = await page.evaluate(inPageChecks, { mobile: vp.mobile, skipTiles: process.env.SKIP_MAP_TILES === '1' }).catch(e => [{ type: 'audit-error', severity: 'low', msg: e.message }]);
  if (status >= 500 || (status >= 400 && name !== '404')) issues.unshift({ type: 'http', severity: 'high', msg: `HTTP ${status}` });
  for (const e of [...new Set(errors)]) {
    if (/favicon|ERR_BLOCKED_BY_CLIENT|googletagmanager|ERR_TUNNEL_CONNECTION_FAILED|openstreetmap|facebook|yandex|mc\.yandex|Failed to load resource.*(analytics|gtag)/i.test(e)) continue;
    if (name === '404' && /status of 404/.test(e)) continue;
    issues.push({ type: 'js-error', severity: 'medium', msg: e });
  }
  page.off('pageerror', onErr); page.off('console', onConsole);
  let shot = null;
  if (SHOTS) {
    shot = `${vp.name}/${name}.jpg`;
    fs.mkdirSync(path.join(OUT, vp.name), { recursive: true });
    await page.screenshot({ path: path.join(OUT, shot), fullPage: true, type: 'jpeg', quality: 60 }).catch(() => { shot = null; });
  }
  report.push({ page: name, url, viewport: vp.name, status, issues, shot });
}

// Interactive checks: mobile menu and filter dropdowns must open and fit the screen.
async function interactions(page, vp, report) {
  const add = (name, issues) => report.push({ page: name, url: '', viewport: vp.name, status: 200, issues, shot: null });
  await page.goto(BASE + '/', { waitUntil: 'networkidle' }).catch(() => {});
  const burger = await page.$('[data-menu]');
  if (burger && await burger.isVisible()) {
    await burger.click();
    await page.waitForTimeout(400);
    const res = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth, vh = innerHeight;
      const links = Array.from(document.querySelectorAll('nav a, [data-menu-panel] a, .mnav a, .drawer a')).filter(a => { const r = a.getBoundingClientRect(); return r.width && r.height && r.top < vh && r.bottom > 0 && r.left < vw && r.right > 0; });
      return { links: links.length, sw: document.documentElement.scrollWidth, vw };
    });
    const iss = [];
    if (res.links < 3) iss.push({ type: 'menu', severity: 'high', msg: `Mobile menu opened but only ${res.links} links visible` });
    if (res.sw > res.vw + 1) iss.push({ type: 'h-scroll', severity: 'high', msg: 'Page scrolls sideways with the menu open' });
    if (SHOTS) { fs.mkdirSync(path.join(OUT, vp.name), { recursive: true }); await page.screenshot({ path: path.join(OUT, vp.name, 'menu-open.jpg'), type: 'jpeg', quality: 60 }); }
    add('menu-open', iss);
  }
  await page.goto(BASE + '/buy', { waitUntil: 'networkidle' }).catch(() => {});
  const btns = await page.$$('[data-dd-btn]');
  for (let i = 0; i < Math.min(btns.length, 6); i++) {
    const b = btns[i];
    if (!(await b.isVisible())) continue;
    const label = ((await b.textContent()) || '').trim().slice(0, 20);
    await b.click().catch(() => {});
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const p = Array.from(document.querySelectorAll('[data-dd-pan]')).find(x => { const cs = getComputedStyle(x); const r = x.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; });
      if (!p) return null;
      const b = p.getBoundingClientRect();
      return { l: b.left, r: b.right, t: b.top, b: b.bottom, vw: document.documentElement.clientWidth, vh: innerHeight, sh: p.scrollHeight, ch: p.clientHeight, oy: getComputedStyle(p).overflowY };
    });
    const iss = [];
    if (!r) iss.push({ type: 'filter', severity: 'high', msg: `Filter "${label}" did not open` });
    else {
      if (r.l < -1 || r.r > r.vw + 1) iss.push({ type: 'filter', severity: 'high', msg: `Filter "${label}" panel sticks out of screen (${Math.round(r.l)}..${Math.round(r.r)} of ${r.vw})` });
      if (r.b > r.vh + 1 && !/(auto|scroll)/.test(r.oy) && vp.mobile) iss.push({ type: 'filter', severity: 'medium', msg: `Filter "${label}" panel taller than screen and does not scroll` });
    }
    if (iss.length && SHOTS) await page.screenshot({ path: path.join(OUT, vp.name, `filter-${i}.jpg`), type: 'jpeg', quality: 60 }).catch(() => {});
    add(`filter-${i}-${label}`, iss);
    await page.keyboard.press('Escape').catch(() => {});
    const close = await page.$('[data-dd-pan] [data-dd-close]:visible');
    if (close) await close.click().catch(() => {});
    await page.waitForTimeout(150);
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  const probe = await browser.newPage();
  const found = await discover(probe);
  await probe.close();
  const pages = pageList(found);

  for (const vp of VIEWPORTS.filter(v => !ONLY.length || ONLY.includes(v.name))) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile && vp.width < 768, hasTouch: vp.mobile, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    for (const [name, url] of pages) await auditPage(page, name, url, vp, report);
    await interactions(page, vp, report);
    // Admin: log in once per viewport
    if (['mobile-375', 'tablet-768', 'laptop-1280'].includes(vp.name)) {
      await auditPage(page, 'admin-login', '/admin/login', vp, report);
      try {
        await page.fill('input[name=email]', ADMIN_EMAIL);
        await page.fill('input[name=password]', ADMIN_PASS);
        await Promise.all([page.waitForNavigation({ timeout: 15000 }), page.click('form[action="/admin/login"] button[type=submit]')]);
        for (const [name, url, auth] of ADMIN_PAGES) if (auth) await auditPage(page, name, url, vp, report);
      } catch (e) { report.push({ page: 'admin', url: '/admin/login', viewport: vp.name, status: 0, issues: [{ type: 'admin', severity: 'low', msg: 'Admin login skipped: ' + e.message.split('\n')[0] }], shot: null }); }
    }
    await ctx.close();
  }
  const perf = PERF ? await perfPass(browser, pages) : [];
  for (const r of perf) {
    const iss = [];
    if (r.error) iss.push({ type: 'speed', severity: 'high', msg: 'Did not load on slow 4G: ' + r.error });
    else {
      if (r.lcp > LIMITS.lcp) iss.push({ type: 'speed', severity: r.lcp > 6000 ? 'high' : 'medium', msg: `Slow main content on phone/slow 4G: LCP ${(r.lcp / 1000).toFixed(1)} s (goal < 2.5 s, max ${LIMITS.lcp / 1000} s)` });
      if (r.kb > LIMITS.kb) iss.push({ type: 'speed', severity: 'medium', msg: `Heavy page: ${r.kb} KB downloaded (goal < ${LIMITS.kb} KB)` });
      if (r.ttfb > LIMITS.ttfb) iss.push({ type: 'speed', severity: 'medium', msg: `Server answers slowly: TTFB ${r.ttfb} ms` });
      if (r.cls > LIMITS.cls) iss.push({ type: 'speed', severity: 'medium', msg: `Layout jumps while loading: CLS ${r.cls}` });
    }
    report.push({ page: r.name, url: r.url, viewport: 'phone-slow4g', status: 200, issues: iss, shot: null });
  }
  await browser.close();

  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ base: BASE, date: new Date().toISOString(), results: report, perf }, null, 2));

  // Markdown summary: group identical issues across viewports
  const groups = new Map();
  for (const r of report) for (const i of r.issues) {
    const k = `${i.severity}|${i.type}|${r.page}|${i.msg.replace(/\d+px|\d+%|\(left.*\)|\d+\.\.\d+ of \d+|content \d+/g, '#')}|${i.sel || ''}`;
    if (!groups.has(k)) groups.set(k, { ...i, page: r.page, url: r.url, vps: [], shot: r.shot, example: i.msg });
    groups.get(k).vps.push(r.viewport);
  }
  const order = { high: 0, medium: 1, low: 2 };
  const list = [...groups.values()].sort((a, b) => order[a.severity] - order[b.severity] || a.type.localeCompare(b.type) || a.page.localeCompare(b.page));
  const count = s => list.filter(x => x.severity === s).length;
  let md = `# UI audit — ${BASE}\n\n${new Date().toISOString()}\n\nPages: ${pages.length} public + admin · Screens: ${VIEWPORTS.map(v => v.width + '×' + v.height).join(', ')}\n\n`;
  md += `**High: ${count('high')} · Medium: ${count('medium')} · Low: ${count('low')}**\n\n`;
  for (const s of ['high', 'medium', 'low']) {
    const items = list.filter(x => x.severity === s);
    if (!items.length) continue;
    md += `## ${s.toUpperCase()}\n\n`;
    for (const x of items) md += `- [${x.type}] **${x.page}** (${x.url || 'interaction'}) — ${x.example}${x.sel ? ` — \`${x.sel}\`` : ''} — screens: ${x.vps.join(', ')}\n`;
    md += '\n';
  }
  if (perf.length) {
    md += `## Speed (phone, slow 4G 1.6 Mbps / 150 ms, CPU ×4)\n\n| Page | TTFB | FCP | LCP | Load | CLS | KB | Requests |\n|---|---|---|---|---|---|---|---|\n`;
    for (const r of perf) md += r.error ? `| ${r.name} | error: ${r.error} |||||||\n` : `| ${r.name} | ${r.ttfb} ms | ${(r.fcp / 1000).toFixed(1)} s | ${(r.lcp / 1000).toFixed(1)} s | ${(r.load / 1000).toFixed(1)} s | ${r.cls} | ${r.kb} | ${r.reqs} |\n`;
    const bigs = [...new Set(perf.flatMap(r => r.big || []))];
    if (bigs.length) md += `\nLargest files (>300 KB):\n${bigs.map(b => '- ' + b).join('\n')}\n`;
  }
  fs.writeFileSync(path.join(OUT, 'report.md'), md);
  console.log(md.split('\n').slice(0, 8).join('\n'));
  console.log(`\nReport: ${path.join(OUT, 'report.md')}`);
})().catch(e => { console.error(e); process.exit(1); });
