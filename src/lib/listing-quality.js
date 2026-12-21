// Listing quality score 0–100 (Admin → Listings, listing form). Like the "listing quality" meters of big
// portals: photos, texts in both languages, price, map pin, size, SEO, video/tour, a recent check, features.
// score(l) takes a listings row with photo_count (search COLS has it). Pure function, no DB.
const { getSettings } = require('../db');

const len = v => String(v || '').replace(/<[^>]+>/g, '').trim().length;
function amenityCount(a) { try { return (Array.isArray(a) ? a : JSON.parse(a || '[]')).length; } catch { return 0; } }

const CHECKS = [
  { key: 'photos', max: 20, fix: 'Add photos (10+ is best)', pts: l => (l.photo_count >= 10 ? 20 : l.photo_count >= 5 ? 12 : l.photo_count >= 1 ? 5 : 0) },
  { key: 'text_en', max: 10, fix: 'Write the English description (300+ characters)', pts: l => (len(l.description_en) >= 300 ? 10 : len(l.description_en) >= 80 ? 5 : 0) },
  { key: 'text_ru', max: 10, fix: 'Write the Russian description (300+ characters)', pts: l => (len(l.description_ru) >= 300 ? 10 : len(l.description_ru) >= 80 ? 5 : 0) },
  { key: 'price', max: 10, fix: 'Enter the price', pts: l => ((['sale', 'both'].includes(l.deal) ? l.price_sale : 1) && (['rent', 'both'].includes(l.deal) ? l.price_rent : 1) ? 10 : 0) },
  { key: 'map', max: 8, fix: 'Put the pin on the map', pts: l => (l.lat && l.lng ? 8 : 0) },
  { key: 'size', max: 6, fix: 'Enter the size in m²', pts: l => (l.area_sqm || l.land_sqm ? 6 : 0) },
  { key: 'place', max: 4, fix: 'Choose the area or the project', pts: l => (l.area_id || l.project_id ? 4 : 0) },
  { key: 'seo', max: 8, fix: 'Fill the SEO titles (EN and RU)', pts: l => (len(l.meta_title) ? 4 : 0) + (len(l.meta_title_ru) ? 4 : 0) },
  { key: 'media', max: 8, fix: 'Add a video or a 3D tour', pts: l => (l.video_url || l.tour_url ? 8 : 0) },
  { key: 'verified', max: 10, fix: 'Check the listing with the owner and tick “Checked today”', pts: (l, days) => (l.verified_at && Date.parse(String(l.verified_at).replace(' ', 'T') + 'Z') > Date.now() - days * 864e5 ? 10 : 0) },
  { key: 'features', max: 6, fix: 'Tick at least 3 features (pool, gym, parking…)', pts: l => (amenityCount(l.amenities) >= 3 ? 6 : amenityCount(l.amenities) ? 3 : 0) },
];

function score(l, s = getSettings()) {
  const days = Number(s.verify_days) || 30;
  let total = 0;
  const missing = [];
  for (const c of CHECKS) {
    const p = Math.min(c.max, c.pts(l, days) || 0);
    total += p;
    if (p < c.max) missing.push({ key: c.key, fix: c.fix, gain: c.max - p });
  }
  missing.sort((a, b) => b.gain - a.gain);
  return { score: total, level: total >= 80 ? 'good' : total >= 55 ? 'mid' : 'low', missing };
}

module.exports = { score, CHECKS };
