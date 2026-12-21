// One-click PDF presentation of a listing: agency branding, photos, facts, price in 2 currencies,
// agent contacts and a QR code to the listing page. Used by /property/:slug/pdf (EN) and /ru/property/:slug/pdf.
// Branding (colour, logo, footer) is set in Admin → Buyer tools → PDF & calculators.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const sharp = require('sharp');
const { db, getSettings, DATA_DIR } = require('../db');
const { d, loc, T } = require('../i18n');
const { money: money0, json } = require('./util');
// ฿ and ₽ are not in Open Sans: write the currency code instead
const money = (v, c, S) => money0(v, c, S).replace(/^฿/, 'THB ').replace(/^₽(.*)$/, '$1 RUB');
const { src, UPLOAD_DIR } = require('./images');

const FONT = path.join(__dirname, '..', '..', 'assets', 'fonts');
const PUBLIC = path.join(__dirname, '..', '..', 'public');
const CACHE = path.join(DATA_DIR, 'pdf-cache');
fs.mkdirSync(CACHE, { recursive: true });

for (const [k, v] of Object.entries({ pdf_color: '#00A89E', pdf_logo: '', pdf_footer_en: '', pdf_footer_ru: '', pdf_second_currency: 'USD' }))
  db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)').run(k, v);

// Read a photo from /uploads, /public or a remote URL → JPEG buffer cropped to w×h px.
async function loadImage(ref, w, h, fit = 'cover') {
  try {
    let buf;
    if (/^https?:/.test(ref)) {
      const r = await fetch(ref, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) return null;
      buf = Buffer.from(await r.arrayBuffer());
    } else if (ref.startsWith('/uploads/')) buf = fs.readFileSync(path.join(UPLOAD_DIR, ref.slice(9)));
    else if (ref.startsWith('/')) buf = fs.readFileSync(path.join(PUBLIC, ref));
    else return null;
    const img = sharp(buf, { failOn: 'none' }).rotate();
    if (fit === 'contain') return await img.resize({ width: w, height: h, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    return await img.resize({ width: w, height: h, fit: 'cover' }).jpeg({ quality: 78 }).toBuffer();
  } catch { return null; }
}

function listingData(slug) {
  return db.prepare(`SELECT l.*, a.name_en AS area_name_en, a.name_ru AS area_name_ru, a.name_th AS area_name_th, p.name AS project_name
    FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN projects p ON p.id=l.project_id WHERE l.slug=?`).get(slug);
}

// opts: { lang, baseUrl, agentId, cur }
async function listingPdf(slug, opts = {}) {
  const l = listingData(slug);
  if (!l) return null;
  const S = getSettings();
  const lang = opts.lang === 'ru' ? 'ru' : 'en', R = lang === 'ru', t = T[lang];
  const agentId = Number(opts.agentId) || l.agent_id;
  const agent = agentId ? db.prepare('SELECT id,name,email,phone,whatsapp,line_id,languages FROM users WHERE id=? AND active=1').get(agentId) : null;
  const cur2 = opts.cur && opts.cur !== 'THB' ? opts.cur : (S.pdf_second_currency || 'USD');
  const key = crypto.createHash('md5').update(JSON.stringify([l.id, l.updated_at, l.price_sale, l.price_rent, l.status, lang, agent && agent.id, cur2, S.pdf_color, S.pdf_logo, S['pdf_footer_' + lang], S.company_name, S.phone, S.whatsapp, S.line_id, S.email, S.address, S['rate_' + cur2], opts.baseUrl])).digest('hex').slice(0, 16);
  const file = path.join(CACHE, `${l.id}-${key}.pdf`);
  if (fs.existsSync(file)) return { file, l };

  const photos = db.prepare('SELECT file FROM listing_photos WHERE listing_id=? ORDER BY sort, id LIMIT 7').all(l.id).map(p => src(p.file, 'lg'));
  const url = `${opts.baseUrl}${R ? '/ru' : ''}/property/${l.slug}?utm_source=pdf&utm_medium=presentation&utm_campaign=${encodeURIComponent(l.ref)}`;
  const [cover, logo, qr, ...thumbs] = await Promise.all([
    photos[0] ? loadImage(photos[0], 1046, 620) : null,
    loadImage(S.pdf_logo || (S.brand_logo_dark && !S.brand_logo_dark.startsWith('/img/') ? S.brand_logo_dark : '/img/logo.png'), 600, 150, 'contain'),
    QRCode.toBuffer(url, { margin: 1, width: 360, color: { dark: '#0B0908', light: '#FFFFFF' } }),
    ...photos.slice(1, 7).map(p => loadImage(p, 520, 360)),
  ]);

  const C = /^#[0-9a-f]{6}$/i.test(S.pdf_color || '') ? S.pdf_color : '#00A89E';
  const INK = '#0F1D24', MUTED = '#5B6B70', LINE = '#D9E0DF';
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `${loc(l, 'title', lang)} — ${l.ref}`, Author: S.company_name, Subject: url } });
  doc.registerFont('R', path.join(FONT, 'OpenSans-Regular.ttf'));
  doc.registerFont('B', path.join(FONT, 'OpenSans-Bold.ttf'));
  const out = fs.createWriteStream(file + '.tmp');
  doc.pipe(out);
  const W = 595.28, H = 841.89, M = 36, CW = W - 2 * M;

  const footer = () => {
    doc.save().rect(0, H - 34, W, 34).fill(INK).restore();
    const f = S['pdf_footer_' + lang] || [S.company_name, S.address].filter(Boolean).join(' · ');
    doc.font('R').fontSize(7.5).fillColor('#C9D3D2').text(f, M, H - 23, { width: CW - 120, lineBreak: false, ellipsis: true });
    doc.font('B').fillColor('#FFFFFF').text((opts.baseUrl || '').replace(/^https?:\/\//, ''), W - M - 160, H - 23, { width: 160, align: 'right', lineBreak: false });
  };
  const header = () => {
    if (logo) doc.image(logo, M, 26, { fit: [130, 32] });
    else doc.font('B').fontSize(16).fillColor(INK).text(S.company_name, M, 30);
    const contact = [S.phone, S.email].filter(Boolean).join('   ·   ');
    doc.font('R').fontSize(8.5).fillColor(MUTED).text(contact, M + 150, 36, { width: CW - 150, align: 'right' });
    doc.save().moveTo(M, 70).lineTo(W - M, 70).lineWidth(0.6).strokeColor(LINE).stroke().restore();
  };

  // ---------- Page 1 ----------
  header();
  let y = 84;
  if (cover) doc.save().roundedRect(M, y, CW, 310, 10).clip().image(cover, M, y, { width: CW, height: 310 }).restore();
  else doc.save().roundedRect(M, y, CW, 310, 10).fill('#E9EEED').restore();
  // deal badge
  const badge = l.deal === 'rent' ? t.for_rent : (l.deal === 'both' ? `${t.for_sale} / ${t.for_rent}` : t.for_sale);
  doc.font('B').fontSize(9);
  const bw = doc.widthOfString(badge.toUpperCase()) + 18;
  doc.save().roundedRect(M + 12, y + 12, bw, 20, 10).fill(C).restore();
  doc.fillColor('#FFFFFF').text(badge.toUpperCase(), M + 21, y + 17, { lineBreak: false });
  if (l.status !== 'published') {
    const st = (t[l.status] || l.status).toUpperCase(); const sw = doc.widthOfString(st) + 18;
    doc.save().roundedRect(M + 18 + bw, y + 12, sw, 20, 10).fill(INK).restore();
    doc.fillColor('#FFFFFF').text(st, M + 27 + bw, y + 17, { lineBreak: false });
  }
  y += 326;

  const title = loc(l, 'title', lang);
  const areaName = (l['area_name_' + lang] || l.area_name_en);
  doc.font('B').fontSize(19).fillColor(INK).text(title, M, y, { width: CW - 190 });
  const afterTitle = doc.y;
  doc.font('R').fontSize(9.5).fillColor(MUTED).text([l.project_name, (areaName || 'Pattaya') + ', Pattaya', `${t.ref} ${l.ref}`].filter(Boolean).join('  ·  '), M, afterTitle + 4, { width: CW - 190 });
  const leftBottom = doc.y;

  // price box (right)
  const px = W - M - 180;
  const rent = l.deal === 'rent';
  const main = rent ? l.price_rent : (l.price_sale || l.price_rent);
  if (main) {
    doc.save().roundedRect(px, y, 180, 70, 10).fill('#F4F6F5').restore();
    const drop = !rent && l.price_old && l.price_sale && l.price_old > l.price_sale;
    if (drop) doc.font('R').fontSize(8.5).fillColor(MUTED).text(money(l.price_old, 'THB', S), px + 12, y + 8, { strike: true, lineBreak: false });
    doc.font('B').fontSize(17).fillColor(C).text(money(main, 'THB', S) + (rent ? (R ? ' /мес' : ' /mo') : ''), px + 12, y + (drop ? 20 : 14), { width: 160, lineBreak: false });
    const sub = [money(main, cur2, S) + (rent ? (R ? ' /мес' : ' /mo') : '')];
    if (!rent && l.area_sqm && l.type !== 'land') sub.push(money(Math.round(main / l.area_sqm), 'THB', S) + ' ' + t.price_per_sqm);
    doc.font('R').fontSize(8.5).fillColor(MUTED).text(sub.join('  ·  '), px + 12, y + (drop ? 44 : 40), { width: 160 });
    if (l.deal === 'both' && l.price_rent) doc.text((R ? 'Аренда: ' : 'Rent: ') + money(l.price_rent, 'THB', S) + (R ? '/мес' : '/mo'), px + 12, doc.y + 1, { width: 160 });
  }
  y = Math.max(leftBottom, y + 76) + 12;

  // facts grid
  const facts = [[t.type, d('type', l.type, lang)]];
  if (l.type !== 'land') facts.push([t.beds, l.bedrooms ? String(l.bedrooms) : t.studio], [t.baths, String(l.bathrooms ?? '')]);
  if (l.area_sqm) facts.push([R ? 'Площадь' : 'Living area', `${l.area_sqm} ${t.sqm}`]);
  if (l.land_sqm) facts.push([t.land, `${l.land_sqm} ${t.sqm} · ${(l.land_sqm / 1600).toFixed(2)} rai`]);
  if (l.floor) facts.push([t.floor, l.floor + (l.floors_total ? ' / ' + l.floors_total : '')]);
  if (l.ownership) facts.push([t.ownership, d('ownership', l.ownership, lang)]);
  if (l.view) facts.push([t.view, d('view', l.view, lang)]);
  if (l.furnished) facts.push([t.furnished, d('furnished', l.furnished, lang)]);
  if (l.rental_yield) facts.push([t.gross_yield, l.rental_yield + '%']);
  const cols = 4, cw = CW / cols, rh = 38;
  facts.slice(0, 12).forEach(([k, v], i) => {
    const cx = M + (i % cols) * cw, cy = y + Math.floor(i / cols) * rh;
    doc.font('R').fontSize(7.5).fillColor(MUTED).text(String(k).toUpperCase(), cx, cy, { width: cw - 8, lineBreak: false, ellipsis: true });
    doc.font('B').fontSize(10.5).fillColor(INK).text(String(v ?? ''), cx, cy + 11, { width: cw - 8, lineBreak: false, ellipsis: true });
  });
  y += Math.ceil(Math.min(facts.length, 12) / cols) * rh + 6;

  // agent + QR box at the bottom of page 1
  const by = H - 34 - 24 - 128;
  doc.save().roundedRect(M, by, CW, 128, 12).fill(INK).restore();
  doc.image(qr, W - M - 112, by + 12, { width: 100 });
  doc.font('R').fontSize(7).fillColor('#C9D3D2').text(R ? 'Сканируйте: фото, карта, видео' : 'Scan for photos, map & video', W - M - 128, by + 113, { width: 132, align: 'center' });
  const who = agent ? agent.name : S.company_name;
  doc.font('R').fontSize(8).fillColor('#9FB4B3').text((agent ? (R ? 'ВАШ АГЕНТ' : 'YOUR AGENT') : (R ? 'КОНТАКТЫ' : 'CONTACT US')), M + 18, by + 16);
  doc.font('B').fontSize(15).fillColor('#FFFFFF').text(who, M + 18, by + 28, { width: CW - 160 });
  const ph = (agent && agent.phone) || S.phone, wa = (agent && agent.whatsapp) || S.whatsapp, line = (agent && agent.line_id) || S.line_id, em = (agent && agent.email) || S.email;
  const rows = [ph && ['Tel', ph], wa && ['WhatsApp', '+' + String(wa).replace(/\D/g, '')], line && ['LINE', line], em && ['Email', em]].filter(Boolean);
  let ry = by + 54;
  for (const [k, v] of rows) {
    doc.font('R').fontSize(8.5).fillColor('#9FB4B3').text(k, M + 18, ry, { width: 70 });
    doc.font('B').fontSize(9.5).fillColor('#FFFFFF').text(v, M + 88, ry - 1, { width: CW - 240, lineBreak: false, ellipsis: true });
    ry += 15;
  }
  if (agent && agent.languages) doc.font('R').fontSize(8).fillColor('#9FB4B3').text((R ? 'Языки: ' : 'Languages: ') + agent.languages, M + 18, by + 112);
  footer();

  // ---------- Page 2: description, amenities, photos ----------
  doc.addPage();
  header();
  y = 88;
  const descr = String(loc(l, 'description', lang) || '').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const amen = json(l.amenities);
  const photoH = thumbs.some(Boolean) ? 2 * 128 : 0; // keep room for at least two rows of photos
  if (descr) {
    doc.font('B').fontSize(13).fillColor(INK).text(t.description, M, y); y = doc.y + 6;
    const maxH = H - 34 - 24 - y - photoH - (amen.length ? 30 + Math.ceil(amen.length / 3) * 15 : 0) - 10;
    doc.font('R').fontSize(9.5).fillColor('#24343A');
    let text = descr;
    while (text.length > 200 && doc.heightOfString(text, { width: CW, lineGap: 2 }) > maxH) text = text.slice(0, Math.floor(text.length * 0.9)).replace(/\s+\S*$/, '') + '…';
    doc.text(text, M, y, { width: CW, lineGap: 2 }); y = doc.y + 16;
  }
  if (amen.length) {
    doc.font('B').fontSize(13).fillColor(INK).text(t.amenities, M, y); y = doc.y + 6;
    amen.forEach((a, i) => {
      const cx = M + (i % 3) * (CW / 3), cy = y + Math.floor(i / 3) * 15;
      doc.save().circle(cx + 3, cy + 6, 2.2).fill(C).restore();
      doc.font('R').fontSize(9).fillColor(INK).text(d('amenity', a, lang), cx + 10, cy + 1, { width: CW / 3 - 14, lineBreak: false, ellipsis: true });
    });
    y += Math.ceil(amen.length / 3) * 15 + 16;
  }
  let th = thumbs.filter(Boolean);
  if (th.length) {
    // two big columns when they fit, otherwise three smaller ones; drop photos that don't fit
    const room = H - 34 - 20 - y;
    let cols = 2, gw, gh;
    for (cols of [2, 3]) { gw = (CW - 8 * (cols - 1)) / cols; gh = gw * 360 / 520; if (Math.ceil(th.length / cols) * (gh + 8) <= room) break; }
    th = th.slice(0, Math.max(0, Math.floor((room + 8) / (gh + 8))) * cols);
    th.forEach((b, i) => {
      const cx = M + (i % cols) * (gw + 8), cy = y + Math.floor(i / cols) * (gh + 8);
      doc.save().roundedRect(cx, cy, gw, gh, 8).clip().image(b, cx, cy, { width: gw, height: gh }).restore();
    });
  }
  footer();
  doc.end();
  await new Promise((ok, fail) => { out.on('finish', ok); out.on('error', fail); });
  fs.renameSync(file + '.tmp', file);
  // keep the cache small: files older than 3 days are rebuilt on the next request
  for (const f of fs.readdirSync(CACHE)) { const fp = path.join(CACHE, f); try { if (Date.now() - fs.statSync(fp).mtimeMs > 3 * 864e5) fs.unlinkSync(fp); } catch {} }
  return { file, l };
}

module.exports = { listingPdf };
