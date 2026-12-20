const express = require('express');
const { db } = require('../db');
const { DICT } = require('../i18n');
const { search, getListing, marketStats } = require('../lib/search');
const { json } = require('../lib/util');

const router = express.Router();
const TYPES = Object.keys(DICT.type);

function areasList() {
  return db.prepare(`SELECT a.*, (SELECT COUNT(*) FROM listings l WHERE l.area_id=a.id AND l.status IN ('published','reserved')) AS n FROM areas a ORDER BY sort, name_en`).all();
}

// ---------- Home ----------
router.get('/', (req, res) => {
  const featured = search({ collection: 'featured', per: 8 }).rows;
  const hot = search({ collection: 'hot', per: 4 }).rows;
  const latest = search({ per: 8 }).rows;
  const projects = db.prepare(`SELECT p.*, a.name_en AS area_name_en, a.name_ru AS area_name_ru,
      (SELECT COUNT(*) FROM listings l WHERE l.project_id=p.id AND l.status='published') AS n
      FROM projects p LEFT JOIN areas a ON a.id=p.area_id ORDER BY p.featured DESC, p.id DESC LIMIT 4`).all();
  const stats = marketStats().filter(s => s.n_sale || s.n_rent);
  const total = db.prepare(`SELECT COUNT(*) n FROM listings WHERE status IN ('published','reserved')`).get().n;
  res.render('home', { title: null, featured, hot, latest, projects, areas: areasList(), stats, total });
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
  const result = search(f);
  const area = seoArea ? db.prepare('SELECT * FROM areas WHERE slug=?').get(seoArea) : null;
  const t = res.locals.t, d = res.locals.d, lang = res.locals.lang;

  // H1 / title built from filters — gives every combination a unique SEO title
  let h1 = extra.h1;
  if (!h1) {
    const what = seoType ? d('type', seoType, true) : (lang === 'ru' ? 'Недвижимость' : 'Property');
    const verb = deal === 'rent' ? (lang === 'ru' ? 'в аренду' : 'for rent') : (lang === 'ru' ? 'на продажу' : 'for sale');
    const where = area ? (lang === 'ru' ? `— ${area.name_ru || area.name_en}` : `in ${area.name_en}`) : (lang === 'ru' ? 'в Паттайе' : 'in Pattaya');
    h1 = `${what} ${verb} ${where}`;
  }
  res.render('search', {
    title: h1, h1, deal, f, result, area, seoType,
    areas: areasList(), types: TYPES,
    seoText: extra.seoText ?? (area ? res.locals.loc(area, 'seo') : ''),
    intro: extra.intro ?? (area ? res.locals.loc(area, 'intro') : ''),
    baseSearchPath: extra.basePath || req.baseUrl + req.path,
    collection: extra.collection,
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
    metaDescription: res.locals.lang === 'ru' ? 'Районы Паттайи для покупки и аренды недвижимости: Джомтьен, Пратамнак, Вонгамат, Наклуа, Восточная Паттайя и другие.' : 'Pattaya districts for buying and renting property: Jomtien, Pratumnak, Wongamat, Na Kluea, East Pattaya and more.' });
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
  const photos = db.prepare('SELECT * FROM listing_photos WHERE listing_id=? ORDER BY sort, id').all(l.id);
  const agent = l.agent_id ? db.prepare('SELECT id,name,phone,whatsapp,line_id,languages,photo FROM users WHERE id=?').get(l.agent_id) : null;
  const project = l.project_id ? db.prepare('SELECT * FROM projects WHERE id=?').get(l.project_id) : null;
  const similar = search({ deal: l.deal === 'rent' ? 'rent' : 'sale', type: l.type, area: l.area_slug, per: 5 }).rows.filter(x => x.id !== l.id).slice(0, 4);
  const projectUnits = project ? db.prepare(`SELECT COUNT(*) n FROM listings WHERE project_id=? AND status='published'`).get(project.id).n : 0;
  const title = res.locals.loc(l, 'title');
  res.render('listing', {
    title: l.meta_title || `${title} — ${l.ref}`,
    metaDescription: l.meta_description || (res.locals.loc(l, 'description') || '').slice(0, 160),
    ogImage: photos[0] ? res.locals.img(photos[0].file, 'lg') : null,
    l, photos, agent, project, similar, projectUnits, amenities: json(l.amenities),
  });
});

// ---------- Projects ----------
router.get('/projects', (req, res) => {
  const stage = req.query.stage;
  const projects = db.prepare(`SELECT p.*, a.name_en AS area_name_en, a.name_ru AS area_name_ru,
      (SELECT COUNT(*) FROM listings l WHERE l.project_id=p.id AND l.status='published') AS n,
      (SELECT MIN(price_sale) FROM listings l WHERE l.project_id=p.id AND l.status='published') AS min_price
      FROM projects p LEFT JOIN areas a ON a.id=p.area_id ${stage ? 'WHERE p.stage=@stage' : ''} ORDER BY p.featured DESC, p.name`).all(stage ? { stage } : {});
  res.render('projects', { title: res.locals.t.projects, projects, stage });
});
router.get('/projects/:slug', (req, res, next) => {
  const p = db.prepare(`SELECT p.*, a.name_en AS area_name_en, a.name_ru AS area_name_ru, a.slug AS area_slug FROM projects p LEFT JOIN areas a ON a.id=p.area_id WHERE p.slug=?`).get(req.params.slug);
  if (!p) return next();
  const units = search({ project: p.slug, per: 60, sort: 'price_asc' });
  res.render('project', { title: p.name, p, units: units.rows, facilities: json(p.facilities), metaDescription: (res.locals.loc(p, 'description') || '').slice(0, 160), ogImage: p.cover ? res.locals.img(p.cover, 'lg') : null });
});

// ---------- Static-ish pages ----------
router.get('/favorites', (req, res) => res.render('collection-client', { title: res.locals.t.favorites, mode: 'favorites' }));
router.get('/compare', (req, res) => res.render('collection-client', { title: res.locals.t.compare, mode: 'compare' }));
router.get('/list-your-property', (req, res) => res.render('list-property', { title: res.locals.t.list_property, areas: areasList() }));
router.get('/contact', (req, res) => {
  const team = db.prepare(`SELECT id,name,phone,whatsapp,line_id,languages,photo FROM users WHERE active=1 ORDER BY id`).all();
  res.render('contact', { title: res.locals.t.contact, team });
});
const PAGES = require('../content/pages');
function teamList() { return db.prepare(`SELECT id,name,phone,whatsapp,line_id,languages,photo FROM users WHERE active=1 AND role='agent' ORDER BY id`).all(); }
router.get('/about', (req, res) => {
  const c = PAGES.about[res.locals.lang] || PAGES.about.en;
  const total = db.prepare(`SELECT COUNT(*) n FROM listings WHERE status IN ('published','reserved')`).get().n;
  res.render('about', { title: c.title, metaDescription: c.meta, c, team: teamList(), total });
});
router.get('/guide', (req, res) => {
  const c = PAGES.guide[res.locals.lang] || PAGES.guide.en;
  res.render('guide', { title: c.title, metaDescription: c.meta, c });
});
router.get('/privacy', (req, res) => res.render('privacy', { title: res.locals.t.privacy }));

module.exports = router;
