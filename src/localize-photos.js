// Moves photos that still point to a remote URL (e.g. after `import:realgoodwin --remote-photos`)
// onto our own storage: download → WebP 1600/640 → update the same row. Safe to stop and re-run:
// only rows whose file starts with http(s) are touched, admin uploads are never changed.
//
// Second pass: photos copied before our own watermark existed still carry the old site's big one. They are
// downloaded again from the same URL, cleaned (src/lib/watermark.js) and replaced; covers of listings on the site go first.
// If the old CDN does not answer, the existing copy stays.
//
//   npm run photos:localize [-- --concurrency 1] [--limit 100]
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR } = require('./db');
require('./lib/rg-sync').ensureSchema(); // listing_photos.source_url keeps the original URL for the daily sync

// one copy at a time (the daily sync starts this script after adding photos)
// The lock lives on the persistent disk, so after a deploy it can name a process of the old container. That number is
// often taken by something else by then (even by a thread of the web server), so check what the process really is.
const LOCK = path.join(DATA_DIR, 'localize-photos.lock');
function isCopy(pid) {
  if (fs.existsSync('/proc/self/cmdline')) return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('localize-photos');
  process.kill(pid, 0); return true; // no /proc (macOS, Windows): it is at least alive
}
try {
  const pid = Number(fs.readFileSync(LOCK, 'utf8'));
  if (pid && pid !== process.pid && isCopy(pid)) { console.log(`photos:localize: already running (pid ${pid})`); process.exit(0); }
} catch { /* no lock or stale lock */ }
fs.writeFileSync(LOCK, String(process.pid));
process.on('exit', () => { try { if (Number(fs.readFileSync(LOCK, 'utf8')) === process.pid) fs.unlinkSync(LOCK); } catch {} });
const { processImage, removeImage } = require('./lib/images');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const CONC = Number(opt('concurrency', 1));
// It shares a small server (512 MB) with the site: one photo at a time takes about 180 MB, two with the default
// settings of sharp took over 400. Start it with MALLOC_ARENA_MAX=2 as well (entrypoint.sh, rg-sync.js).
const sharp = require('sharp');
sharp.concurrency(1);
sharp.cache(false);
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
  ...db.prepare(`SELECT 'listing' AS kind, p.id, p.file AS url FROM listing_photos p JOIN listings l ON l.id=p.listing_id
    WHERE p.file LIKE 'http%' ORDER BY l.status NOT IN ('published','reserved'), p.sort > 0, p.sort > 4, p.id LIMIT ?`).all(LIMIT),
  ...db.prepare(`SELECT 'project' AS kind, id, cover AS url FROM projects WHERE cover LIKE 'http%' LIMIT ?`).all(LIMIT),
].filter(t => !skip.has(t.kind + t.id));
const CDN = 'https://sites-img.nestopa.com/%';
const remark = (skip) => [
  ...db.prepare(`SELECT 'listing' AS kind, p.id, p.source_url AS url, p.file AS old FROM listing_photos p JOIN listings l ON l.id=p.listing_id
    WHERE COALESCE(p.wm,0)=0 AND p.file LIKE 'rg-%' AND p.source_url LIKE '${CDN}' ORDER BY l.status NOT IN ('published','reserved'), p.sort > 0, p.sort > 4, p.id LIMIT ?`).all(LIMIT),
  ...db.prepare(`SELECT 'project' AS kind, p.id, json_extract(i.photos, '$[0]') AS url, p.cover AS old FROM projects p JOIN import_items i ON i.kind='project' AND i.local_id=p.id
    WHERE COALESCE(p.cover_wm,0)=0 AND p.cover LIKE 'prj-%' AND json_extract(i.photos, '$[0]') LIKE '${CDN}' LIMIT ?`).all(LIMIT),
].filter(t => !skip.has(t.kind + t.id));
const setPhoto = db.prepare('UPDATE listing_photos SET file=?, wm=1, source_url=COALESCE(source_url, file) WHERE id=? AND file=?');
const setCover = db.prepare('UPDATE projects SET cover=?, cover_wm=1 WHERE id=? AND cover=?');

(async () => {
  const failedIds = new Set();
  let done = 0, failed = 0;
  const started = Date.now();
  // repeat while new remote photos keep appearing (e.g. the daily sync added some during a long copy)
  for (let round = 1; round <= 5; round++) {
    const fresh = pending(failedIds), tasks = [...fresh, ...remark(failedIds)];
    if (!tasks.length) break;
    console.log(`photos:localize: ${fresh.length} remote photos, ${tasks.length - fresh.length} with the old watermark, concurrency ${CONC}`);
    let i = 0;
    await Promise.all(Array.from({ length: CONC }, async () => {
      while (i < tasks.length) {
        const t = tasks[i++];
        try {
          const file = await processImage(await fetchBuf(t.url), t.kind === 'project' ? 'prj' : 'rg', { source: t.url, mark: t.kind === 'listing' });
          const r = (t.kind === 'listing' ? setPhoto : setCover).run(file, t.id, t.old || t.url);
          if (!r.changes) removeImage(file); // changed in the CMS meanwhile: keep what the agent did
          else if (t.old) removeImage(t.old);
        } catch (e) { failed++; failedIds.add(t.kind + t.id); }
        if (++done % 100 === 0) console.log(`photos:localize: ${done} done, failed ${failed}, ${Math.round((Date.now() - started) / 60000)} min`);
      }
    }));
    if (LIMIT > 0) break;
  }
  console.log(`photos:localize: finished ${done}, failed ${failed}`);
})().catch(e => { console.error(e); process.exit(1); });
