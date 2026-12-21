// Backups: copy is consistent while the site runs, admins can download it, agents cannot,
// and restore brings the data back.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { startServer, Client, ROOT } = require('./helpers');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });

test('npm run backup makes a verified copy; restore brings deleted data back', () => {
  const env = { ...process.env, DATA_DIR: srv.dataDir };
  const out = execFileSync(process.execPath, ['src/lib/backup.js'], { cwd: ROOT, env }).toString();
  assert.match(out, /Backup OK: .*site-.*\.db \(\d+ listings/);
  const file = out.match(/Backup OK: (\S+)/)[1];
  assert.ok(fs.existsSync(file));
  // simulate a disaster in a copy of the live database, then restore into it
  const target = path.join(srv.dataDir, 'restore-target.db');
  fs.copyFileSync(path.join(srv.dataDir, 'site.db'), target);
  const t = new Database(target); const before = t.prepare('SELECT COUNT(*) n FROM listings').get().n; t.exec('DELETE FROM listing_photos; DELETE FROM listings'); t.close();
  const backup = require('../src/lib/backup');
  backup.restore(file, target);
  const r = new Database(target, { readonly: true });
  assert.equal(r.prepare('SELECT COUNT(*) n FROM listings').get().n, before);
  r.close();
  assert.ok(fs.existsSync(target + '.before-restore'));
  assert.throws(() => backup.verify(path.join(ROOT, 'package.json')), 'a non-database file is refused');
});

test('admin can download a backup, agent cannot', async () => {
  const a = new Client(srv.base);
  await a.login();
  const r = await a.get('/admin/backup.db');
  assert.equal(r.status, 200);
  const b = Buffer.from(await r.arrayBuffer());
  assert.equal(b.toString('latin1', 0, 15), 'SQLite format 3');
  const ag = new Client(srv.base);
  await ag.login('mark@goodwin.local', 'agent2026');
  const d = await ag.get('/admin/backup.db');
  assert.equal(d.status, 403);
});
