// Upload processing: every photo is stored as WebP in two sizes (lg 1600px, sm 640px).
// opts.mark: put our small watermark in the corner (listing photos); opts.source: URL the photo came from —
// photos of the old site first lose its big watermark (src/lib/watermark.js).
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sharp = require('sharp');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

async function processImage(buffer, prefix = 'img', opts = {}) {
  const id = `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const WM = require('./watermark');
  let img = sharp(buffer, { failOn: 'none' }).rotate();
  if (WM.isNestopa(opts.source)) {
    const c = await WM.clean(buffer);
    if (c.found) img = sharp(c.data, { raw: c.info });
  }
  const finish = async im => (opts.mark ? WM.stamp(im) : im);
  await (await finish(img.clone().resize({ width: 1600, height: 1200, fit: 'inside', withoutEnlargement: true }))).webp({ quality: 80 }).toFile(path.join(UPLOAD_DIR, id + '-lg.webp'));
  await (await finish(img.clone().resize({ width: 640, height: 480, fit: 'cover' }))).webp({ quality: 72 }).toFile(path.join(UPLOAD_DIR, id + '-sm.webp'));
  return id;
}

// People: the small size is a square cut around the most prominent part, usually the face (cards, lists), the large one keeps the whole photo.
async function processAvatar(buffer) {
  const id = `u-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const img = sharp(buffer, { failOn: 'none' }).rotate();
  await img.clone().resize({ width: 1000, height: 1250, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(path.join(UPLOAD_DIR, id + '-lg.webp'));
  await img.clone().resize({ width: 400, height: 400, fit: 'cover', position: sharp.strategy.attention }).webp({ quality: 80 }).toFile(path.join(UPLOAD_DIR, id + '-sm.webp'));
  return id;
}

function removeImage(id) {
  if (!id || id.startsWith('demo-') || id.startsWith('/')) return; // shared demo images
  for (const s of ['lg', 'sm']) {
    const f = path.join(UPLOAD_DIR, `${id}-${s}.webp`);
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}

// Photos still on the old site's image CDN (until `photos:localize` copies them) are stored as
// …webp?w=1920&q=90. The CDN resizes on the fly, so ask it for the size the page shows:
// cards get 640 px (~40 KB instead of ~250 KB), the big gallery photo 1600 px.
const CDN = /^https:\/\/sites-img\.nestopa\.com\//;
const CDN_W = { xs: 320, sm: 640, md: 800, lg: 1600 };
function cdnSized(url, size) {
  const u = new URL(url);
  u.searchParams.set('w', String(CDN_W[size] || CDN_W.sm));
  u.searchParams.set('q', size === 'sm' || size === 'xs' ? '75' : '80');
  return u.toString();
}

// /uploads/<id>-sm.webp ; ids starting with "/" or "http" are used as-is.
function src(id, size = 'sm') {
  if (!id) return '/img/placeholder.svg';
  if (CDN.test(id)) { try { return cdnSized(id, size); } catch { return id; } }
  if (id.startsWith('/') || id.startsWith('http')) return id;
  return `/uploads/${id}-${size}.webp`;
}
// srcset for a photo shown large on desktop and full-width on phones (the browser picks the smallest that is sharp)
// kind 'thumb': small gallery tiles (320/640 px from the CDN; our own uploads have no smaller size than 640)
function srcset(id, kind) {
  if (!id) return '';
  if (CDN.test(id)) { try { return (kind === 'thumb' ? ['xs', 'sm'] : ['sm', 'md', 'lg']).map(s => `${cdnSized(id, s)} ${CDN_W[s]}w`).join(', '); } catch { return ''; } }
  if (kind === 'thumb' || id.startsWith('/') || id.startsWith('http')) return '';
  return `${src(id, 'sm')} 640w, ${src(id, 'lg')} 1600w`;
}

module.exports = { processImage, processAvatar, removeImage, src, srcset, UPLOAD_DIR };
