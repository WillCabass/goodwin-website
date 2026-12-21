// Load test without extra tools: N parallel visitors hit typical pages for D seconds.
//   npm run test:load                         → local server at http://localhost:3000
//   BASE=http://localhost:3000 C=20 D=30 npm run test:load
// Don't point it at the live site with high C: on the 0.5 CPU Render plan that is a self-made DDoS.
// Exit code 1 if any 5xx/network error or p95 above P95_MAX ms (default 1500).
const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const C = Number(process.env.C || 10), D = Number(process.env.D || 20) * 1000, P95_MAX = Number(process.env.P95_MAX || 1500);

async function discover() {
  const paths = ['/', '/buy', '/rent', '/buy/condo', '/buy?sort=price_asc&page=2', '/projects', '/areas', '/ru', '/ru/buy', '/sitemap.xml'];
  try {
    const html = await (await fetch(BASE + '/buy')).text();
    paths.push(...[...new Set([...html.matchAll(/href="(\/property\/[^"?#]+)"/g)].map(m => m[1]))].slice(0, 15));
    const p = (await (await fetch(BASE + '/projects')).text()).match(/href="(\/projects\/[^"?#]+)"/);
    if (p) paths.push(p[1]);
  } catch (e) { console.error('Site not reachable at ' + BASE); process.exit(1); }
  return paths;
}

(async () => {
  const paths = await discover();
  const stats = new Map(paths.map(p => [p, []]));
  const errors = [];
  let n = 0;
  const end = Date.now() + D;
  const worker = async () => {
    while (Date.now() < end) {
      const p = paths[n++ % paths.length];
      const t = performance.now();
      try {
        const r = await fetch(BASE + p, { headers: { 'user-agent': 'goodwin-load-test' } });
        await r.arrayBuffer();
        if (r.status >= 500) errors.push(`${r.status} ${p}`);
      } catch (e) { errors.push(`${e.cause?.code || e.message} ${p}`); }
      stats.get(p).push(performance.now() - t);
    }
  };
  console.log(`Load test: ${C} parallel visitors × ${D / 1000}s on ${BASE} (${paths.length} URLs)…`);
  const t0 = Date.now();
  await Promise.all(Array.from({ length: C }, worker));
  const all = [...stats.values()].flat().sort((a, b) => a - b);
  const q = (a, x) => a.length ? Math.round(a[Math.min(a.length - 1, Math.floor(a.length * x))]) : 0;
  const rps = (all.length / ((Date.now() - t0) / 1000)).toFixed(1);
  console.log(`\nRequests: ${all.length}  (${rps}/s)   errors: ${errors.length}`);
  console.log(`Latency ms: p50 ${q(all, 0.5)}  p95 ${q(all, 0.95)}  p99 ${q(all, 0.99)}  max ${Math.round(all.at(-1) || 0)}`);
  console.log('\nSlowest pages (p95 ms):');
  for (const [p, a] of [...stats].map(([p, a]) => [p, a.sort((x, y) => x - y)]).sort((x, y) => q(y[1], 0.95) - q(x[1], 0.95)).slice(0, 6)) console.log(`  ${String(q(a, 0.95)).padStart(6)}  ${p}`);
  if (errors.length) console.log('\nErrors:\n  ' + [...new Set(errors)].slice(0, 20).join('\n  '));
  const fail = errors.length > 0 || q(all, 0.95) > P95_MAX;
  console.log(fail ? `\nFAILED (errors or p95 > ${P95_MAX} ms)` : '\nOK');
  process.exit(fail ? 1 : 0);
})();
