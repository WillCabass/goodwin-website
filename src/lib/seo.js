// SEO layer: meta templates, per-URL overrides, robots rules and JSON-LD helpers.
//
// Priority for every field (title, description, H1, canonical, robots, OG, schema):
//   1. Admin → SEO → Pages: override for this exact URL + language  (seo_pages)
//   2. Fields on the object itself (listing / project "SEO" block)
//   3. Templates from Admin → SEO → Templates  ({placeholders})
//   4. Built-in defaults of the page
const { db, getSettings } = require('../db');

// Default templates. Each can be changed in Admin → SEO → Templates (settings key seo_tpl_<name>_<lang>).
const TEMPLATES = {
  listing_title: {
    en: '{beds_type} {for_deal} in {area}, {project}, {price_short} — {ref}',
    ru: '{deal_verb} {beds_type}, {area}, {project}, {price_short} — {ref}',
    th: '{deal_verb}{beds_type} {area} {project} {price_short} — {ref}',
    help: '{beds_type} {for_deal} {deal_verb} {area} {project} {price_short} {ref} {title} {type} {deal} {beds} {price} {size}',
  },
  listing_description: {
    en: '{type} for {deal} in {area}: {beds}, {size}, {price}. Ref {ref}. Photos, location and details from {company}, Pattaya.',
    ru: '{type} {deal} — {area}: {beds}, {size}, {price}. Объект {ref}. Фото, расположение и детали от {company}, Паттайя.',
    th: '{type}{deal} {area}: {beds}, {size}, {price} รหัส {ref} ภาพ ทำเล และรายละเอียดจาก {company} พัทยา',
    help: '{title} {ref} {type} {deal} {beds} {area} {price} {size} {project} {excerpt} {company}',
  },
  project_title: {
    en: '{name} — condo project in {area}, Pattaya',
    ru: '{name} — жилой комплекс, {area}, Паттайя',
    th: '{name} — โครงการคอนโดใน{area} พัทยา',
    help: '{name} {area} {developer} {year} {price_from} {units_for_sale}',
  },
  project_description: {
    en: '{name} in {area}, Pattaya: units for sale and rent{price_from_text}. Developer, facilities, location and current prices.',
    ru: '{name} — {area}, Паттайя: квартиры на продажу и в аренду{price_from_text}. Застройщик, инфраструктура, расположение и цены.',
    th: '{name} {area} พัทยา: ยูนิตขายและให้เช่า{price_from_text} ผู้พัฒนาโครงการ สิ่งอำนวยความสะดวก ทำเล และราคาล่าสุด',
    help: '{name} {area} {developer} {year} {price_from} {price_from_text} {units_for_sale} {excerpt}',
  },
  search_title: {
    en: '{h1}',
    ru: '{h1}',
    th: '{h1}',
    help: '{h1} {type} {area} {deal} {count}',
  },
  search_description: {
    en: '{h1}: {count} verified listings with photos and prices. {company} — real estate agency in Pattaya.',
    ru: '{h1}: {count} проверенных объектов с фото и ценами. {company} — агентство недвижимости в Паттайе.',
    th: '{h1}: {count} ประกาศที่ตรวจสอบแล้ว พร้อมภาพและราคา {company} เอเจนซีอสังหาริมทรัพย์ในพัทยา',
    help: '{h1} {type} {area} {deal} {count}',
  },
};

function template(name, lang, settings = getSettings()) {
  const t = TEMPLATES[name];
  return settings[`seo_tpl_${name}_${lang}`] || (t && (t[lang] || t.en)) || '';
}

// "{a} and {b}" → values; empty placeholders disappear together with doubled spaces / dangling commas
function fill(str, vars) {
  vars = { company: getSettings().company_name || '', ...vars };
  return String(str || '')
    .replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? '' : String(vars[k])))
    .replace(/\s+([,.:;])/g, '$1').replace(/([,:;])(\s*[,:;])+/g, '$1').replace(/[,:;]\s*\./g, '.').replace(/[,:;]\s*([—–])/g, ' $1').replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ').replace(/^[\s,–—-]+|[\s,–—-]+$/g, '').trim();
}

function plain(html, max = 160) {
  const s = String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).replace(/[,.;:\s]+$/, '') + '…';
}

// Placeholders of the listing title: "2-bedroom condo" + "for sale" + "in Jomtien", "Купить кондо, 2 спальни", "ขายคอนโด 2 ห้องนอน"
const TYPE_ACC_RU = { condo: 'кондо', house: 'дом', villa: 'виллу с бассейном', townhouse: 'таунхаус', land: 'землю', commercial: 'коммерческую недвижимость' };
function listingWords(l, lang) {
  const rent = l.deal === 'rent', gone = l.status === 'sold' || l.status === 'rented', sold = l.status === 'sold';
  const n = ['land', 'commercial'].includes(l.type) ? 0 : Number(l.bedrooms) || 0;
  const studio = l.type === 'condo' && l.bedrooms === 0;
  const type = require('../i18n').d('type', l.type, lang);
  const price = Number(rent ? l.price_rent : l.price_sale) || 0;
  const m = Math.round(price / 1e4) / 100; // 12.95
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  if (lang === 'ru') {
    const beds = studio ? 'студия' : n ? `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'спальня' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'спальни' : 'спален'}` : '';
    const noun = gone ? type.charAt(0).toLowerCase() + type.slice(1) : TYPE_ACC_RU[l.type] || type;
    return {
      beds, beds_type: noun + (beds ? ', ' + beds : ''),
      for_deal: gone ? (sold ? 'продано' : 'сдано') : rent ? 'в аренду' : 'на продажу',
      deal_verb: gone ? (sold ? 'Продано:' : 'Сдано:') : rent ? 'Снять' : 'Купить',
      price_short: !price ? '' : rent ? `฿${price.toLocaleString('en-US')}/мес` : price >= 1e6 ? `฿${String(m).replace('.', ',')} млн` : `฿${price.toLocaleString('en-US')}`,
    };
  }
  if (lang === 'th') return {
    beds_type: type + (studio ? ' สตูดิโอ' : n ? ` ${n} ห้องนอน` : ''),
    for_deal: gone ? (sold ? 'ขายแล้ว' : 'เช่าแล้ว') : rent ? 'ให้เช่า' : 'ขาย',
    deal_verb: gone ? (sold ? 'ขายแล้ว: ' : 'เช่าแล้ว: ') : rent ? 'ให้เช่า' : 'ขาย',
    price_short: !price ? '' : rent ? `฿${price.toLocaleString('en-US')}/เดือน` : price >= 1e6 ? `฿${m} ล้าน` : `฿${price.toLocaleString('en-US')}`,
  };
  const noun = type.toLowerCase();
  return {
    beds_type: cap(studio ? 'studio ' + noun : n ? `${n}-bedroom ${noun}` : l.type === 'commercial' ? 'commercial property' : noun),
    for_deal: gone ? (sold ? 'sold' : 'rented out') : rent ? 'for rent' : 'for sale',
    deal_verb: gone ? (sold ? 'Sold:' : 'Rented out:') : rent ? 'Rent' : 'Buy',
    price_short: !price ? '' : rent ? `฿${price.toLocaleString('en-US')}/mo` : price >= 1e6 ? `฿${m}M` : `฿${price.toLocaleString('en-US')}`,
  };
}

// ---------- per-URL overrides ----------
function normPath(p) {
  let s = String(p || '/').trim();
  try { if (/^https?:\/\//i.test(s)) s = new URL(s).pathname; } catch {}
  s = s.split('?')[0].split('#')[0];
  try { s = decodeURIComponent(s); } catch {}
  if (!s.startsWith('/')) s = '/' + s;
  s = s.replace(/\/{2,}/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s || '/';
}
// "/ru/buy/condo" → { lang: 'ru', path: '/buy/condo' }
function splitLang(p, langs = require('../i18n').LANGS) {
  const s = normPath(p);
  for (const l of langs) {
    if (l === 'en') continue;
    if (s === '/' + l) return { lang: l, path: '/' };
    if (s.startsWith('/' + l + '/')) return { lang: l, path: s.slice(l.length + 1) };
  }
  return { lang: 'en', path: s };
}

const getOverride = (path, lang) => db.prepare('SELECT * FROM seo_pages WHERE path=? AND lang=?').get(normPath(path), lang) || null;

// Partial update of a URL override (fields not in `patch` stay as they are); empty row is deleted
const PAGE_FIELDS = ['title', 'description', 'h1', 'intro', 'text_html', 'canonical', 'robots', 'og_title', 'og_description', 'og_image', 'schema_json', 'priority', 'changefreq'];
function upsertPageOverride(path, lang, patch) {
  const p = normPath(path);
  const cur = getOverride(p, lang) || { in_sitemap: 1 };
  const v = { path: p, lang };
  for (const f of PAGE_FIELDS) {
    const x = f in patch ? patch[f] : cur[f];
    v[f] = x == null || String(x).trim() === '' ? null : (f === 'priority' ? (Number.isFinite(Number(x)) ? Number(x) : null) : String(x).trim());
  }
  v.in_sitemap = 'in_sitemap' in patch ? (patch.in_sitemap ? 1 : 0) : (cur.in_sitemap ?? 1);
  if (v.schema_json) JSON.parse(v.schema_json); // throws on invalid JSON
  if (v.robots && !ROBOTS.includes(v.robots)) throw new Error('robots must be one of: ' + ROBOTS.join(' | '));
  if (PAGE_FIELDS.every(f => v[f] == null) && v.in_sitemap === 1) { db.prepare('DELETE FROM seo_pages WHERE path=? AND lang=?').run(p, lang); return null; }
  db.prepare(`INSERT INTO seo_pages (path, lang, ${PAGE_FIELDS.join(',')}, in_sitemap, updated_at) VALUES (@path, @lang, ${PAGE_FIELDS.map(f => '@' + f).join(',')}, @in_sitemap, datetime('now'))
    ON CONFLICT(path, lang) DO UPDATE SET ${PAGE_FIELDS.map(f => `${f}=excluded.${f}`).join(',')}, in_sitemap=excluded.in_sitemap, updated_at=datetime('now')`).run(v);
  return getOverride(p, lang);
}

const ROBOTS = ['index, follow', 'noindex, follow', 'noindex, nofollow', 'index, nofollow'];

// Query parameters that do not create a new page (tracking, pagination)
const NEUTRAL_PARAMS = /^(page|utm_\w+|gclid|fbclid|yclid|gbraid|wbraid|msclkid|_ga|ref)$/;
function hasFilterParams(query) {
  return Object.entries(query || {}).some(([k, v]) => !NEUTRAL_PARAMS.test(k) && v !== '' && v != null);
}

// JSON-LD <script>; accepts an object or a JSON string typed in the admin
function ldScript(obj) {
  if (!obj) return '';
  let data = obj;
  if (typeof obj === 'string') {
    const s = obj.trim();
    if (!s) return '';
    try { data = JSON.parse(s); } catch { return `<!-- invalid JSON-LD in admin: ${s.slice(0, 40).replace(/--/g, '')}… -->`; }
  }
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

function breadcrumbs(items, baseUrl) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(url ? { item: baseUrl + url } : {}) })),
  };
}

function organization(settings, baseUrl) {
  return {
    '@context': 'https://schema.org', '@type': 'RealEstateAgent', '@id': baseUrl + '/#org',
    name: settings.company_name, url: baseUrl + '/', logo: baseUrl + '/img/logo.png', image: baseUrl + '/img/og-default.jpg',
    telephone: settings.phone, email: settings.email || undefined, foundingDate: settings.founded || undefined,
    address: { '@type': 'PostalAddress', streetAddress: settings.address, addressLocality: 'Pattaya', addressRegion: 'Chonburi', addressCountry: 'TH' },
    sameAs: [settings.facebook, settings.instagram, settings.youtube].filter(Boolean),
    aggregateRating: settings.google_rating && Number(settings.google_reviews) > 0
      ? { '@type': 'AggregateRating', ratingValue: settings.google_rating, reviewCount: settings.google_reviews } : undefined,
    areaServed: { '@type': 'City', name: 'Pattaya' },
  };
}

module.exports = { listingWords, PAGE_FIELDS, upsertPageOverride, TEMPLATES, template, fill, plain, normPath, splitLang, getOverride, ROBOTS, hasFilterParams, ldScript, breadcrumbs, organization };
