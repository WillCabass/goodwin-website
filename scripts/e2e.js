// Browser end-to-end check before release (Playwright + axe-core, not app dependencies):
//   npm i --no-save playwright axe-core && npx playwright install chromium   (once)
//   npm run test:e2e                 → boots a fresh seeded server and checks it
//   BASE=https://site npm run test:e2e   → checks a running site (read-only: no form posts)
// Fails on: JS errors in the console, failed same-site requests, a lead form that doesn't save,
// pages wider than the phone screen, and critical or serious accessibility problems (axe, WCAG 2 A/AA).
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { startServer } = require('../test/helpers');

const PAGES = ['/', '/buy', '/rent', '/buy/condo', '/projects', '/areas', '/about', '/guide', '/contact', '/list-your-property', '/tools', '/ru', '/ru/buy', '/buy?view=map'];
const VIEWPORTS = { desktop: { width: 1366, height: 860 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true } };

(async () => {
  const live = !!process.env.BASE;
  const srv = live ? null : await startServer();
  const base = (process.env.BASE || srv.base).replace(/\/$/, '');
  const browser = await chromium.launch();
  const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  const errors = [], warnings = [];
  const host = new URL(base).host;

  try {
    // a listing page from the search results
    const probe = await browser.newPage();
    await probe.goto(base + '/buy');
    const prop = await probe.$eval('a[href*="/property/"]', a => new URL(a.href).pathname).catch(() => null);
    await probe.close();
    const pages = prop ? [...PAGES, prop] : PAGES;

    for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
      // reduced motion: scroll-reveal animations would otherwise be caught half-faded by the contrast check
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, reducedMotion: 'reduce' });
      for (const p of pages) {
        const page = await ctx.newPage();
        const where = `[${vpName}] ${p}`;
        page.on('pageerror', e => errors.push(`${where}: JS error: ${e.message}`));
        page.on('console', m => { if (m.type() === 'error' && !/tile\.openstreetmap|Failed to load resource.*(googletagmanager|facebook|openstreetmap)/i.test(m.text())) errors.push(`${where}: console: ${m.text()}`); });
        page.on('requestfailed', r => { const u = new URL(r.url()); if (u.host === host && !/aborted/i.test(r.failure()?.errorText || '')) errors.push(`${where}: request failed ${u.pathname}: ${r.failure()?.errorText}`); });
        page.on('response', r => { const u = new URL(r.url()); if (u.host === host && r.status() >= 400 && !u.pathname.startsWith('/api/track')) errors.push(`${where}: ${r.status()} ${u.pathname}`); });
        const res = await page.goto(base + p, { waitUntil: 'load' });
        if (!res || res.status() !== 200) errors.push(`${where}: status ${res && res.status()}`);
        await page.waitForTimeout(300);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 2) errors.push(`${where}: page is ${overflow}px wider than the screen (horizontal scroll)`);
        if (vpName === 'desktop' || p === '/') {
          await page.addScriptTag({ content: axeSrc });
          const r = await page.evaluate(() => window.axe.run({ exclude: [['.ft-big']] }, { runOnly: ['wcag2a', 'wcag2aa'] })); // .ft-big = decorative watermark
          for (const v of r.violations) {
            const line = `${where}: a11y ${v.impact} ${v.id} — ${v.help} (${v.nodes.length}× e.g. ${v.nodes[0].target.join(' ')})`;
            (v.impact === 'critical' || v.impact === 'serious' ? errors : warnings).push(line);
          }
        }
        await page.close();
      }
      await ctx.close();
    }

    if (!live) {
      // lead form on a listing page → lead in the database
      const ctx = await browser.newContext({ viewport: VIEWPORTS.desktop });
      const page = await ctx.newPage();
      await page.goto(base + (prop || '/contact'));
      const form = page.locator('form[data-lead]').first();
      await form.locator('input[name=name]').fill('E2E Test');
      await form.locator('input[name=phone]').fill('+66 81 234 5678');
      await form.locator('button[type=submit]').click();
      await form.locator('.form-ok').waitFor({ state: 'visible', timeout: 5000 }).catch(() => errors.push('lead form: no success message'));
      const Database = require('better-sqlite3');
      const d = new Database(path.join(srv.dataDir, 'site.db'), { readonly: true });
      const lead = d.prepare("SELECT * FROM leads WHERE phone='+66 81 234 5678'").get();
      d.close();
      if (!lead) errors.push('lead form: lead not saved');
      else if (prop && !lead.listing_id) errors.push('lead form: listing not attached to the lead');

      // admin sign-in through the real form, dashboard renders without JS errors
      const adm = await ctx.newPage();
      adm.on('pageerror', e => errors.push(`admin: JS error: ${e.message}`));
      await adm.goto(base + '/admin/login');
      await adm.fill('input[name=email]', 'admin@goodwin.local');
      await adm.fill('input[name=password]', 'goodwin2026');
      await Promise.all([adm.waitForNavigation(), adm.click('form[method=post] button[type=submit]')]);
      if (!/\/admin(\/|$)/.test(new URL(adm.url()).pathname) || /login/.test(adm.url())) errors.push('admin: sign-in through the form failed: ' + adm.url());
      for (const p of ['/admin', '/admin/listings', '/admin/leads', '/admin/settings']) { await adm.goto(base + p); await adm.waitForTimeout(200); }

      // guided tours (src/lib/admin-tour.js): in both views every step finds its place on the new screens
      const state = await ctx.storageState();
      for (const mode of ['basic', 'pro']) {
        await ctx.request.post(base + '/admin/mode', { form: { mode }, headers: { origin: base } });
        const all = (await (await ctx.request.get(base + '/admin/tour.json')).json()).steps.length;
        for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
          const tc = await browser.newContext({ storageState: { cookies: state.cookies, origins: [] }, viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, reducedMotion: 'reduce' });
          const t = await tc.newPage();
          const where = `tour ${mode} [${vpName}]`;
          t.on('pageerror', e => errors.push(`${where}: JS error: ${e.message}`));
          await t.goto(base + '/admin');
          await t.click('.gt [data-gt=start]', { timeout: 5000 });
          for (let n = 1; n <= all; n++) {
            const ok = await t.waitForFunction(n => parseInt((document.querySelector('.gt-n') || {}).textContent, 10) === n, n, { timeout: 8000 }).catch(() => null);
            if (!ok) { errors.push(`${where}: step ${n} of ${all} is not shown (target not found?), page ${new URL(t.url()).pathname}`); break; }
            await t.waitForTimeout(30);
            const bad = await t.evaluate(() => {
              const c = document.querySelector('.gt-card').getBoundingClientRect(), el = document.querySelector('.gt-hole'), h = el.getBoundingClientRect();
              if (c.left < 0 || c.top < 0 || c.right > innerWidth + 1 || c.bottom > innerHeight + 1) return 'the bubble leaves the screen';
              return !el.hidden && c.left < h.right && h.left < c.right && c.top < h.bottom && h.top < c.bottom ? 'the bubble covers its target' : '';
            });
            if (bad) errors.push(`${where}: step ${n} "${await t.textContent('.gt-t')}": ${bad}`);
            await t.click('.gt [data-gt=next], .gt [data-gt=finish]');
          }
          await tc.close();
          await ctx.request.post(base + '/admin/tour', { data: { done: 0, tour: mode }, headers: { origin: base } });
        }
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    if (srv) await srv.stop();
  }

  const uniq = a => [...new Set(a)];
  if (warnings.length) console.log(`\nWarnings (${uniq(warnings).length}):\n  ` + uniq(warnings).join('\n  '));
  if (errors.length) { console.error(`\nE2E FAILED (${uniq(errors).length}):\n  ` + uniq(errors).join('\n  ')); process.exit(1); }
  console.log('\nE2E OK');
})().catch(e => { console.error(e); process.exit(1); });
