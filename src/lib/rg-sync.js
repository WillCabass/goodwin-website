// Daily sync with realgoodwin.com (the old Nestopa site): new listings appear here, changed prices /
// texts / photos are updated, units marked "not available" there become Sold / Rented here, and units
// removed there are hidden (status Draft).
//
// Edits made in the CMS are never overwritten. For every imported field we remember the value that
// came from realgoodwin.com last time (table import_items). A field is updated only while the CMS
// value still equals that remembered value, i.e. nobody changed it here. Photos are replaced only
// while the listing still has exactly the imported set (nothing uploaded, deleted or re-ordered).
//
// Runs once a day inside the web process (Admin → Listings → Sync, hour in the site time zone),
// or by hand: `npm run sync:realgoodwin`. Turn off with the switch on that page or env RG_SYNC=0.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { db, getSettings, setSetting } = require('../db');
const { AREAS } = require('../importers/realgoodwin/areas');
const { listingRow, projectRow } = require('../importers/realgoodwin/rows');

const ROOT = path.join(__dirname, '..', '..');
const SNAPSHOT = path.join(ROOT, 'seed-data', 'realgoodwin.json.gz');
const KEEP_RUNS = 60;
const MIN_SHARE = 0.7; // if the old site suddenly returns < 70% of the known listings, assume it is broken

// ---------- schema ----------
let schemaReady = false;
function ensureSchema() {
  if (schemaReady) return;
  db.exec(`
CREATE TABLE IF NOT EXISTS import_items (
  kind TEXT NOT NULL,                 -- listing | project
  source_id INTEGER NOT NULL,         -- id on realgoodwin.com
  local_id INTEGER,                   -- listings.id / projects.id
  data TEXT,                          -- JSON: field values as last imported (baseline for "edited in CMS?")
  photos TEXT,                        -- JSON: photo URLs as last imported
  seen_at TEXT, removed_at TEXT,
  PRIMARY KEY (kind, source_id)
);
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY,
  trigger TEXT, status TEXT,          -- running | ok | error
  started_at TEXT DEFAULT (datetime('now')), finished_at TEXT,
  stats TEXT, changes TEXT, error TEXT
);`);
  const cols = db.prepare('PRAGMA table_info(listing_photos)').all().map(c => c.name);
  if (!cols.includes('source_url')) db.exec('ALTER TABLE listing_photos ADD COLUMN source_url TEXT');
  if (!cols.includes('wm')) db.exec('ALTER TABLE listing_photos ADD COLUMN wm INTEGER DEFAULT 0'); // 1 = old watermark removed, ours added
  const pcols = db.prepare('PRAGMA table_info(projects)').all().map(c => c.name);
  if (!pcols.includes('cover_wm')) db.exec('ALTER TABLE projects ADD COLUMN cover_wm INTEGER DEFAULT 0');
  db.exec(`UPDATE listing_photos SET source_url=file WHERE source_url IS NULL AND file LIKE 'https://sites-img.nestopa.com/%'`);
  // a run that was cut by a restart
  db.prepare(`UPDATE sync_runs SET status='error', error='Interrupted (server restarted)', finished_at=datetime('now') WHERE status='running' AND started_at < datetime('now','-2 hours')`).run();
  schemaReady = true;
}

// ---------- helpers ----------
const same = (a, b) => String(a ?? '') === String(b ?? '');
const parse = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const LISTING_SKIP = new Set(['ref', 'slug', 'created_at', 'published_at', 'updated_at']);
const PROJECT_SKIP = new Set(['slug']);

function areaIds() {
  const up = db.prepare(`INSERT INTO areas (slug,name_en,name_ru,lat,lng,sort) VALUES (@slug,@name_en,@name_ru,@lat,@lng,@sort) ON CONFLICT(slug) DO NOTHING`);
  AREAS.forEach((a, i) => up.run({ ...a, sort: 100 + i }));
  return Object.fromEntries(db.prepare('SELECT slug,id FROM areas').all().map(r => [r.slug, r.id]));
}
function ctxFor() {
  const areaId = areaIds();
  const proj = new Map(db.prepare(`SELECT source_id, local_id FROM import_items WHERE kind='project'`).all().map(r => [r.source_id, r.local_id]));
  const nameOf = db.prepare('SELECT name FROM projects WHERE id=?').pluck();
  return { areaId, projectId: id => proj.get(id) || null, projectName: id => nameOf.get(proj.get(id) || 0) || null, proj };
}

// Remember what was imported (called by the one-off importer, and once from the bundled snapshot
// for sites that were imported before the sync existed).
function recordBaseline(data, { onlyMissing = false } = {}) {
  ensureSchema();
  const ctx = ctxFor();
  const put = db.prepare(`INSERT INTO import_items (kind,source_id,local_id,data,photos,seen_at) VALUES (?,?,?,?,?,datetime('now'))
    ON CONFLICT(kind, source_id) DO ${onlyMissing ? 'NOTHING' : 'UPDATE SET local_id=excluded.local_id, data=excluded.data, photos=excluded.photos, seen_at=excluded.seen_at, removed_at=NULL'}`);
  let n = 0;
  db.transaction(() => {
    for (const p of data.projects || []) {
      const { row, photos } = projectRow(p, ctx);
      const local = db.prepare('SELECT id FROM projects WHERE slug=?').get(row.slug);
      if (!local) continue;
      put.run('project', p.source_id, local.id, JSON.stringify(row), JSON.stringify(photos.slice(0, 1)));
      ctx.proj.set(p.source_id, local.id);
    }
    const phRows = db.prepare('SELECT id, file, source_url FROM listing_photos WHERE listing_id=? ORDER BY sort, id');
    const setSrc = db.prepare('UPDATE listing_photos SET source_url=? WHERE id=? AND source_url IS NULL');
    for (const s of data.listings || []) {
      const { row, photos } = listingRow(s, ctx);
      const local = db.prepare('SELECT id FROM listings WHERE ref=?').get(row.ref);
      if (!local) continue;
      put.run('listing', s.source_id, local.id, JSON.stringify(row), JSON.stringify(photos));
      // photos already copied to our disk lost their URL: match them by position if the set is complete
      const ph = phRows.all(local.id);
      if (ph.length === photos.length) ph.forEach((r, i) => { if (!r.source_url && (r.file.startsWith('rg-') || r.file === photos[i])) setSrc.run(photos[i], r.id); });
      n++;
    }
  })();
  return n;
}

function bootstrap() {
  ensureSchema();
  if (db.prepare('SELECT 1 FROM import_items LIMIT 1').get()) return;
  if (!fs.existsSync(SNAPSHOT)) return;
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(SNAPSHOT)).toString('utf8'));
  const n = recordBaseline(data, { onlyMissing: true });
  if (n) console.log(`rg-sync: baseline from snapshot (${data.scraped_at}) for ${n} listings`);
}

function hasImportedData() {
  ensureSchema();
  return !!(db.prepare('SELECT 1 FROM import_items LIMIT 1').get()
    || db.prepare(`SELECT 1 FROM listings WHERE internal_note LIKE 'Imported from realgoodwin.com%' LIMIT 1`).get());
}

// ---------- settings ----------
function config() {
  const s = getSettings();
  const mode = ['on', 'off'].includes(s.rg_sync_enabled) ? s.rg_sync_enabled : 'auto';
  const envOff = /^(0|false|no|off)$/i.test(process.env.RG_SYNC || '');
  const hour = Math.min(23, Math.max(0, parseInt(s.rg_sync_hour ?? '5', 10) || 0));
  return { mode, hour, envOff, timezone: s.timezone || 'Asia/Bangkok', enabled: !envOff && (mode === 'on' || (mode === 'auto' && hasImportedData())) };
}
function saveConfig({ mode, hour }) {
  if (['on', 'off', 'auto'].includes(mode)) setSetting('rg_sync_enabled', mode);
  const h = parseInt(hour, 10);
  if (h >= 0 && h <= 23) setSetting('rg_sync_hour', String(h));
}

// ---------- the sync itself ----------
let current = null; // { runId, startedAt, phase }

function applyData(data, stats, changes) {
  const ctx = ctxFor();
  const getItem = db.prepare('SELECT * FROM import_items WHERE kind=? AND source_id=?');
  const putItem = db.prepare(`INSERT INTO import_items (kind,source_id,local_id,data,photos,seen_at,removed_at) VALUES (@kind,@source_id,@local_id,@data,@photos,datetime('now'),NULL)
    ON CONFLICT(kind, source_id) DO UPDATE SET local_id=excluded.local_id, data=excluded.data, photos=excluded.photos, seen_at=excluded.seen_at, removed_at=NULL`);
  const note = (c) => { if (changes.length < 300) changes.push(c); };

  // merge one record (items without a remembered baseline are only adopted, never overwritten): returns { set: {col: value}, kept: [cols edited in CMS] }
  function merge(cur, prev, next, skip) {
    const set = {}, kept = [];
    for (const [k, v] of Object.entries(next)) {
      if (skip.has(k) || !(k in cur)) continue;
      if (prev[k] === undefined || same(v, prev[k])) continue;     // no baseline yet / nothing changed on the old site
      if (same(cur[k], v)) continue;                                // already equal
      if (same(cur[k], prev[k])) set[k] = v;                        // untouched in the CMS → take the new value
      else kept.push(k);                                            // edited in the CMS → keep
    }
    return { set, kept };
  }
  const update = (table, id, set, extra = '') => {
    const keys = Object.keys(set);
    if (!keys.length) return;
    db.prepare(`UPDATE ${table} SET ${keys.map(k => `${k}=@${k}`).join(', ')}${extra} WHERE id=@__id`).run({ ...set, __id: id });
  };

  // projects
  for (const p of data.projects) {
    const { row, photos } = projectRow(p, ctx);
    const item = getItem.get('project', p.source_id);
    let cur = item && item.local_id ? db.prepare('SELECT * FROM projects WHERE id=?').get(item.local_id) : null;
    if (!cur) cur = db.prepare('SELECT * FROM projects WHERE slug=?').get(row.slug);
    if (!cur) {
      const cols = Object.keys(row);
      const r = db.prepare(`INSERT INTO projects (${cols.join(',')},cover) VALUES (${cols.map(c => '@' + c).join(',')},@cover)`).run({ ...row, cover: photos[0] || null });
      cur = { id: r.lastInsertRowid };
      stats.projects_new++; note({ kind: 'project', action: 'new', name: row.name, id: cur.id });
    } else {
      const { set, kept } = merge(cur, parse(item && item.data, {}), row, PROJECT_SKIP);
      if (!cur.cover && photos[0]) set.cover = photos[0];
      if (Object.keys(set).length) { update('projects', cur.id, set); stats.projects_updated++; note({ kind: 'project', action: 'updated', name: row.name, id: cur.id, fields: Object.keys(set) }); }
      stats.kept_edits += kept.length;
    }
    putItem.run({ kind: 'project', source_id: p.source_id, local_id: cur.id, data: JSON.stringify(row), photos: JSON.stringify(photos.slice(0, 1)) });
    ctx.proj.set(p.source_id, cur.id);
  }

  // listings
  const phRows = db.prepare('SELECT id, file, source_url, sort FROM listing_photos WHERE listing_id=? ORDER BY sort, id');
  const insPh = db.prepare('INSERT INTO listing_photos (listing_id,file,sort,source_url) VALUES (?,?,?,?)');
  const delPh = db.prepare('DELETE FROM listing_photos WHERE id=?');
  const sortPh = db.prepare('UPDATE listing_photos SET sort=? WHERE id=?');
  const removedFiles = [];
  const seen = new Set();
  for (const s of data.listings) {
    seen.add(s.source_id);
    const { row, photos } = listingRow(s, ctx);
    const item = getItem.get('listing', s.source_id);
    let cur = item && item.local_id ? db.prepare('SELECT * FROM listings WHERE id=?').get(item.local_id) : null;
    if (!cur) cur = db.prepare('SELECT * FROM listings WHERE ref=?').get(row.ref);
    if (!cur) {
      if (item && item.local_id) { // deleted in the CMS on purpose: don't bring it back
        putItem.run({ kind: 'listing', source_id: s.source_id, local_id: null, data: JSON.stringify(row), photos: JSON.stringify(photos) });
        continue;
      }
      const v = { ...row };
      if (db.prepare('SELECT 1 FROM listings WHERE slug=?').get(v.slug)) v.slug = `${v.slug}-rg`;
      const cols = Object.keys(v);
      const r = db.prepare(`INSERT INTO listings (${cols.join(',')}) VALUES (${cols.map(c => '@' + c).join(',')})`).run(v);
      photos.forEach((u, i) => insPh.run(r.lastInsertRowid, u, i, u));
      stats.listings_new++; stats.photos_added += photos.length;
      note({ kind: 'listing', action: 'new', ref: v.ref, title: v.title_en, id: Number(r.lastInsertRowid) });
      putItem.run({ kind: 'listing', source_id: s.source_id, local_id: r.lastInsertRowid, data: JSON.stringify(row), photos: JSON.stringify(photos) });
      continue;
    }
    const prev = parse(item && item.data, {});
    if (item && item.removed_at) { stats.listings_back++; note({ kind: 'listing', action: 'back', ref: cur.ref, title: cur.title_en, id: cur.id }); }
    const { set, kept } = merge(cur, prev, row, LISTING_SKIP);
    stats.kept_edits += kept.length;

    // photos
    const prevPhotos = parse(item && item.photos, null);
    let photosChanged = false;
    if (prevPhotos && JSON.stringify(prevPhotos) !== JSON.stringify(photos)) {
      const ph = phRows.all(cur.id);
      const untouched = ph.length === prevPhotos.length && ph.every((r, i) => r.source_url === prevPhotos[i]);
      if (!untouched) stats.photos_kept_edited++;
      else {
        const bySrc = new Map(ph.map(r => [r.source_url, r]));
        for (const r of ph) if (!photos.includes(r.source_url)) { delPh.run(r.id); removedFiles.push(r.file); stats.photos_removed++; }
        photos.forEach((u, i) => {
          const r = bySrc.get(u);
          if (r) { if (r.sort !== i) sortPh.run(i, r.id); } else { insPh.run(cur.id, u, i, u); stats.photos_added++; }
        });
        photosChanged = true;
      }
    }
    if (Object.keys(set).length || photosChanged) {
      update('listings', cur.id, set, ", updated_at=datetime('now')");
      if (!Object.keys(set).length) db.prepare(`UPDATE listings SET updated_at=datetime('now') WHERE id=?`).run(cur.id);
      stats.listings_updated++;
      note({ kind: 'listing', action: 'updated', ref: cur.ref, title: cur.title_en, id: cur.id, fields: [...Object.keys(set), ...(photosChanged ? ['photos'] : [])], kept });
    } else if (kept.length) note({ kind: 'listing', action: 'kept', ref: cur.ref, title: cur.title_en, id: cur.id, kept });
    putItem.run({ kind: 'listing', source_id: s.source_id, local_id: cur.id, data: JSON.stringify(row), photos: JSON.stringify(photos) });
  }

  // gone from the old site → hide (only if the status was not changed in the CMS)
  const gone = db.prepare(`SELECT * FROM import_items WHERE kind='listing' AND removed_at IS NULL`).all().filter(i => !seen.has(i.source_id));
  for (const it of gone) {
    const prev = parse(it.data, {});
    const cur = it.local_id ? db.prepare('SELECT id, ref, title_en, status FROM listings WHERE id=?').get(it.local_id) : null;
    if (cur && same(cur.status, prev.status) && cur.status !== 'draft') {
      db.prepare(`UPDATE listings SET status='draft', updated_at=datetime('now') WHERE id=?`).run(cur.id);
      stats.listings_hidden++; note({ kind: 'listing', action: 'hidden', ref: cur.ref, title: cur.title_en, id: cur.id });
    }
    db.prepare(`UPDATE import_items SET removed_at=datetime('now'), data=? WHERE kind='listing' AND source_id=?`).run(JSON.stringify({ ...prev, status: 'draft' }), it.source_id);
  }
  return removedFiles;
}

async function run({ trigger = 'manual', localize = true } = {}) {
  ensureSchema();
  if (current) throw new Error('A sync is already running');
  const runId = db.prepare(`INSERT INTO sync_runs (trigger, status) VALUES (?, 'running')`).run(trigger).lastInsertRowid;
  current = { runId, startedAt: Date.now(), phase: 'Reading realgoodwin.com' };
  const stats = { seen: 0, listings_new: 0, listings_updated: 0, listings_hidden: 0, listings_back: 0, projects_new: 0, projects_updated: 0, kept_edits: 0, photos_added: 0, photos_removed: 0, photos_kept_edited: 0 };
  const changes = [];
  try {
    bootstrap();
    const { scrape } = require('../importers/realgoodwin/scrape');
    const data = await scrape({ delay: 300, log: (m) => { const t = String(m).trim(); if (t) current.phase = 'Reading realgoodwin.com: ' + t.split('\r').pop(); } });
    stats.seen = data.listings.length;
    const known = db.prepare(`SELECT COUNT(*) n FROM import_items WHERE kind='listing' AND removed_at IS NULL`).get().n;
    if (known > 50 && data.listings.length < known * MIN_SHARE) {
      throw new Error(`realgoodwin.com returned only ${data.listings.length} listings (we know ${known}). Nothing was changed, the old site is probably down or changed its layout.`);
    }
    current.phase = 'Saving changes';
    const removedFiles = db.transaction(() => applyData(data, stats, changes))();
    const { removeImage } = require('./images');
    for (const f of removedFiles) if (f && !f.startsWith('http')) { try { removeImage(f); } catch {} }
    db.prepare(`UPDATE sync_runs SET status='ok', finished_at=datetime('now'), stats=?, changes=? WHERE id=?`).run(JSON.stringify(stats), JSON.stringify(changes), runId);
    if (localize && (stats.photos_added || db.prepare(`SELECT 1 FROM projects WHERE cover LIKE 'http%' LIMIT 1`).get())) localizePhotos();
    console.log('rg-sync: done', stats);
    return { ok: true, stats };
  } catch (e) {
    console.error('rg-sync: failed', e.message);
    db.prepare(`UPDATE sync_runs SET status='error', finished_at=datetime('now'), stats=?, changes=?, error=? WHERE id=?`).run(JSON.stringify(stats), JSON.stringify(changes), String(e.message || e), runId);
    return { ok: false, error: e.message, stats };
  } finally {
    current = null;
    db.prepare(`DELETE FROM sync_runs WHERE id NOT IN (SELECT id FROM sync_runs ORDER BY id DESC LIMIT ${KEEP_RUNS})`).run();
  }
}

// copy new photos from the old CDN onto our disk (separate process, one at a time — see localize-photos.js)
function localizePhotos() {
  if (/^(0|false|no|off)$/i.test(process.env.LOCALIZE_PHOTOS ?? '1')) return;
  try {
    const child = spawn(process.execPath, [path.join(ROOT, 'src', 'localize-photos.js')], { stdio: 'inherit', env: { ...process.env, MALLOC_ARENA_MAX: '2' } });
    child.on('error', e => console.error('rg-sync: photo copy failed to start', e.message));
  } catch (e) { console.error('rg-sync: photo copy failed to start', e.message); }
}

// ---------- status for the admin page ----------
function status() {
  ensureSchema();
  const runs = db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 15').all().map(r => ({ ...r, stats: parse(r.stats, {}), changes: parse(r.changes, []) }));
  const lastOk = db.prepare(`SELECT finished_at FROM sync_runs WHERE status='ok' ORDER BY id DESC LIMIT 1`).get();
  const remote = db.prepare(`SELECT COUNT(*) n FROM listing_photos WHERE file LIKE 'http%'`).get().n;
  const tracked = db.prepare(`SELECT COUNT(*) n FROM import_items WHERE kind='listing' AND removed_at IS NULL`).get().n;
  return { config: config(), running: current ? { ...current, seconds: Math.round((Date.now() - current.startedAt) / 1000) } : null, runs, lastOk: lastOk && lastOk.finished_at, remotePhotos: remote, tracked, nextRun: nextRun() };
}

// ---------- scheduler ----------
function localNow(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
function lastAutoDate(tz) {
  const r = db.prepare(`SELECT started_at FROM sync_runs WHERE trigger='daily' ORDER BY id DESC LIMIT 1`).get();
  if (!r) return null;
  const d = new Date(r.started_at.replace(' ', 'T') + 'Z');
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function nextRun() {
  const c = config();
  if (!c.enabled) return null;
  const now = localNow(c.timezone);
  const doneToday = lastAutoDate(c.timezone) === now.date;
  return { today: !doneToday && now.hour <= c.hour, hour: c.hour, timezone: c.timezone };
}
function tick() {
  try {
    const c = config();
    if (!c.enabled || current) return;
    const now = localNow(c.timezone);
    if (now.hour < c.hour || lastAutoDate(c.timezone) === now.date) return;
    run({ trigger: 'daily' });
  } catch (e) { console.error('rg-sync: scheduler', e.message); }
}
let timer = null;
function startScheduler() {
  if (timer) return;
  try { ensureSchema(); } catch (e) { console.error('rg-sync:', e.message); return; }
  setTimeout(tick, 90 * 1000).unref();
  timer = setInterval(tick, 10 * 60 * 1000);
  timer.unref();
}

module.exports = { run, status, config, saveConfig, startScheduler, recordBaseline, ensureSchema, applyData, bootstrap };

if (require.main === module) {
  run({ trigger: 'cli', localize: false }).then(r => {
    console.log(r);
    if (r.ok && r.stats.photos_added) console.log('New photos are linked to the old site. Copy them to our disk: npm run photos:localize');
    process.exit(r.ok ? 0 : 1);
  });
}
