// Apply bundled content (district SEO texts + FAQ, brand settings) to an existing database
// without touching listings, leads or projects. Usage: npm run content  [-- --force]
// Without --force only empty fields and demo placeholders are filled, so CMS edits are kept.
const { db, setSetting, getSettings } = require('../db');
const AREAS = require('./areas');
const force = process.argv.includes('--force');

const isDemo = v => !v || v === '[]' || /^<h2>(Buying property in|Покупка недвижимости:)/.test(v);
let n = 0;
for (const a of AREAS) {
  const row = db.prepare('SELECT * FROM areas WHERE slug=?').get(a.slug);
  if (!row) {
    db.prepare(`INSERT INTO areas (slug,name_en,name_ru,lat,lng,intro_en,intro_ru,seo_en,seo_ru,faq_en,faq_ru) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(a.slug, a.name_en, a.name_ru, a.lat, a.lng, a.intro_en, a.intro_ru, a.seo_en, a.seo_ru, JSON.stringify(a.faq_en), JSON.stringify(a.faq_ru));
    n++; continue;
  }
  const upd = {};
  for (const f of ['name_en', 'name_ru', 'intro_en', 'intro_ru', 'seo_en', 'seo_ru', 'faq_en', 'faq_ru']) {
    const val = f.startsWith('faq') ? JSON.stringify(a[f]) : a[f];
    if (val !== row[f] && (force || isDemo(row[f]))) upd[f] = val;
  }
  if (Object.keys(upd).length) {
    db.prepare(`UPDATE areas SET ${Object.keys(upd).map(k => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...upd, id: row.id });
    n++;
  }
}
const s = getSettings();
const brand = { facebook: 'https://www.facebook.com/realgoodwin.thai', instagram: 'https://www.instagram.com/realgoodwin.thai/', founded: '2014' };
for (const [k, v] of Object.entries(brand)) if (force || !s[k] || /^https:\/\/www\.(facebook|instagram)\.com\/$/.test(s[k])) setSetting(k, v);
if (force || !s.years || s.years === '10') setSetting('years', String(new Date().getFullYear() - 2014));
console.log(`Content applied: ${n} areas updated${force ? ' (forced)' : ''}.`);
