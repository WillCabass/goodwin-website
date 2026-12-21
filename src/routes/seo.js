// sitemap.xml and robots.txt
const express = require('express');
const { db } = require('../db');
const { DICT, LANGS } = require('../i18n');
const router = express.Router();

router.get('/robots.txt', (req, res) => {
  if (/^(1|true|yes)$/i.test(process.env.NOINDEX || '')) return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /api\nDisallow: /*?*sort=\nSitemap: ${res.locals.baseUrl}/sitemap.xml\n`);
});

router.get('/sitemap.xml', (req, res) => {
  const base = res.locals.baseUrl;
  const paths = ['/', '/buy', '/rent', '/projects', '/areas', '/about', '/guide', '/list-your-property', '/contact'];
  const areas = db.prepare('SELECT slug FROM areas').all();
  for (const t of Object.keys(DICT.type)) paths.push('/buy/' + t, '/rent/' + t);
  for (const a of areas) paths.push('/buy/' + a.slug, '/rent/' + a.slug);
  for (const c of Object.keys(DICT.collections)) paths.push('/collections/' + c);
  for (const p of db.prepare('SELECT slug FROM projects').all()) paths.push('/projects/' + p.slug);
  const listings = db.prepare(`SELECT slug, updated_at FROM listings WHERE status IN ('published','reserved')`).all();
  const urls = [];
  const add = (p, lastmod) => {
    const alts = LANGS.map(l => `<xhtml:link rel="alternate" hreflang="${l}" href="${base}${l === 'en' ? '' : '/' + l}${p === '/' ? '' : p}"/>`).join('');
    for (const l of LANGS) urls.push(`<url><loc>${base}${l === 'en' ? '' : '/' + l}${p === '/' && l !== 'en' ? '' : p}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ''}${alts}</url>`);
  };
  paths.forEach(p => add(p));
  listings.forEach(l => add('/property/' + l.slug, l.updated_at));
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`);
});

module.exports = router;
