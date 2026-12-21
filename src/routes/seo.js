// sitemap.xml and robots.txt — both controlled from Admin → SEO → Settings
const express = require('express');
const { db, getSettings } = require('../db');
const { DICT, siteLangs } = require('../i18n');
const { src: img } = require('../lib/images');
const { normPath } = require('../lib/seo');
const router = express.Router();
const NOINDEX_ENV = () => /^(1|true|yes)$/i.test(process.env.NOINDEX || '');

function defaultRobots(base) {
  return `User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /cal/\nDisallow: /owner/\nDisallow: /ru/owner/\nDisallow: /feeds/leads.csv\nDisallow: /favorites\nDisallow: /compare\nDisallow: /ru/favorites\nDisallow: /ru/compare\nDisallow: /*?*sort=\n\nSitemap: ${base}/sitemap.xml\n`;
}

// IndexNow key file (Admin → SEO → Bing & IndexNow)
router.get(/^\/([a-f0-9]{32})\.txt$/, (req, res, next) => {
  const k = getSettings().indexnow_key;
  if (!k || req.params[0] !== k) return next();
  res.type('text/plain').send(k);
});
router.get('/robots.txt', (req, res) => {
  if (NOINDEX_ENV()) return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  const custom = (getSettings().robots_txt || '').trim();
  res.type('text/plain').send(custom ? custom.replace(/\{base\}/g, res.locals.baseUrl) + '\n' : defaultRobots(res.locals.baseUrl));
});

const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const langPath = (l, p) => (l === 'en' ? p : '/' + l + (p === '/' ? '' : p));

// All public URLs the sitemap knows about (path without language prefix)
function sitemapEntries(settings = getSettings()) {
  const on = k => settings[k] !== '0';
  const out = []; // { path, lastmod, images, priority, changefreq }
  const add = (path, extra = {}) => out.push({ path, ...extra });
  ['/', '/buy', '/rent', '/projects', '/areas', '/about', '/guide', '/list-your-property', '/contact', '/agents', '/sold'].forEach(p => add(p, { priority: p === '/' ? 1 : 0.8, changefreq: 'daily' }));
  for (const c of require('../lib/search').liveCollections()) add('/collections/' + c, { changefreq: 'daily' }); // only non-empty

  if (on('seo_sitemap_landings')) {
    // only combinations that actually have listings — no thin/empty pages
    const live = `status IN ('published','reserved')`;
    const combos = db.prepare(`SELECT l.deal, l.type, a.slug AS area FROM listings l LEFT JOIN areas a ON a.id=l.area_id WHERE ${live} GROUP BY 1,2,3`).all();
    const seen = new Set();
    for (const r of combos) {
      for (const deal of r.deal === 'both' ? ['sale', 'rent'] : [r.deal]) {
        const seg = deal === 'rent' ? '/rent' : '/buy';
        for (const p of [seg + '/' + r.type, r.area && seg + '/' + r.area, r.area && seg + '/' + r.type + '/' + r.area]) {
          if (p && !seen.has(p)) { seen.add(p); add(p, { changefreq: 'daily', priority: 0.7 }); }
        }
      }
    }
  }
  for (const p of db.prepare('SELECT slug, updated_at, cover FROM projects WHERE COALESCE(noindex,0)=0').all()) {
    add('/projects/' + p.slug, { lastmod: p.updated_at, images: p.cover ? [p.cover] : [], priority: 0.6 });
  }
  if (on('seo_sitemap_listings')) {
    const statuses = settings.seo_sitemap_sold === '1' ? `'published','reserved','sold','rented'` : `'published','reserved'`;
    const photos = db.prepare('SELECT file FROM listing_photos WHERE listing_id=? ORDER BY sort, id LIMIT 5');
    for (const l of db.prepare(`SELECT id, slug, updated_at FROM listings WHERE status IN (${statuses}) AND COALESCE(noindex,0)=0 AND (canonical IS NULL OR canonical='')`).all()) {
      add('/property/' + l.slug, { lastmod: l.updated_at, images: settings.seo_sitemap_images !== '0' ? photos.all(l.id).map(p => p.file) : [], priority: 0.6 });
    }
  }
  return out;
}

router.get('/sitemap.xml', (req, res) => {
  const base = res.locals.baseUrl;
  const settings = getSettings();
  const entries = sitemapEntries(settings);
  const known = new Set(entries.map(e => e.path));
  // per-URL settings from Admin → SEO → Pages
  const ov = {};
  for (const o of db.prepare('SELECT * FROM seo_pages').all()) (ov[o.path] ||= {})[o.lang] = o;
  for (const path of Object.keys(ov)) if (!known.has(path) && Object.values(ov[path]).some(o => o.in_sitemap)) entries.push({ path, priority: 0.5 });

  const urls = [];
  for (const e of entries) {
    const langs = siteLangs(getSettings()).filter(l => {
      const o = ov[e.path]?.[l];
      return !(o && (o.in_sitemap === 0 || /noindex/.test(o.robots || '') || (o.canonical && normPath(o.canonical) !== normPath(langPath(l, e.path)))));
    });
    if (!langs.length) continue;
    const alts = langs.map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${xml(base + encodeURI(langPath(l, e.path)))}"/>`).join('')
      + `<xhtml:link rel="alternate" hreflang="x-default" href="${xml(base + encodeURI(e.path))}"/>`;
    for (const l of langs) {
      const o = ov[e.path]?.[l] || {};
      const pr = o.priority ?? e.priority, cf = o.changefreq || e.changefreq;
      const imgs = (e.images || []).map(f => `<image:image><image:loc>${xml(/^https?:/.test(img(f, 'lg')) ? img(f, 'lg') : base + img(f, 'lg'))}</image:loc></image:image>`).join('');
      urls.push(`<url><loc>${xml(base + encodeURI(langPath(l, e.path)))}</loc>${e.lastmod ? `<lastmod>${String(e.lastmod).slice(0, 10)}</lastmod>` : ''}${cf ? `<changefreq>${cf}</changefreq>` : ''}${pr != null ? `<priority>${Number(pr).toFixed(1)}</priority>` : ''}${alts}${imgs}</url>`);
    }
  }
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>`);
});

module.exports = router;
module.exports.sitemapEntries = sitemapEntries;
module.exports.defaultRobots = defaultRobots;
