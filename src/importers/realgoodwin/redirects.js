// Builds the 301 redirect map old realgoodwin.com URL → new site URL from the scraper JSON.
// Output: $DATA_DIR/import/redirects.csv (old_path,new_path,kind,lang,note) — paths are decoded (UTF-8).
// Usage: node src/importers/realgoodwin/redirects.js [--file data/import/realgoodwin.json] [--out data/import/redirects.csv]
const fs = require('fs');
const path = require('path');
const { BY_LOCATION } = require('./areas');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', 'data');
const FILE = opt('file', path.join(DATA_DIR, 'import', 'realgoodwin.json'));
const OUT = opt('out', path.join(DATA_DIR, 'import', 'redirects.csv'));
const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));

const TYPES = { condos: 'condo', houses: 'house', villas: 'villa', townhouses: 'townhouse', lands: 'land', commercials: 'commercial' };
const AREA = { ...BY_LOCATION, 'na-kluea': 'naklua' }; // nong-prue is too broad → whole Pattaya
const p = u => decodeURIComponent(new URL(u).pathname).replace(/\/$/, '') || '/';
const rows = [];
const add = (oldUrl, newPath, kind, lang, note = '') => {
  if (!oldUrl) return;
  const o = p(oldUrl);
  rows.push({ old: o, new: newPath, kind, lang, note: o === newPath ? 'same URL, no redirect needed' : note });
};
const withLang = (alt, enPath, kind, extra = {}) => {
  for (const [lang, url] of Object.entries(alt || {})) {
    if (lang === 'x-default') continue;
    add(url, lang === 'ru' || lang === 'th' ? (enPath === '/' ? `/${lang}/` : `/${lang}` + enPath) : enPath, kind, lang, extra.note || '');
  }
};

for (const l of data.listings) {
  const slug = decodeURIComponent(l.old_url.split('/').pop());
  withLang(Object.keys(l.old_urls).length ? l.old_urls : { en: l.old_url }, `/property/${slug}`, 'listing');
}
for (const x of data.projects) {
  const slug = decodeURIComponent(x.old_url.split('/').pop());
  withLang(Object.keys(x.old_urls).length ? x.old_urls : { en: x.old_url }, `/projects/${slug}`, 'project');
}
for (const o of data.otherPages) {
  const en = p(o.loc);
  let target = '/', note = '';
  if (o.sitemap === 'property-search') {
    const seg = en.split('/').filter(Boolean); // for-sale, condos, chon-buri, pattaya, nong-prue, 2-beds
    const deal = seg[0] === 'for-rent' ? 'rent' : 'buy';
    const type = TYPES[seg[1]];
    let area = null, beds = null;
    for (const s of seg.slice(2)) {
      if (/^\d+-beds$/.test(s)) beds = parseInt(s, 10);
      else if (AREA[s]) area = AREA[s];
    }
    target = '/' + [deal, type, area].filter(Boolean).join('/') + (beds ? `?beds=${Math.min(beds, 4)}` : '');
  } else if (o.sitemap === 'static-pages') {
    target = { '/en': '/', '/contact': '/contact', '/about-us': '/contact', '/privacy-policy': '/privacy', '/terms-of-service': '/privacy' }[en] || '/';
    if (en === '/about-us' || en === '/terms-of-service') note = 'TODO: page not built yet';
  } else {
    target = require('../../content/article-redirects').targetFor(en) || '/guide'; note = 'blog: closest section until the article is moved';
  }
  add(o.loc, target, o.sitemap, 'en', note);
  if (Object.keys(o.alt || {}).length) withLang(Object.fromEntries(Object.entries(o.alt).filter(([k]) => k !== 'en')), target.split('?')[0], o.sitemap, { note });
}

const seen = new Set();
const uniq = rows.filter(r => (seen.has(r.old) ? false : seen.add(r.old)));
const csv = v => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, 'old_path,new_path,kind,lang,note\n' + uniq.map(r => [r.old, r.new, r.kind, r.lang, r.note].map(csv).join(',')).join('\n') + '\n');
const need = uniq.filter(r => r.old !== r.new).length;
console.log(`${uniq.length} old URLs → ${OUT} (${need} need a 301, ${uniq.length - need} unchanged)`);
