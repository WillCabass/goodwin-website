// Upload processing: every photo is stored as WebP in two sizes (lg 1600px, sm 640px).
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sharp = require('sharp');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

async function processImage(buffer, prefix = 'img') {
  const id = `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const img = sharp(buffer, { failOn: 'none' }).rotate();
  await img.clone().resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toFile(path.join(UPLOAD_DIR, id + '-lg.webp'));
  await img.clone().resize({ width: 640, height: 480, fit: 'cover' }).webp({ quality: 72 }).toFile(path.join(UPLOAD_DIR, id + '-sm.webp'));
  return id;
}

function removeImage(id) {
  if (!id || id.startsWith('demo-')) return; // shared demo images
  for (const s of ['lg', 'sm']) {
    const f = path.join(UPLOAD_DIR, `${id}-${s}.webp`);
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}

// /uploads/<id>-sm.webp ; ids starting with "/" or "http" are used as-is.
function src(id, size = 'sm') {
  if (!id) return '/img/placeholder.svg';
  if (id.startsWith('/') || id.startsWith('http')) return id;
  return `/uploads/${id}-${size}.webp`;
}

module.exports = { processImage, removeImage, src, UPLOAD_DIR };
