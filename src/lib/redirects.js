// 301/302 redirects managed in Admin → SEO → Redirects.
// Paths are stored decoded and without trailing slash, so /ru/собственность/x and
// /ru/%D1%81%D0%BE%D0%B1.../x/ both match the same row. Query strings are carried over.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { db, getSettings, setSetting } = require('../db');
const { normPath } = require('./seo');

let cache = null; // Map from_path → row
const load = () => {
  cache = new Map();
  for (const r of db.prepare('SELECT id, from_path, to_path, code FROM redirects').all()) cache.set(r.from_path, r);
  return cache;
};
const invalidate = () => { cache = null; };
const hit = db.prepare(`UPDATE redirects SET hits = hits + 1, last_hit = datetime('now') WHERE id = ?`);

function normTarget(to) {
  const s = String(to || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  const [p, q] = s.split('?');
  return normPath(p) + (q ? '?' + q : '');
}

// Follow chains (a→b, b→c ⇒ a→c), stop on loops
function resolve(from) {
  const map = cache || load();
  let r = map.get(from);
  if (!r) return null;
  let to = r.to_path, code = r.code;
  const seen = new Set([from]);
  for (let i = 0; i < 10; i++) {
    const next = map.get(normPath(to));
    if (!next || seen.has(normPath(to)) || /^https?:/i.test(to)) break;
    seen.add(normPath(to));
    to = next.to_path;
  }
  if (seen.has(normPath(to)) && !/^https?:/i.test(to)) return null; // loop
  return { id: r.id, to, code };
}

function middleware(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (/^\/(admin|api|uploads|css|js|img|fonts|vendor)(\/|$)/.test(req.path) || req.path === '/healthz') return next();
  const from = normPath(req.path);
  const r = resolve(from);
  const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  if (r) {
    try { hit.run(r.id); } catch {}
    const target = r.to + (qs && !r.to.includes('?') ? qs : '');
    return res.redirect(r.code === 302 ? 302 : 301, encodeURI(decodeSafe(target)));
  }
  // one URL per page: /buy/ → /buy
  if (req.path.length > 1 && req.path.endsWith('/')) return res.redirect(301, req.path.replace(/\/+$/, '') + qs);
  next();
}
function decodeSafe(s) { try { return decodeURI(s); } catch { return s; } }

function save({ id, from_path, to_path, code, note }) {
  const from = normPath(from_path), to = normTarget(to_path);
  if (!from || !to) throw new Error('Both paths are required');
  if (from === normPath(to.split('?')[0]) && !/^https?:/i.test(to)) throw new Error('Redirect to itself');
  const c = Number(code) === 302 ? 302 : 301;
  if (id) db.prepare('UPDATE redirects SET from_path=?, to_path=?, code=?, note=? WHERE id=?').run(from, to, c, note || null, id);
  else db.prepare(`INSERT INTO redirects (from_path,to_path,code,note) VALUES (?,?,?,?)
    ON CONFLICT(from_path) DO UPDATE SET to_path=excluded.to_path, code=excluded.code, note=COALESCE(excluded.note, note)`).run(from, to, c, note || null);
  invalidate();
}
function remove(id) { db.prepare('DELETE FROM redirects WHERE id=?').run(id); invalidate(); }

// When a page moves (slug changed): old → new, and re-point redirects that led to the old URL
function moved(oldPath, newPath, note) {
  const o = normPath(oldPath), n = normPath(newPath);
  if (o === n) return;
  db.prepare('DELETE FROM redirects WHERE from_path=?').run(n); // the new URL is a real page now
  db.prepare('UPDATE redirects SET to_path=? WHERE to_path=?').run(n, o);
  save({ from_path: o, to_path: n, code: 301, note: note || 'auto: URL changed' });
}

// CSV: old_path,new_path[,code|kind,...]. Header row optional. Rows where old == new are skipped.
function parseCsv(text) {
  const rows = [];
  for (const line of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur);
    rows.push(cells.map(c => c.trim()));
  }
  if (rows[0] && !rows[0][0].startsWith('/') && !/^https?:/.test(rows[0][0])) rows.shift(); // header
  return rows;
}
function importCsv(text, { note = 'import' } = {}) {
  let added = 0, skipped = 0;
  const tx = db.transaction(rows => {
    for (const r of rows) {
      const [from, to, third] = r;
      if (!from || !to) { skipped++; continue; }
      const code = third === '302' ? 302 : 301;
      try {
        if (normPath(from) === normPath(String(to).split('?')[0])) { skipped++; continue; }
        save({ from_path: from, to_path: to, code, note: r[2] && !/^\d+$/.test(r[2]) ? `${note}: ${r[2]}${r[3] ? ' ' + r[3] : ''}` : note });
        added++;
      } catch { skipped++; }
    }
  });
  tx(parseCsv(text));
  invalidate();
  return { added, skipped };
}
function exportCsv() {
  const rows = db.prepare('SELECT from_path, to_path, code, hits, last_hit, note FROM redirects ORDER BY from_path').all();
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return '\uFEFF' + ['old_path,new_path,code,hits,last_hit,note', ...rows.map(r => [r.from_path, r.to_path, r.code, r.hits, r.last_hit, r.note].map(q).join(','))].join('\n');
}

// First start: load the realgoodwin.com redirect map shipped in seed-data/ (once)
function seedOnce() {
  const file = path.join(__dirname, '..', '..', 'seed-data', 'redirects.csv.gz');
  if (getSettings().redirects_seeded === '1' || !fs.existsSync(file)) return;
  if (db.prepare('SELECT COUNT(*) n FROM redirects').get().n === 0) {
    const r = importCsv(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'), { note: 'realgoodwin.com' });
    console.log(`redirects: imported ${r.added} from realgoodwin.com map (${r.skipped} skipped)`);
  }
  setSetting('redirects_seeded', '1');
}

// Thai site (/th/) is live since Dec 2026: old realgoodwin.com Thai URLs now go to the Thai pages, not to English (once)
function thaiOnce() {
  if (getSettings().redirects_th_v1 === '1') return;
  const r = db.prepare(`UPDATE redirects SET to_path = CASE WHEN to_path = '/' THEN '/th' ELSE '/th' || to_path END
    WHERE (from_path = '/th' OR from_path LIKE '/th/%') AND to_path NOT LIKE '/th/%' AND to_path != '/th' AND to_path LIKE '/%'`).run();
  const d = db.prepare('DELETE FROM redirects WHERE from_path = to_path').run();
  if (r.changes) console.log(`redirects: ${r.changes} old Thai URLs now point to /th/ pages (${d.changes} self-redirects removed)`);
  setSetting('redirects_th_v1', '1');
  invalidate();
}

// Old blog articles used to land on the home page → closest section of the new site, in EN / RU / TH (once).
// Rows the client already pointed somewhere else are left alone.
function articlesOnce() {
  if (getSettings().redirects_articles_v1 === '1') return;
  const { ARTICLES, FOLDERS, targetFor } = require('../content/article-redirects');
  const get = db.prepare('SELECT to_path FROM redirects WHERE from_path=?');
  let n = 0;
  db.transaction(() => {
    for (const [lang, folders] of Object.entries(FOLDERS)) for (const folder of folders) {
      const prefix = lang === 'en' ? '' : '/' + lang;
      const known = Object.keys(ARTICLES).map(slug => folder + (slug ? '/' + slug : ''));
      const stored = db.prepare('SELECT from_path FROM redirects WHERE from_path LIKE ?').all(folder + '/%').map(r => r.from_path);
      for (const from of new Set([...known, ...stored])) {
        const cur = get.get(from);
        if (cur && !['/', '/ru', '/th'].includes(cur.to_path)) continue;
        db.prepare(`INSERT INTO redirects (from_path, to_path, code, note) VALUES (?,?,301,'realgoodwin.com: blog')
          ON CONFLICT(from_path) DO UPDATE SET to_path=excluded.to_path, note=excluded.note`).run(from, prefix + targetFor(from));
        n++;
      }
    }
  })();
  if (n) console.log(`redirects: ${n} old blog URLs now point to matching sections`);
  setSetting('redirects_articles_v1', '1');
  invalidate();
}

module.exports = { articlesOnce, middleware, save, remove, moved, importCsv, exportCsv, seedOnce, thaiOnce, resolve, invalidate, normTarget };
