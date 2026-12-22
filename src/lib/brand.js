// White-label: everything that makes the site and the CMS look like one agency (Settings → Brand).
// Logos, icon, colours and names live in settings, so the same code can be sold to another agency:
// they upload their logo, pick colours and type their name, nothing in the templates mentions Goodwin.
// The small "Powered by Netrunners" line (views/partials/nrf.ejs) can be switched off there too.
const fs = require('fs');
const path = require('path');
const { db, getSettings, setSetting } = require('../db');
const { UPLOAD_DIR } = require('./images');

const DEF = {
  brand_logo: '/img/logo-white.webp',      // site header and footer (on dark)
  brand_logo_dark: '/img/logo.webp',       // CMS, login, emails (on white)
  brand_icon: '/img/icon-512.png',         // CMS sidebar, app icon
  brand_favicon: '/img/favicon-32.png',
  brand_color: '#E2643F',                  // buttons and accents
  brand_color2: '#00A89E',                 // links, badges, map
  brand_ink: '#0F1D24',                    // dark backgrounds and text
  brand_short: 'Goodwin',                  // menu label "About <short>"
  cms_name: 'Goodwin CMS',
  brand_nrf: '1',                          // "Powered by Netrunners" in the footers: 1 = show, 0 = hide
};
for (const k of ['about_lead_en', 'about_lead_ru', 'about_body_en', 'about_body_ru', 'privacy_body_en', 'privacy_body_ru', 'privacy_body_th']) db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '')").run(k);
for (const [k, v] of Object.entries(DEF)) db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);

const hex = v => (/^#[0-9a-f]{6}$/i.test(String(v || '').trim()) ? String(v).trim() : null);
function shade(h, f) { // f < 0 darker, > 0 lighter
  const n = parseInt(h.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(x => Math.round(f < 0 ? x * (1 + f) : x + (255 - x) * f));
  return '#' + c.map(x => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('');
}

// the same hue, darkened until white text on it has a contrast of 4.5:1
function readable(h) {
  const lum = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  let x = h;
  for (let i = 0; i < 30 && 1.05 / (lum(x) + 0.05) < 4.5; i++) x = shade(x, -0.06);
  return x;
}

function get(s = getSettings()) {
  const v = k => (s[k] && String(s[k]).trim()) || DEF[k];
  return {
    logo: v('brand_logo'), logoDark: v('brand_logo_dark'), icon: v('brand_icon'), favicon: v('brand_favicon'),
    color: hex(s.brand_color) || DEF.brand_color, color2: hex(s.brand_color2) || DEF.brand_color2, ink: hex(s.brand_ink) || DEF.brand_ink,
    name: s.company_name || 'Goodwin Properties', short: v('brand_short'), cms: v('cms_name'),
  };
}
// CSS variables that override the defaults in tokens.css, the same for the site, the CMS and the CRM; empty when nothing was changed
function css(s = getSettings()) {
  const b = get(s);
  const out = [];
  const same = k => (b[k] || '').toLowerCase() === DEF[{ color: 'brand_color', color2: 'brand_color2', ink: 'brand_ink' }[k]].toLowerCase();
  // tokens.css derives everything else (--acc, --acc-b…) from these; -t shades are readable as text and under white text
  if (!same('color')) out.push(`--coral:${b.color};--coral-d:${shade(b.color, -0.15)};--coral-t:${readable(b.color)};--coral-td:${shade(readable(b.color), -0.15)}`);
  if (!same('color2')) out.push(`--teal:${b.color2};--teal-l:${shade(b.color2, 0.12)};--teal-t:${readable(b.color2)}`);
  if (!same('ink')) out.push(`--ink:${b.ink};--ink-2:${shade(b.ink, -0.3)};--sea:${shade(b.ink, 0.12)};--side:${b.ink};--side2:${shade(b.ink, 0.12)}`);
  return out.length ? `<style>:root{${out.join(';')}}</style>` : '';
}

// Save an uploaded logo / icon (multer memory file) under /uploads/brand/
const KINDS = { brand_logo: 'logo', brand_logo_dark: 'logo-dark', brand_icon: 'icon', brand_favicon: 'favicon' };
async function saveUpload(key, file) {
  if (!KINDS[key] || !file || !file.buffer || !file.size) return null;
  const ext = (/\.(png|webp|svg|jpe?g)$/i.exec(file.originalname || '') || [])[1];
  const okType = /^image\/(png|webp|svg\+xml|jpe?g)$/.test(file.mimetype || '');
  if (!ext || !okType) throw new Error('Use PNG, WebP, SVG or JPG');
  if (ext.toLowerCase() === 'svg' && /<script|on\w+\s*=|javascript:/i.test(file.buffer.toString('utf8'))) throw new Error('This SVG contains scripts');
  const dir = path.join(UPLOAD_DIR, 'brand');
  fs.mkdirSync(dir, { recursive: true });
  let buf = file.buffer, out = ext.toLowerCase().replace('jpeg', 'jpg');
  if (out !== 'svg') {
    const sharp = require('sharp');
    const size = key === 'brand_favicon' ? [64, 64] : key === 'brand_icon' ? [512, 512] : [800, 240];
    buf = await sharp(buf).resize({ width: size[0], height: size[1], fit: key.includes('logo') ? 'inside' : 'cover', withoutEnlargement: key.includes('logo') }).png().toBuffer();
    out = 'png';
  }
  const name = `${KINDS[key]}-${Date.now().toString(36)}.${out}`;
  fs.writeFileSync(path.join(dir, name), buf);
  const url = '/uploads/brand/' + name;
  setSetting(key, url);
  return url;
}
function reset(key) { if (DEF[key] !== undefined) setSetting(key, DEF[key]); }

module.exports = { DEF, get, css, saveUpload, reset, KINDS };
