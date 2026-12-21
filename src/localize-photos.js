// Moves photos that still point to a remote URL (e.g. after `import:realgoodwin --remote-photos`)
// onto our own storage: download → WebP 1600/640 → update the same row. Safe to stop and re-run:
// only rows whose file starts with http(s) are touched, admin uploads are never changed.
//
//   npm run photos:localize [-- --concurrency 2] [--limit 100]
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR } = require('./db');
require('./lib/rg-sync').ensureSchema(); // listing_photos.source_url keeps the original URL for the daily sync

// one copy at a time (the daily sync starts this script after adding photos)
const LOCK = path.join(DATA_DIR, 'localize-photos.lock');
try {
  const pid = Number(fs.readFileSync(LOCK, 'utf8'));
  if (pid && pid !== process.pid) { process.kill(pid, 0); console.log(`photos:localize: already running (pid ${pid})`); process.exit(0); }
} catch { /* no lock or stale lock */ }
fs.writeFileSync(LOCK, String(process.pid));
process.on('exit', () => { try { if (Number(fs.readFileSync(LOCK, 'utf8')) === process.pid) fs.unlinkSync(LOCK); } catch {} });
const { processImage } = require('./lib/images');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const CONC = Number(opt('concurrency', 2));
const LIMIT = Number(opt('limit', 0)) || -1;

async function fetchBuf(url, tries = 3) {
  for (let a = 1; ; a++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (a >= tries) throw e;
      await new Promise(r => setTimeout(r, 1500 * a));
    }
  }
}

const pending = (skip) => [
  ...db.prepare(`SELECT 'listing' AS kind, id, file AS url FROM listing_photos WHERE file LIKE 'http%' ORDER BY listing_id, sort LIMIT ?`).all(LIMIT),
  ...db.prepare(`SELECT 'project' AS kind, id, cover AS url FROM projects WHERE cover LIKE 'http%' LIMIT ?`).all(LIMIT),
].filter(t => !skip.has(t.kind + t.id));
const setPhoto = db.prepare('UPDATE listing_photos SET file=?, source_url=COALESCE(source_url, file) WHERE id=? AND file=?');
const setCover = db.prepare('UPDATE projects SET cover=? WHERE id=? AND cover=?');

(async () => {
  const failedIds = new Set();
  let done = 0, failed = 0;
  const started = Date.now();
  // repeat while new remote photos keep appearing (e.g. the daily sync added some during a long copy)
  for (let round = 1; round <= 5; round++) {
    const tasks = pending(failedIds);
    if (!tasks.length) break;
    console.log(`photos:localize: ${tasks.length} remote photos, concurrency ${CONC}`);
    let i = 0;
    await Promise.all(Array.from({ length: CONC }, async () => {
      while (i < tasks.length) {
        const t = tasks[i++];
        try {
          const file = await processImage(await fetchBuf(t.url), t.kind === 'project' ? 'prj' : 'rg');
          (t.kind === 'listing' ? setPhoto : setCover).run(file, t.id, t.url);
        } catch (e) { failed++; failedIds.add(t.kind + t.id); }
        if (++done % 100 === 0) console.log(`photos:localize: ${done} done, failed ${failed}, ${Math.round((Date.now() - started) / 60000)} min`);
      }
    }));
    if (LIMIT > 0) break;
  }
  console.log(`photos:localize: finished ${done}, failed ${failed}`);
})().catch(e => { console.error(e); process.exit(1); });
