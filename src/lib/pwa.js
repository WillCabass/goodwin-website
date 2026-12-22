// "Add to Home Screen" for the admin and the CRM: web app manifest + square icons made from the brand icon.
//   /app.webmanifest?for=admin|crm   name and icon come from Settings → Brand (white-label)
//   /app-icon-180.png | -192 | -512  brand icon on a white background (iPhone paints transparent icons black)
const path = require('path');
const fs = require('fs');
const express = require('express');
const { getSettings } = require('../db');
const { UPLOAD_DIR } = require('./images');
const brand = require('./brand');

const router = express.Router();
router.get('/app.webmanifest', (req, res) => {
  const b = brand.get(getSettings()), crm = req.query.for === 'crm', start = crm ? '/crm' : '/admin';
  const v = encodeURIComponent(path.basename(b.icon));
  res.set('Cache-Control', 'public, max-age=3600').type('application/manifest+json').send(JSON.stringify({
    id: start, start_url: start, scope: '/', display: 'standalone', name: crm ? `${b.short} CRM` : b.cms, short_name: crm ? 'CRM' : b.short,
    background_color: '#ffffff', theme_color: b.ink,
    icons: [192, 512].map(n => ({ src: `/app-icon-${n}.png?v=${v}`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' })),
  }));
});

const cache = new Map(); // "<icon url>:<size>" → png
router.get('/app-icon-:size.png', async (req, res, next) => {
  const n = Number(req.params.size);
  if (![180, 192, 512].includes(n)) return next();
  try {
    const url = brand.get(getSettings()).icon, key = `${url}:${n}`;
    if (!cache.has(key)) {
      const own = url.startsWith('/uploads/') && path.join(UPLOAD_DIR, 'brand', path.basename(url));
      const file = own && fs.existsSync(own) ? own : path.join(__dirname, '..', '..', 'public', 'img', url.startsWith('/img/') ? path.basename(url) : 'icon-512.png');
      const pad = Math.round(n * 0.08);
      const png = await require('sharp')(file).resize(n - pad * 2, n - pad * 2, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' })
        .extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#ffffff' }).png().toBuffer();
      if (cache.size > 12) cache.clear();
      cache.set(key, png);
    }
    res.set('Cache-Control', 'public, max-age=86400').type('png').send(cache.get(key));
  } catch (e) { next(e); }
});
module.exports = router;
