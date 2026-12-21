// JPEG versions of photos and branded share images (Open Graph previews), made on demand and cached on disk.
//   /media/photo/<photoId>.jpg        — photo as JPEG (feeds, LINE, Facebook)
//   /media/photo/<photoId>-ig.jpg     — cropped into Instagram's allowed aspect ratio (4:5 … 1.91:1)
//   /media/photo/<photoId>-thumb.jpg  — small preview (LINE needs < 1 MB)
//   /media/og/listing/<id>[-ru].jpg   — 1200×630 preview with photo, title, price and logo
//   /media/og/project/<id>[-ru].jpg
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sharp = require('sharp');
const { db, getSettings } = require('../db');
const { UPLOAD_DIR } = require('./images');
const M = require('./marketing');
const { money } = require('./util');

const CACHE = path.join(UPLOAD_DIR, 'cache');
fs.mkdirSync(CACHE, { recursive: true });
const PUBLIC = path.join(__dirname, '..', '..', 'public');
const LOGO = path.join(PUBLIC, 'img', 'logo-white.png');
const FALLBACK = path.join(PUBLIC, 'img', 'og-default.jpg');

// Original image bytes for a stored photo id / path / URL
async function sourceBuffer(file) {
  if (!file) return fs.promises.readFile(FALLBACK);
  if (/^https?:\/\//.test(file)) {
    const r = await fetch(file, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('photo download failed: ' + r.status);
    return Buffer.from(await r.arrayBuffer());
  }
  if (file.startsWith('/')) {
    const p = file.startsWith('/uploads/') ? path.join(UPLOAD_DIR, file.slice(9)) : path.join(PUBLIC, file);
    return fs.promises.readFile(p);
  }
  for (const s of ['lg', 'sm']) {
    const p = path.join(UPLOAD_DIR, `${file}-${s}.webp`);
    if (fs.existsSync(p)) return fs.promises.readFile(p);
  }
  return fs.promises.readFile(FALLBACK);
}

async function cached(key, make) {
  const f = path.join(CACHE, crypto.createHash('sha1').update(key).digest('hex').slice(0, 20) + '.jpg');
  if (fs.existsSync(f)) return f;
  const buf = await make();
  const tmp = f + '.' + process.pid + '.tmp';
  await fs.promises.writeFile(tmp, buf);
  await fs.promises.rename(tmp, f);
  return f;
}

async function photoJpeg(photoId, variant = '') {
  const p = db.prepare('SELECT file FROM listing_photos WHERE id=?').get(photoId);
  if (!p) return null;
  return cached(`photo:${p.file}:${variant}:v1`, async () => {
    const img = sharp(await sourceBuffer(p.file), { failOn: 'none' }).rotate();
    if (variant === 'thumb') return img.resize({ width: 640, height: 640, fit: 'inside' }).jpeg({ quality: 72 }).toBuffer();
    if (variant === 'ig') {
      const { width = 1080, height = 1080 } = await img.metadata();
      const r = width / height;
      const target = r < 0.8 ? [1080, 1350] : r > 1.91 ? [1080, 566] : [1080, Math.round(1080 / r)];
      return img.resize({ width: target[0], height: target[1], fit: 'cover' }).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
    }
    return img.resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  });
}

// ---------- branded 1200×630 preview ----------
const W = 1200, H = 630;
const x = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
function wrap(text, max, lines) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
  const out = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max) { if (cur) out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
    if (out.length === lines) break;
  }
  if (out.length < lines && cur) out.push(cur);
  if (out.length === lines && words.join(' ').length > out.join(' ').length) out[lines - 1] = out[lines - 1].replace(/[\s,.;:–-]*\S{0,3}$/, '') + '…';
  return out.slice(0, lines);
}
const FONT = `'DejaVu Sans', 'Open Sans', 'Noto Sans', Arial, sans-serif`;

function overlaySvg({ title, facts, price, badge, kicker }) {
  const lines = wrap(title, 34, 2);
  const titleY = H - 150 - (lines.length - 1) * 50;
  const priceW = Math.min(560, 40 + String(price || '').length * 21);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0.30" stop-color="#0B0908" stop-opacity="0"/><stop offset="1" stop-color="#0B0908" stop-opacity="0.92"/></linearGradient>
    <linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B0908" stop-opacity="0.55"/><stop offset="1" stop-color="#0B0908" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#b)"/>
  <rect width="${W}" height="140" fill="url(#t)"/>
  ${badge ? `<rect x="${W - 60 - badge.length * 15 - 40}" y="40" rx="22" width="${badge.length * 15 + 40}" height="44" fill="#E0533D"/><text x="${W - 60 - (badge.length * 15 + 40) / 2}" y="70" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="700" fill="#fff">${x(badge)}</text>` : ''}
  ${kicker ? `<text x="60" y="${titleY - 52}" font-family="${FONT}" font-size="22" font-weight="700" fill="#7FE3DA" letter-spacing="2">${x(kicker.toUpperCase())}</text>` : ''}
  ${lines.map((l, i) => `<text x="60" y="${titleY + i * 50}" font-family="${FONT}" font-size="42" font-weight="700" fill="#fff">${x(l)}</text>`).join('')}
  <text x="60" y="${H - 96}" font-family="${FONT}" font-size="26" fill="#DCE8E6">${x(facts)}</text>
  ${price ? `<rect x="60" y="${H - 76}" rx="12" width="${priceW}" height="52" fill="#00A89E"/><text x="${60 + priceW / 2}" y="${H - 40}" text-anchor="middle" font-family="${FONT}" font-size="30" font-weight="700" fill="#fff">${x(price)}</text>` : ''}
</svg>`);
}

async function compose(photoFile, overlay) {
  const bg = await sharp(await sourceBuffer(photoFile), { failOn: 'none' }).rotate().resize(W, H, { fit: 'cover' }).toBuffer();
  const layers = [{ input: overlay, top: 0, left: 0 }];
  // Settings → Brand: an uploaded site logo replaces the built-in one
  const bl = String(require('../db').getSettings().brand_logo || '');
  const logo = bl.startsWith('/uploads/') ? path.join(UPLOAD_DIR, bl.slice('/uploads/'.length)) : LOGO;
  if (fs.existsSync(logo) && !logo.endsWith('.svg')) layers.push({ input: await sharp(logo).resize({ height: 46 }).toBuffer(), top: 38, left: 60 });
  return sharp(bg).composite(layers).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
}

async function ogListing(id, lang = 'en') {
  const l = M.getListing(id);
  if (!l) return null;
  const S = getSettings();
  const photo = M.photosOf(l.id, 1)[0];
  const R = lang === 'ru';
  const drop = l.price_old && l.price_sale && l.price_old > l.price_sale;
  const status = { sold: R ? 'ПРОДАНО' : 'SOLD', rented: R ? 'СДАНО' : 'RENTED', reserved: R ? 'БРОНЬ' : 'RESERVED' }[l.status];
  const data = {
    title: M.titleOf(l, lang), facts: M.factsLine(l, lang), price: M.priceLabel(l, lang, S),
    badge: status || (drop ? (R ? 'Цена снижена' : 'Price reduced') : l.exclusive ? (R ? 'Эксклюзив' : 'Exclusive') : ''),
    kicker: `${M.typeName(l.type, lang)} · ${M.isRent(l) ? (R ? 'аренда' : 'for rent') : (R ? 'продажа' : 'for sale')}`,
  };
  return cached(`og:l:${JSON.stringify(data)}:${photo?.file}:v2`, () => compose(photo?.file, overlaySvg(data)));
}
async function ogProject(id, lang = 'en') {
  const p = db.prepare('SELECT p.*, a.name_en, a.name_ru FROM projects p LEFT JOIN areas a ON a.id=p.area_id WHERE p.id=?').get(id);
  if (!p) return null;
  const R = lang === 'ru';
  const n = db.prepare(`SELECT COUNT(*) n, MIN(price_sale) min FROM listings WHERE project_id=? AND status='published'`).get(p.id);
  const from = p.price_from || n.min;
  const stage = { ready: R ? 'Готов' : 'Ready', under_construction: R ? 'Строится' : 'Under construction', off_plan: R ? 'Off-plan' : 'Off-plan' }[p.stage] || '';
  const data = {
    title: p.name, kicker: R ? 'Новостройка · Паттайя' : 'Development · Pattaya',
    facts: [(R ? p.name_ru || p.name_en : p.name_en) || 'Pattaya', stage, p.completion_year, n.n ? `${n.n} ${R ? 'в продаже' : n.n === 1 ? 'unit listed' : 'units listed'}` : ''].filter(Boolean).join(' · '),
    price: from ? (R ? 'от ' : 'from ') + money(from, 'THB', getSettings()) : '', badge: '',
  };
  return cached(`og:p:${JSON.stringify(data)}:${p.cover}:v2`, () => compose(p.cover, overlaySvg(data)));
}

module.exports = { photoJpeg, ogListing, ogProject, sourceBuffer };
