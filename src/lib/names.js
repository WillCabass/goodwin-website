// Tidy names that come from imports or quick typing: project and developer names, listing titles,
// and the short card title "Type · Bedrooms · Project".
const { d, tr } = require('../i18n');

const SMALL = new Set(['a', 'an', 'and', 'at', 'by', 'de', 'in', 'la', 'of', 'on', 'or', 'the', 'to', 'with']);
// Misspelt or stylised names that no rule can guess
const FIX = {
  'sands condominum': 'Sands Condominium',
  'sc asset corporation plc.': 'SC Asset Corporation Plc.',
  'ess developments': 'ESS Developments',
};
const cap = w => w.replace(/^([("'“‘]*)(\p{Ll})/u, (m, a, b) => a + b.toUpperCase());

// spaces, stray punctuation, "(Sale)" notes left by agents
function tidy(s) {
  return String(s ?? '').replace(/\u00a0/g, ' ')
    .replace(/\(\s*(sale|sales|rent|rental)\s*\)/gi, ' ')
    .replace(/\s+([,.;:])/g, '$1').replace(/\s+/g, ' ')
    .replace(/^[\s,;.·-]+|[\s,;·-]+$/g, '')
    .replace(/(\S+?)\.$/, (m, w) => (/^(ltd|plc|co|inc|corp|.*\..*)$/i.test(w) ? m : w)).trim();
}
// "nova trend" → "Nova Trend"; words that already have a capital letter (LK, C-View, iCondo) stay as typed
const capWords = s => s.split(' ').map((w, i) => (i && SMALL.has(w) ? w : cap(w))).join(' ');

function projectName(s) {
  const v = tidy(s);
  return FIX[v.toLowerCase()] || capWords(v);
}
function developerName(s) {
  let v = tidy(s);
  if (!v) return null;
  if (FIX[v.toLowerCase()]) return FIX[v.toLowerCase()];
  // a company typed in capitals: "ORIGIN PROPERTY PUBLIC COMPANY LIMITED"
  if (v.length > 12 && v.includes(' ') && v === v.toUpperCase() && !/[.&]/.test(v)) v = v.toLowerCase();
  v = v.replace(/\bco\s*\.?\s*,\s*ltd\b\.?/gi, 'Co., Ltd.');
  return capWords(v).replace(/^Mr\.(?=\S)/, 'Mr. ');
}

// ---------- listing titles ----------
const JUNK = /^(removed|deleted|delete|draft|test|copy|untitled|no title|n\/?a|tba|[-–—.?\s\d]*)$/i;
const isJunkTitle = s => JUNK.test(String(s ?? '').trim());
// A usable title: spaces fixed, first letters capitalised when it is all lower case, junk → name of the project
function listingTitle(s, project) {
  if (isJunkTitle(s)) return project ? projectName(project) : null;
  const v = String(s).replace(/\s+/g, ' ').trim();
  return v === v.toLowerCase() ? projectName(v) : v;
}

// ---------- counting words ----------
function plural(lang, n, en, ru, th) { // en: [one, many], ru: [1, 2–4, 5+], th: one form
  if (lang === 'ru') { const a = n % 10, b = n % 100; return ru[a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 1 : 2]; }
  return lang === 'th' ? th : en[n === 1 ? 0 : 1];
}
const units = (lang, n) => `${n} ${plural(lang, n, ['unit', 'units'], ['объект', 'объекта', 'объектов'], 'ยูนิต')}`;
const similarUnits = (lang, n) => `${n} ${plural(lang, n, ['similar unit', 'similar units'], ['похожий объект', 'похожих объекта', 'похожих объектов'], 'ยูนิตที่คล้ายกัน')}`;
const bedsLabel = (lang, n) => (!n ? tr(lang, 'Studio', 'Студия', 'สตูดิโอ')
  : `${n} ${plural(lang, n, ['bedroom', 'bedrooms'], ['спальня', 'спальни', 'спален'], 'ห้องนอน')}`);

// ---------- card title ----------
// Condo · 1 bedroom · Copacabana Coral Reef. Without a project: a short place-like title
// ("Baan Chai Nam") or the area; long SEO sentences stay on the listing page only.
const SENTENCE = /\d-?\s?(bed|br\b)|\bbedrooms?\b|\b(spacious|modern|luxury|cozy|charming|comfortable|elegant|private|near|situated|in|for (rent|sale))\b|^(pool villa|house|townhouse|condo|apartment)\b/i;
function cardTitle(l, lang = 'en') {
  const own = listingTitle(l.title_en);
  const area = l['area_name_' + lang] || l.area_name_en || tr(lang, 'Pattaya', 'Паттайя', 'พัทยา');
  const place = l.project_name || (own && own.length <= 34 && !SENTENCE.test(own) ? projectName(own) : area);
  const type = d('type', l.type, lang);
  const homes = !['land', 'commercial'].includes(l.type);
  // a house or a commercial unit with 0 bedrooms means "not filled in", not a studio
  const beds = homes && (l.bedrooms || l.type === 'condo') ? bedsLabel(lang, l.bedrooms) : '';
  return [type, beds, place].filter(Boolean).join(' · ');
}

// ---------- one-off clean-up of what is already in the database ----------
// Runs once per site. Later edits in the CMS are left alone; imports and the daily sync use the same rules (rows.js).
function normalizeOnce(db) {
  if (db.prepare(`SELECT 1 FROM settings WHERE key='names_v1'`).get()) return 0;
  let n = 0;
  db.transaction(() => {
    const upP = db.prepare('UPDATE projects SET name=?, developer=? WHERE id=?');
    for (const p of db.prepare('SELECT id, name, developer FROM projects').all()) {
      const name = projectName(p.name) || p.name, dev = developerName(p.developer);
      if (name !== p.name || dev !== p.developer) { upP.run(name, dev, p.id); n++; }
    }
    const upL = db.prepare('UPDATE listings SET title_en=?, title_ru=? WHERE id=?');
    for (const l of db.prepare('SELECT l.id, l.title_en, l.title_ru, p.name AS project FROM listings l LEFT JOIN projects p ON p.id=l.project_id').all()) {
      const en = listingTitle(l.title_en, l.project) || l.title_en;
      const ru = l.title_ru ? listingTitle(l.title_ru, l.project) : l.title_ru;
      if (en !== l.title_en || ru !== l.title_ru) { upL.run(en, ru, l.id); n++; }
    }
    db.prepare(`INSERT INTO settings (key, value) VALUES ('names_v1', ?)`).run(String(n));
  })();
  if (n) console.log(`names: ${n} project / listing names tidied`);
  return n;
}

module.exports = { projectName, developerName, listingTitle, isJunkTitle, cardTitle, bedsLabel, units, similarUnits, plural, normalizeOnce };
