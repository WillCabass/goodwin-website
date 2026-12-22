// Imports listings and projects collected from realgoodwin.com into the CMS database.
//
//   npm run scrape:realgoodwin        → data/import/realgoodwin.json (public pages only, ~3 min)
//   npm run import:realgoodwin        → upsert into SQLite + download photos (WebP 1600/640)
//
// Options:
//   --file <path>        JSON from the scraper (default: $DATA_DIR/import/realgoodwin.json)
//   --remove-demo        delete demo listings/projects created by `npm run seed` (demo-* photos)
//   --no-photos          import data only, keep photo slots empty
//   --remote-photos      do not download, link photos to the old CDN (quick preview only)
//   --refresh-photos     re-download photos even if a listing already has them
//   --limit <n>          import only the first n listings (testing)
//   --concurrency <n>    parallel photo downloads (default 6)
//
// Re-runnable: listings are matched by ref (SU…), projects by slug. Old EN listing URLs
// (/property/<slug>-<id>) keep working because the same slug is used.
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR } = require('./db');
const { processImage, removeImage } = require('./lib/images');
const { slugify } = require('./lib/util');
const { AREAS } = require('./importers/realgoodwin/areas');
const { listingRow, projectRow } = require('./importers/realgoodwin/rows');
const rgSync = require('./lib/rg-sync'); // remembers imported values so the daily sync never overwrites CMS edits
rgSync.ensureSchema();

const args = process.argv.slice(2);
const has = f => args.includes('--' + f);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const FILE = opt('file', path.join(DATA_DIR, 'import', 'realgoodwin.json'));
const LIMIT = Number(opt('limit', 0)) || Infinity;
const CONC = Number(opt('concurrency', 6));
const PHOTO_MODE = has('no-photos') ? 'none' : has('remote-photos') ? 'remote' : 'download';

if (!fs.existsSync(FILE)) { console.error(`No ${FILE}. Run: npm run scrape:realgoodwin`); process.exit(1); }
const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
console.log(`source: ${data.source}, scraped ${data.scraped_at}`, data.counts);

// ---------- areas ----------
const upArea = db.prepare(`INSERT INTO areas (slug,name_en,name_ru,lat,lng,sort) VALUES (@slug,@name_en,@name_ru,@lat,@lng,@sort)
  ON CONFLICT(slug) DO UPDATE SET name_en=COALESCE(areas.name_en, excluded.name_en), name_ru=COALESCE(areas.name_ru, excluded.name_ru)`);
AREAS.forEach((a, i) => upArea.run({ ...a, sort: i + 1 }));
const areaId = Object.fromEntries(db.prepare('SELECT slug,id FROM areas').all().map(r => [r.slug, r.id]));

// ---------- demo cleanup ----------
if (has('remove-demo')) {
  const demo = db.prepare(`SELECT DISTINCT listing_id AS id FROM listing_photos WHERE file LIKE 'demo-%'`).all().map(r => r.id);
  const del = db.prepare('DELETE FROM listings WHERE id=?');
  db.transaction(() => demo.forEach(id => del.run(id)))();
  const dp = db.prepare(`DELETE FROM projects WHERE cover LIKE 'demo-%'`).run();
  console.log(`removed demo: ${demo.length} listings, ${dp.changes} projects`);
}

// ---------- projects ----------
const projectBySource = new Map();
const upProject = db.prepare(`INSERT INTO projects (slug,name,area_id,developer,stage,completion_year,floors,units,price_from,facilities,description_en,description_ru,lat,lng,featured,created_at)
  VALUES (@slug,@name,@area_id,@developer,@stage,@completion_year,@floors,@units,@price_from,@facilities,@description_en,@description_ru,@lat,@lng,@featured,COALESCE(@created_at,datetime('now')))
  ON CONFLICT(slug) DO UPDATE SET name=excluded.name, area_id=excluded.area_id, developer=excluded.developer, stage=excluded.stage,
    completion_year=excluded.completion_year, floors=excluded.floors, units=excluded.units, price_from=excluded.price_from,
    facilities=excluded.facilities, description_en=excluded.description_en, description_ru=excluded.description_ru, lat=excluded.lat, lng=excluded.lng`);
db.transaction(() => {
  for (const p of data.projects) {
    const { row, photos } = projectRow(p, { areaId });
    upProject.run({ ...row, created_at: null });
    const slug = row.slug;
    projectBySource.set(p.source_id, { ...db.prepare('SELECT id, name, cover FROM projects WHERE slug=?').get(slug), photos });
  }
})();
console.log(`projects: ${data.projects.length} upserted`);

// ---------- listings ----------
const cols = ['ref', 'slug', 'deal', 'type', 'status', 'title_en', 'title_ru', 'description_en', 'description_ru', 'price_sale', 'price_rent',
  'bedrooms', 'bathrooms', 'area_sqm', 'land_sqm', 'floor', 'ownership', 'view', 'amenities', 'area_id', 'project_id', 'lat', 'lng',
  'featured', 'meta_description', 'internal_note', 'created_at', 'updated_at', 'published_at'];
const upListing = db.prepare(`INSERT INTO listings (${cols.join(',')}) VALUES (${cols.map(c => '@' + c).join(',')})
  ON CONFLICT(ref) DO UPDATE SET ${cols.filter(c => c !== 'ref').map(c => `${c}=excluded.${c}`).join(', ')}`);

const listings = data.listings.slice(0, LIMIT);
const photoJobs = [];
const stats = { listings: 0, published: 0, hidden: 0, byArea: {} };
db.transaction(() => {
  for (const s of listings) {
    const { row, photos, area } = listingRow(s, { areaId, projectId: id => (projectBySource.get(id) || {}).id || null, projectName: id => (projectBySource.get(id) || {}).name || null });
    upListing.run(row);
    const local = db.prepare('SELECT id FROM listings WHERE ref=?').get(row.ref);
    photoJobs.push({ listingId: local.id, photos });
    const status = row.status;
    stats.listings++; status === 'published' ? stats.published++ : stats.hidden++;
    stats.byArea[area] = (stats.byArea[area] || 0) + 1;
  }
})();
console.log(`listings: ${stats.listings} upserted (${stats.published} published, ${stats.hidden} sold/rented)`);
console.log('by area:', stats.byArea);
rgSync.recordBaseline({ projects: data.projects, listings });

// ---------- photos ----------
async function fetchBuf(url, tries = 3) {
  for (let a = 1; ; a++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (a >= tries) throw e;
      await new Promise(r => setTimeout(r, 1000 * a));
    }
  }
}
async function pool(items, n, fn) {
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const it = items[i++]; await fn(it); done++; if (done % 100 === 0) process.stdout.write(`\rphotos: ${done}/${items.length}   `); }
  }));
  process.stdout.write('\n');
}

(async () => {
  if (PHOTO_MODE === 'none') return;
  const getPh = db.prepare('SELECT file FROM listing_photos WHERE listing_id=? ORDER BY sort');
  const delPh = db.prepare('DELETE FROM listing_photos WHERE listing_id=?');
  const insPh = db.prepare('INSERT INTO listing_photos (listing_id,file,sort,source_url,wm) VALUES (?,?,?,?,?)');
  const tasks = [];
  for (const j of photoJobs) {
    const existing = getPh.all(j.listingId);
    if (existing.length && !has('refresh-photos')) continue;
    existing.forEach(p => removeImage(p.file));
    delPh.run(j.listingId);
    j.photos.forEach((url, sort) => tasks.push({ kind: 'listing', id: j.listingId, url, sort }));
  }
  for (const p of projectBySource.values()) {
    if ((p.cover && !has('refresh-photos')) || !p.photos.length) continue;
    tasks.push({ kind: 'project', id: p.id, url: p.photos[0], sort: 0 });
  }
  console.log(`photos to ${PHOTO_MODE}: ${tasks.length}`);
  let failed = 0;
  const setCover = db.prepare('UPDATE projects SET cover=? WHERE id=?');
  await pool(tasks, PHOTO_MODE === 'remote' ? 1 : CONC, async t => {
    let file = t.url;
    if (PHOTO_MODE === 'download') {
      try { file = await processImage(await fetchBuf(t.url), t.kind === 'project' ? 'prj' : 'rg', { source: t.url, mark: t.kind === 'listing' }); }
      catch (e) { failed++; console.warn('\nphoto failed', t.url, e.message); return; }
    }
    if (t.kind === 'listing') insPh.run(t.id, file, t.sort, t.url, PHOTO_MODE === 'download' ? 1 : 0); else setCover.run(file, t.id);
  });
  console.log(`photos done, failed: ${failed}`);
})().catch(e => { console.error(e); process.exit(1); });
