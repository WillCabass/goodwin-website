// Database backups: a consistent SQLite copy every night into DATA_DIR/backups (keeps BACKUP_KEEP,
// default 14), on demand with `npm run backup`, and as a download for admins (/admin/backup.db).
// Restore: stop the app, `npm run restore -- <file>` (checks the file first), start the app.
// Photos in uploads/ are not included: they are files on the same disk and can be re-downloaded.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dataDir = () => require('../db').DATA_DIR;
const dir = () => process.env.BACKUP_DIR || path.join(dataDir(), 'backups');
const KEEP = () => Math.max(1, Number(process.env.BACKUP_KEEP) || 14);

function stamp(d = new Date()) { return d.toISOString().slice(0, 19).replace(/[:T]/g, '-'); }

// SQLite online backup API: safe while the site is writing.
async function run({ to } = {}) {
  const { db } = require('../db');
  fs.mkdirSync(dir(), { recursive: true });
  const file = to || path.join(dir(), `site-${stamp()}.db`);
  await db.backup(file);
  verify(file);
  prune();
  return file;
}

// Throws unless the file is a healthy database of this site.
function verify(file) {
  const b = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const r = b.pragma('integrity_check', { simple: true });
    if (r !== 'ok') throw new Error('integrity_check: ' + r);
    for (const t of ['listings', 'users', 'settings', 'leads']) b.prepare(`SELECT COUNT(*) FROM ${t}`).get();
    return { listings: b.prepare('SELECT COUNT(*) n FROM listings').get().n, leads: b.prepare('SELECT COUNT(*) n FROM leads').get().n };
  } finally { b.close(); }
}

function list() {
  if (!fs.existsSync(dir())) return [];
  return fs.readdirSync(dir()).filter(f => /^site-.*\.db$/.test(f)).sort().reverse()
    .map(f => ({ file: path.join(dir(), f), size: fs.statSync(path.join(dir(), f)).size }));
}
function prune() { for (const b of list().slice(KEEP())) fs.rmSync(b.file, { force: true }); }

// Replace the live database with a backup. Run only while the app is stopped.
function restore(file, target = path.join(dataDir(), 'site.db')) {
  const counts = verify(file);
  if (fs.existsSync(target)) fs.copyFileSync(target, target + '.before-restore');
  for (const ext of ['-wal', '-shm']) fs.rmSync(target + ext, { force: true });
  fs.copyFileSync(file, target);
  return counts;
}

// Nightly at 03:30 server time (and once 1 min after start if there is no backup from today).
function start() {
  const tick = () => run().then(f => console.log('backup:', f)).catch(e => console.error('backup failed:', e));
  const today = stamp().slice(0, 10);
  if (!list().some(b => path.basename(b.file).startsWith('site-' + today))) setTimeout(tick, 60e3).unref();
  const next = () => { const n = new Date(); n.setHours(3, 30, 0, 0); if (n <= new Date()) n.setDate(n.getDate() + 1); return n - Date.now(); };
  const loop = () => setTimeout(() => { tick(); loop(); }, next()).unref();
  loop();
}

module.exports = { run, verify, list, restore, start, dir };

if (require.main === module) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'restore') {
    if (!arg) { console.error('Usage: npm run restore -- <backup file>   (stop the app first)'); process.exit(1); }
    const c = restore(path.resolve(arg));
    console.log(`Restored ${arg}: ${c.listings} listings, ${c.leads} leads. Previous database kept as site.db.before-restore. Start the app now.`);
  } else if (cmd === 'list') {
    for (const b of list()) console.log(`${(b.size / 1e6).toFixed(1)} MB  ${b.file}`);
  } else {
    run().then(f => { const c = verify(f); console.log(`Backup OK: ${f} (${c.listings} listings, ${c.leads} leads)`); process.exit(0); })
      .catch(e => { console.error(e); process.exit(1); });
  }
}
