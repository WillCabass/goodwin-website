// Watermark on listing photos.
//
// clean()  takes the old site's watermark off a photo from the Nestopa CDN. That mark is always the same picture
//          (our logo on a white rectangle, 44% of the photo width, a little off the centre) laid over the photo at 20%:
//              shown = photo × 0.8 + mark × 0.2
//          so the original pixels can be calculated back, nothing is painted over. src/assets/nestopa-mark.png holds
//          how much the logo darkens each point of the rectangle (× 4), measured on 170 photos of the largest size.
//          A photo without the mark is returned as it is.
// stamp()  puts our own small mark in the bottom right corner: the site logo, no background, 30% visible.
//          Settings → Brand: wm_on, wm_opacity, wm_size; the logo is the header logo of the site.
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { db, getSettings } = require('../db');

for (const [k, v] of Object.entries({ wm_on: '1', wm_opacity: '30', wm_size: '16' }))
  db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);

const MARK = path.join(__dirname, '..', 'assets', 'nestopa-mark.png');
const KEEP = 0.8;      // share of the photo left under the mark
const WHITE = 49.4;    // what the white rectangle adds
const isNestopa = url => /^https:\/\/sites-img\.nestopa\.com\//.test(String(url || ''));

// How well the contrasts of the photo repeat those of the logo.
// score: about 1 = the mark is there, about 0 = it is not; cost: contrast left after removal, lowest when aligned
function match(px, W, [x, y, w, h], mk) {
  let num = 0, den = 0, cost = 0, n = 0;
  const row = W * 3, mrow = w * 3;
  for (let r = 1; r < h - 2; r++) for (let c = 1; c < w - 2; c++) {
    const k = (r * w + c) * 3 + 1, i = ((y + r) * W + x + c) * 3 + 1;
    for (const [dk, di] of [[3, 3], [mrow, row]]) {
      const g = (mk[k] - mk[k + dk]) / 4;
      if (g > -6 && g < 6) continue;
      const q = px[i + di] - px[i], e = (q - g) * (q - g);
      cost += e > 400 ? 400 : e; n++;
      if (q > 90 || q < -90) continue; // a hard edge of the interior says nothing about the logo
      num += g * q; den += g * g;
    }
  }
  return { score: den ? num / den : 0, cost: n ? cost / n : Infinity };
}

// → { data, info, found, score }: raw RGB pixels, ready for sharp(data, { raw: info })
async function clean(buffer) {
  const { data: px, info } = await sharp(buffer, { failOn: 'none' }).rotate().flatten({ background: '#fff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const raw = { width: W, height: H, channels: 3 };
  let w = Math.floor(W * 0.44 + 1e-6), h = Math.floor(w * 0.3307);
  let x = Math.ceil((W - w) / 2) + 10, y = Math.ceil((H - h) / 2) + 10;
  if (info.channels !== 3 || W < 200 || x < 4 || y < 4 || x + w > W - 4 || y + h > H - 4) return { data: px, info: raw, found: false, score: 0 };
  // the place is calculated; rounding can be a pixel off on some sizes, so the neighbours are tried too
  const seen = new Map();
  const tryBox = async b => {
    const key = b.join();
    if (!seen.has(key)) {
      const mk = await sharp(MARK).resize(b[2], b[3], { fit: 'fill' }).removeAlpha().raw().toBuffer();
      seen.set(key, { b, mk, ...match(px, W, b, mk) });
    }
    return seen.get(key);
  };
  let best = await tryBox([x, y, w, h]);
  for (let step = 0, moved = true; moved && step < 3; step++) {
    moved = false;
    for (const d of [[1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1]]) {
      const t = await tryBox(best.b.map((v, i) => v + d[i]));
      if (t.cost < best.cost * 0.97) { best = t; moved = true; }
    }
  }
  const { score, mk } = best;
  if (score < 0.3) return { data: px, info: raw, found: false, score };
  [x, y, w, h] = best.b;

  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const k = (r * w + c) * 3, i = ((y + r) * W + x + c) * 3;
    for (let ch = 0; ch < 3; ch++) {
      const v = (px[i + ch] - WHITE + mk[k + ch] / 4) / KEEP;
      px[i + ch] = v < 0 ? 0 : v > 255 ? 255 : v + 0.5;
    }
  }
  // photo compression smears the border of the rectangle by a pixel: bridge those two pixels from their neighbours
  const bridge = (i, step) => { for (let ch = 0; ch < 3; ch++) { const a = px[i - 2 * step + ch], b = px[i + step + ch]; px[i - step + ch] = (2 * a + b) / 3; px[i + ch] = (a + 2 * b) / 3; } };
  for (let r = 0; r < h; r++) { bridge(((y + r) * W + x) * 3, 3); bridge(((y + r) * W + x + w) * 3, 3); }
  for (let c = 0; c < w; c++) { bridge((y * W + x + c) * 3, W * 3); bridge(((y + h) * W + x + c) * 3, W * 3); }
  return { data: px, info: raw, found: true, score, box: best.b };
}

// ---------- our own mark ----------
let logoCache = { key: '', make: null };
function logoFile(S) {
  const { UPLOAD_DIR } = require('./images');
  const v = String(S.brand_logo || '');
  const own = v.startsWith('/uploads/') ? path.join(UPLOAD_DIR, v.slice('/uploads/'.length)) : null;
  return own && fs.existsSync(own) ? own : path.join(__dirname, '..', '..', 'public', 'img', 'logo-white.png');
}
async function markFor(width, S) {
  const pct = Math.min(35, Math.max(8, Number(S.wm_size) || 16)), op = Math.min(100, Math.max(5, Number(S.wm_opacity) || 30)) / 100;
  const w = Math.max(72, Math.round(width * pct / 100)), file = logoFile(S);
  const key = [w, op, file].join('|');
  if (logoCache.key !== key) {
    const logo = await sharp(file).resize({ width: w, height: Math.round(w * 0.6), fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 3; i < logo.data.length; i += 4) logo.data[i] = Math.round(logo.data[i] * op);
    // a soft dark halo of the same shape keeps a white logo readable on a white wall
    const halo = Buffer.alloc(logo.data.length);
    for (let i = 3; i < logo.data.length; i += 4) halo[i] = logo.data[i];
    const under = await sharp(halo, { raw: logo.info }).blur(Math.max(0.8, w / 110)).png().toBuffer();
    const top = await sharp(logo.data, { raw: logo.info }).png().toBuffer();
    logoCache = { key, make: { data: await sharp(under).composite([{ input: under }, { input: top }]).png().toBuffer(), w: logo.info.width, h: logo.info.height } };
  }
  return logoCache.make;
}
// image: sharp instance already resized; returns a sharp instance with the mark on it
async function stamp(image, S = getSettings()) {
  if (S.wm_on === '0') return image;
  const { data, info } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  if (info.width < 160 || info.height < 120) return out;
  const k = await markFor(info.width, S), gap = Math.round(info.width * 0.025);
  if (k.h + gap * 2 > info.height) return out;
  return out.composite([{ input: k.data, left: info.width - k.w - gap, top: info.height - k.h - gap }]);
}

module.exports = { clean, stamp, isNestopa };
