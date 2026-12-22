// Public feeds for ads / portals and JPEG media used by feeds, posts and share previews. Admin → Marketing.
const express = require('express');
const { getSettings } = require('../db');
const feeds = require('../lib/feeds');
const media = require('../lib/media');
const router = express.Router();

// ---------- media (JPEG copies + branded share previews) ----------
const sendJpg = (res, f) => (f ? res.set('Cache-Control', 'public, max-age=86400').type('jpg').sendFile(f) : res.status(404).end());
router.get('/media/photo/:file', async (req, res, next) => {
  const m = /^(\d+)(?:-(ig|thumb))?\.jpg$/.exec(req.params.file);
  if (!m) return next();
  try { sendJpg(res, await media.photoJpeg(+m[1], m[2] || '')); } catch (e) { console.error('media:', e.message); res.status(502).end(); }
});
router.get('/media/og/:kind/:file', async (req, res, next) => {
  const m = /^(\d+)(?:-(ru))?\.jpg$/.exec(req.params.file);
  if (!m || !['listing', 'project'].includes(req.params.kind)) return next();
  try { sendJpg(res, await (req.params.kind === 'listing' ? media.ogListing : media.ogProject)(+m[1], m[2] || 'en')); }
  catch (e) { console.error('og:', e.message); res.redirect(302, '/img/og-default.jpg'); }
});

// ---------- feeds: /feeds/<key>/... ----------
router.use('/feeds/:key', (req, res, next) => {
  const key = getSettings().feeds_key;
  if (!key || req.params.key !== key) return res.status(404).type('text/plain').send('Feed not found. Copy the current link from Admin → Auto posting → Ad feeds.');
  res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'public, max-age=900' });
  next();
});
const lang = req => (req.query.lang === 'ru' ? 'ru' : 'en');
router.get('/feeds/:key/meta-home-listings.xml', (req, res) => res.type('application/xml').send(feeds.metaHomeListings(req, { lang: lang(req), deal: req.query.deal })));
router.get('/feeds/:key/catalog.xml', (req, res) => res.type('application/xml').send(feeds.productCatalog(req, { lang: lang(req) })));
router.get('/feeds/:key/google-real-estate.csv', (req, res) => res.type('text/csv; charset=utf-8').send(feeds.googleRealEstate(req, { lang: lang(req) })));
router.get('/feeds/:key/portal/:name.xml', (req, res, next) => {
  const M = require('../lib/marketing');
  const p = M.config().portals[req.params.name];
  if (!p) return next();
  if (!p.on) return res.status(404).type('text/plain').send('This portal feed is switched off in Admin → Auto posting → Portals.');
  res.type('application/xml').send(feeds.portalXml(req, req.params.name));
});

module.exports = router;
