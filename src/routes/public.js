const express = require('express');
const { db } = require('../db');
const { DICT, tr } = require('../i18n');
const { search, getListing, marketStats } = require('../lib/search');
const { json, money } = require('../lib/util');
const SEO = require('../lib/seo');

const router = express.Router();
const TYPES = Object.keys(DICT.type);
const { pageMeta } = require('../content/page-meta');

function areasList() {
  return db.prepare(`SELECT a.*, (SELECT COUNT(*) FROM listings l WHERE l.area_id=a.id AND l.status IN ('published','reserved')) AS n FROM areas a ORDER BY sort, name_en`).all();
}

// ---------- Home ----------
router.get('/', (req, res) => {
  const featured = search({ collection: 'featured', per: 8 }, { group: true }).rows;
  const hot = search({ collection: 'hot', per: 4 }).rows;
  const latest = search({ per: 8 }, { group: true }).rows;
  const projects = db.prepare(`SELECT p.*, a.name_en AS area_name_en, a.name_ru AS area_name_ru, a.name_th AS area_name_th,
      (SELECT COUNT(*) FROM listings l WHERE l.project_id=p.id AND l.status='published') AS n
      FROM projects p LEFT JOIN areas a ON a.id=p.area_id ORDER BY p.featured DESC, p.id DESC LIMIT 4`).all();
  const stats = marketStats().filter(s => s.n_sale || s.n_rent);
  const total = db.prepare(`SELECT COUNT(*) n FROM listings WHERE status IN ('published','reserved')`).get().n;
  const base = res.locals.baseUrl;
  const ld = [SEO.organization(res.locals.settings, base), { '@context': 'https://schema.org', '@type': 'WebSite', '@id': base + '/#website', url: base + res.locals.u('/'), name: res.locals.settings.company_name, inLanguage: res.locals.lang, publisher: { '@id': base + '/#org' } }];
  res.render('home', { title: null, featured, hot, latest, projects, areas: areasList(), stats, total, ld });
});

// ---------- Search: /buy, /rent, /buy/condo, /buy/jomtien, /buy/condo/jomtien ----------
function searchPage(req, res, deal, segs, extra = {}) {
  const f = { ...req.query, deal };
  let seoArea = null, seoType = null;
  const areaSlugs = new Set(db.prepare('SELECT slug FROM areas').all().map(r => r.slug));
  for (const s of segs.filter(Boolean)) {
    if (TYPES.includes(s)) { f.type = s; seoType = s; }
    else if (areaSlugs.has(s)) { f.area = s; seoArea = s; }
    else return false;
  }
  Object.assign(f, extra.filter || {});
  f.featuredFirst = true;
  const result = search(f, { group: true }); // similar units of one project share a card
  const area = seoArea ? db.prepare('SELECT * FROM areas WHERE slug=?').get(seoArea) : null;
  const t = res.locals.t, d = res.locals.d, lang = res.locals.lang;

  // H1 / title built from filters — gives every combination a unique SEO title
  let h1 = extra.h1;
  if (!h1) {
    const what = seoType ? d('type', seoType, true) : tr(lang, 'Property', 'Недвижимость', 'อสังหาริมทรัพย์');
    const verb = deal === 'rent' ? tr(lang, 'for rent', 'в аренду', 'ให้เช่า') : tr(lang, 'for sale', 'на продажу', 'ขาย');
    const where = area ? tr(lang, `in ${area.name_en}`, `— ${area.name_ru || area.name_en}`, `ใน${area.name_th || area.name_en}`) : tr(lang, 'in Pattaya', 'в Паттайе', 'ในพัทยา');
    h1 = `${what} ${verb} ${where}`;
  }
  const S = res.locals.settings;
  const vars = { h1, count: result.total, type: seoType ? d('type', seoType, true) : '', area: area ? (area['name_' + lang] || area.name_en) : tr(lang, 'Pattaya', 'Паттайя', 'พัทยา'), deal: deal === 'rent' ? tr(lang, 'rent', 'в аренду', 'ให้เช่า') : tr(lang, 'sale', 'на продажу', 'ขาย') };
  const u = res.locals.u, crumbs = [[t.home, u('/')]];
  if (extra.collection) crumbs.push([h1]);
  else {
    const seg = deal === 'rent' ? '/rent' : '/buy';
    crumbs.push([deal === 'rent' ? t.rent : t.buy, u(seg)]);
    if (seoType) crumbs.push([d('type', seoType, true), u(seg + '/' + seoType)]);
    if (area) crumbs.push([vars.area, u(seg + (seoType ? '/' + seoType : '') + '/' + area.slug)]);
  }
  res.render('search', {
    title: SEO.fill(SEO.template('search_title', lang, S), vars) || h1,
    metaDescription: SEO.fill(SEO.template('search_description', lang, S), vars),
    ld: crumbs.length > 1 ? [SEO.breadcrumbs(crumbs, res.locals.baseUrl)] : [],
    h1, deal, f, result, area, seoType,
    areas: areasList(), types: TYPES,
    seoText: extra.seoText ?? (area ? res.locals.loc(area, 'seo') : ''),
    intro: extra.intro ?? (area ? res.locals.loc(area, 'intro') : ''),
    baseSearchPath: extra.basePath || req.baseUrl + req.path,
    collection: extra.collection,
    ...(M => { // price trends: the area, or Pattaya as a whole on /buy and /rent without a type
      if (extra.collection || f.poly) return {};
      if (area) return { mk: M.stats('area', area.id), city: M.cityStats(), mkName: vars.area };
      if (!seoType) return { mk: M.cityStats(), city: null, mkName: tr(lang, 'Pattaya', 'Паттайя', 'พัทยา') };
      return {};
    })(require('../lib/market')),
  });
  return true;
}
for (const [seg, deal] of [['buy', 'sale'], ['rent', 'rent']]) {
  router.get(`/${seg}{/:a}{/:b}`, (req, res, next) => {
    if (!searchPage(req, res, deal, [req.params.a, req.params.b])) next();
  });
}

router.get('/collections/:key', (req, res, next) => {
  const c = DICT.collections[req.params.key];
  if (!c) return next();
  searchPage(req, res, req.params.key === 'high-yield' || req.params.key === 'under-3m' || req.params.key === 'price-drop' ? 'sale' : undefined, [], {
    filter: { collection: req.params.key }, h1: c[res.locals.lang] || c.en, collection: req.params.key,
  });
});

router.get('/areas', (req, res) => {
  res.render('areas', { title: res.locals.t.area_guides, areas: areasList(), stats: marketStats(),
    metaDescription: tr(res.locals.lang, 'Pattaya districts for buying and renting property: Jomtien, Pratumnak, Wongamat, Na Kluea, East Pattaya and more.', 'Районы Паттайи для покупки и аренды недвижимости: Джомтьен, Пратамнак, Вонгамат, Наклуа, Восточная Паттайя и другие.', 'ย่านต่างๆ ในพัทยาสำหรับซื้อและเช่าอสังหาริมทรัพย์: จอมเทียน พระตำหนัก วงศ์อมาตย์ นาเกลือ พัทยาตะวันออก และอื่นๆ') });
});
router.get('/areas/:slug', (req, res, next) => {
  const a = db.prepare('SELECT slug FROM areas WHERE slug=?').get(req.params.slug);
  if (!a) return next();
  res.redirect(301, res.locals.u('/buy/' + a.slug));
});

// ---------- Listing detail ----------
router.get('/property/:slug', (req, res, next) => {
  const l = getListing('l.slug = ?', req.params.slug);
  if (!l || l.status === 'draft' && !req.session.user) return next();
  db.prepare('UPDATE listings SET views = views + 1 WHERE id=?').run(l.id);
  require('../lib/insights').view(req, l.id); // dashboard: who looks at what (hot leads, "viewed but nobody writes")
  const photos = db.prepare('SELECT * FROM listing_photos WHERE listing_id=? ORDER BY sort, id').all(l.id);
  const agent = l.agent_id ? db.prepare("SELECT id,name,phone,whatsapp,line_id,languages,photo,CASE WHEN ref_code<>'' AND public_profile=1 AND role<>'admin' THEN ref_code END AS profile FROM users WHERE id=?").get(l.agent_id) : null;
  const project = l.project_id ? db.prepare('SELECT * FROM projects WHERE id=?').get(l.project_id) : null;
  const gone = ['sold', 'rented'].includes(l.status); // closed: the page offers a similar unit instead of a viewing
  const sameDeal = l.deal === 'rent' ? 'rent' : 'sale';
  // closed listings: free units of the same project first
  const inProject = gone && project ? search({ deal: sameDeal, project: project.slug, per: 4 }).rows : [];
  const similar = [...inProject, ...search({ deal: sameDeal, type: l.type, area: l.area_slug, per: 9 }, { group: true }).rows]
    .filter((x, i, a) => x.id !== l.id && a.findIndex(y => y.id === x.id) === i).slice(0, 4);
  const projectUnits = project ? db.prepare(`SELECT COUNT(*) n FROM listings WHERE project_id=? AND status='published'`).get(project.id).n : 0;
  const { lang, t, d, u, settings: S } = res.locals;
  const title = res.locals.loc(l, 'title');
  const areaName = l['area_name_' + lang] || l.area_name_en;
  const rent = l.deal === 'rent';
  const vars = {
    title, ref: l.ref, type: d('type', l.type), area: areaName || tr(lang, 'Pattaya', 'Паттайя', 'พัทยา'), project: project && !/^removed$/i.test(project.name) ? project.name.replace(/\s+/g, ' ').trim() : '',
    deal: rent ? tr(lang, 'rent', 'в аренду', 'ให้เช่า') : tr(lang, 'sale', 'на продажу', 'ขาย'),
    beds: ['land', 'commercial'].includes(l.type) || (!l.bedrooms && l.type !== 'condo') ? '' : l.bedrooms ? tr(lang, `${l.bedrooms} bed${l.bedrooms > 1 ? 's' : ''}`, `спален: ${l.bedrooms}`, `${l.bedrooms} ห้องนอน`) : tr(lang, 'studio', 'студия', 'สตูดิโอ'),
    size: l.area_sqm || l.land_sqm ? `${Math.round(l.area_sqm || l.land_sqm)} ${tr(lang, 'm²', 'м²', 'ตร.ม.')}` : '',
    price: rent ? (l.price_rent ? money(l.price_rent, 'THB', S) + tr(lang, '/mo', '/мес', '/เดือน') : '') : (l.price_sale ? money(l.price_sale, 'THB', S) : ''),
    excerpt: SEO.plain(res.locals.loc(l, 'description'), 120),
    ...SEO.listingWords(l, lang), // {beds_type} {for_deal} {deal_verb} {price_short}
  };
  const seg = rent ? '/rent' : '/buy';
  const crumbs = [[t.home, u('/')], [rent ? t.rent : t.buy, u(seg)], [d('type', l.type, true), u(seg + '/' + l.type)]];
  if (l.area_slug) crumbs.push([areaName, u(seg + '/' + l.type + '/' + l.area_slug)]);
  crumbs.push([title]);
  res.render('listing', {
    title: SEO.fill(SEO.template('listing_title', lang, S), vars) || `${title} — ${l.ref}`,
    metaDescription: SEO.fill(SEO.template('listing_description', lang, S), vars),
    entitySeo: {
      title: lang === 'en' ? l.meta_title : l['meta_title_' + lang], description: lang === 'en' ? l.meta_description : l['meta_description_' + lang],
      h1: l['h1_' + lang], canonical: l.canonical, og_image: l.og_image, schema_json: l.schema_json, noindex: !!l.noindex || l.status === 'draft',
    },
    ld: [SEO.breadcrumbs(crumbs, res.locals.baseUrl)],
    ogType: 'product',
    ogImage: `/media/og/listing/${l.id}${lang === 'ru' ? '-ru' : ''}.jpg`, // branded preview, src/lib/media.js
    l, gone, inProject, photos, agent, project, similar, projectUnits, amenities: json(l.amenities),
    ...(LX => ({ history: LX.priceHistory(l), verifiedInfo: LX.verified(l, S), fair: LX.fairPrice(l, S), nearby: LX.nearby(l, S) }))(require('../lib/listing-extras')),
  });
});

// ---------- Sold & rented archive (/sold) ----------
router.get('/sold', (req, res) => {
  const { lang, settings: S } = res.locals;
  const f = { area: req.query.area || '', type: req.query.type || '', sort: 'closed', page: req.query.page, per: 24 };
  const result = search(f, { gone: true });
  if (S.sold_show_price === '0') for (const r of result.rows) { r.price_sale = null; r.price_rent = null; r.price_old = null; }
  const counts = db.prepare(`SELECT SUM(status='sold') sold, SUM(status='rented') rented FROM listings WHERE status IN ('sold','rented') AND COALESCE(updated_at, created_at) >= datetime('now','-365 days')`).get();
  res.render('sold', {
    title: tr(lang, 'Sold and rented properties in Pattaya', 'Проданные и сданные объекты в Паттайе', 'ทรัพย์สินที่ขายและเช่าแล้วในพัทยา'),
    metaDescription: pageMeta(res, 'sold'),
    result, f, counts, areas: areasList(), types: TYPES,
  });
});

// ---------- Owner report: private link the agent sends to the property owner ----------
router.get('/owner/:token', (req, res, next) => {
  const r = require('../lib/owner-report').report(req.params.token);
  if (!r) return next();
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.render('owner', { title: tr(res.locals.lang, 'Owner report · ', 'Отчёт для собственника · ', 'รายงานสำหรับเจ้าของ · ') + r.l.ref, robots: 'noindex, nofollow', noCta: true, r });
});

// ---------- Projects ----------
router.get('/projects', (req, res) => {
  const stage = req.query.stage;
  const projects = db.prepare(`SELECT p.*, a.name_en AS area_name_en, a.name_ru AS area_name_ru, a.name_th AS area_name_th,
      (SELECT COUNT(*) FROM listings l WHERE l.project_id=p.id AND l.status='published') AS n,
      (SELECT MIN(price_sale) FROM listings l WHERE l.project_id=p.id AND l.status='published') AS min_price
      FROM projects p LEFT JOIN areas a ON a.id=p.area_id ${stage ? 'WHERE p.stage=@stage' : ''} ORDER BY p.featured DESC, p.name`).all(stage ? { stage } : {});
  res.render('projects', { title: res.locals.t.projects, metaDescription: pageMeta(res, 'projects', { count: projects.length }), projects, stage });
});
router.get('/projects/:slug', (req, res, next) => {
  const p = db.prepare(`SELECT p.*, a.name_en AS area_name_en, a.name_ru AS area_name_ru, a.name_th AS area_name_th, a.slug AS area_slug FROM projects p LEFT JOIN areas a ON a.id=p.area_id WHERE p.slug=?`).get(req.params.slug);
  if (!p) return next();
  const units = search({ project: p.slug, per: 200, sort: 'price_asc' });
  const { lang, t, u, settings: S, baseUrl } = res.locals;
  const areaName = p['area_name_' + lang] || p.area_name_en;
  const vars = { name: p.name, area: areaName || 'Pattaya', developer: p.developer || '', year: p.completion_year || '', units_for_sale: units.total,
    price_from: p.price_from ? money(p.price_from, 'THB', S) : '', excerpt: SEO.plain(res.locals.loc(p, 'description'), 120),
    price_from_text: p.price_from ? tr(lang, `, prices from ${money(p.price_from, 'THB', S)}`, `, цены от ${money(p.price_from, 'THB', S)}`, ` ราคาเริ่มต้น ${money(p.price_from, 'THB', S)}`) : '' };
  const pageUrl = baseUrl + u('/projects/' + p.slug);
  const ld = [SEO.breadcrumbs([[t.home, u('/')], [t.projects, u('/projects')], [p.name]], baseUrl), {
    '@context': 'https://schema.org', '@type': 'ApartmentComplex', name: p.name, url: pageUrl,
    description: SEO.plain(res.locals.loc(p, 'description'), 300) || undefined, image: p.cover ? (s => /^https?:/.test(s) ? s : baseUrl + s)(res.locals.img(p.cover, 'lg')) : undefined,
    numberOfAccommodationUnits: p.units || undefined,
    address: { '@type': 'PostalAddress', addressLocality: areaName || 'Pattaya', addressRegion: 'Chonburi', addressCountry: 'TH' },
    geo: p.lat ? { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lng } : undefined,
  }];
  res.render('project', {
    title: SEO.fill(SEO.template('project_title', lang, S), vars) || p.name,
    metaDescription: SEO.fill(SEO.template('project_description', lang, S), vars),
    entitySeo: { title: p['meta_title_' + lang], description: p['meta_description_' + lang], h1: p['h1_' + lang], canonical: p.canonical, og_image: p.og_image, schema_json: p.schema_json, noindex: !!p.noindex },
    ld, p, units: units.rows, facilities: json(p.facilities), mk: require('../lib/market').stats('project', p.id), city: require('../lib/market').cityStats(), mkName: p.name, ogImage: `/media/og/project/${p.id}${res.locals.lang === 'ru' ? '-ru' : ''}.jpg` });
});

// ---------- Static-ish pages ----------
router.get('/favorites', (req, res) => res.render('collection-client', { title: res.locals.t.favorites, metaDescription: pageMeta(res, 'favorites'), mode: 'favorites', robots: 'noindex, follow' }));
router.get('/compare', (req, res) => res.render('collection-client', { title: res.locals.t.compare, metaDescription: pageMeta(res, 'compare'), mode: 'compare', robots: 'noindex, follow' }));
router.get('/list-your-property', (req, res) => res.render('list-property', { title: res.locals.t.list_property, metaDescription: pageMeta(res, 'list_property'), areas: areasList() }));
router.get('/contact', (req, res) => {
  const team = teamList();
  res.render('contact', { title: res.locals.t.contact, metaDescription: pageMeta(res, 'contact'), team });
});
const PAGES = require('../content/pages');
function teamList() { return db.prepare(`SELECT id,name,phone,whatsapp,line_id,languages,photo,CASE WHEN ref_code<>'' AND public_profile=1 AND role<>'admin' THEN ref_code END AS profile FROM users WHERE active=1 AND role IN ('agent','manager') ORDER BY id`).all(); }
router.get('/about', (req, res) => {
  const c0 = PAGES.about[res.locals.lang] || PAGES.about.en, st = res.locals.settings;
  const own = st['about_body_' + res.locals.lang] || (res.locals.lang !== 'en' ? '' : st.about_body_en);
  const c = own ? { ...c0, body: own, lead: st['about_lead_' + res.locals.lang] || c0.lead } : c0; // Settings → Brand: own About text
  const total = db.prepare(`SELECT COUNT(*) n FROM listings WHERE status IN ('published','reserved')`).get().n;
  res.render('about', { title: c.title, metaDescription: c.meta, c, team: teamList(), total });
});
router.get('/guide', (req, res) => {
  const c = PAGES.guide[res.locals.lang] || PAGES.guide.en;
  res.render('guide', { title: c.title, metaDescription: c.meta, c });
});
router.get('/privacy', (req, res) => {
  const { lang, settings: S } = res.locals;
  const own = S['privacy_body_' + lang] || (lang === 'en' ? '' : S.privacy_body_en); // Settings → Brand: the agency's own text
  res.render('privacy', { title: res.locals.t.privacy, own: own && own.trim() ? own : '', c: require('../content/privacy').policy(lang, S),
    metaDescription: tr(lang, `How ${S.company_name} collects, uses and protects personal data under the GDPR and the Thai PDPA.`, `Как ${S.company_name} собирает, использует и защищает персональные данные по GDPR и закону Таиланда PDPA.`, `${S.company_name} เก็บรวบรวม ใช้ และคุ้มครองข้อมูลส่วนบุคคลอย่างไร ตาม GDPR และ PDPA ของไทย`) });
});

module.exports = router;
