// Areas for the new site and how realgoodwin.com locations map onto them.
// The old site only knows official sub-districts (Nong Prue, Na Kluea…). Nong Prue alone covers
// Jomtien, Pratumnak, South/Central Pattaya and East Pattaya, so those are split by coordinates.
// Edit the boxes below if a listing lands in the wrong area, then re-run the import.
const AREAS = [
  // slug, EN, RU, centre — the first 10 match the prototype seed
  { slug: 'jomtien', name_en: 'Jomtien', name_ru: 'Джомтьен', lat: 12.8851, lng: 100.8763 },
  { slug: 'pratumnak', name_en: 'Pratumnak Hill', name_ru: 'Пратамнак', lat: 12.9180, lng: 100.8650 },
  { slug: 'wongamat', name_en: 'Wongamat', name_ru: 'Вонгамат', lat: 12.9640, lng: 100.8880 },
  { slug: 'central-pattaya', name_en: 'Central Pattaya', name_ru: 'Центральная Паттайя', lat: 12.9330, lng: 100.8830 },
  { slug: 'north-pattaya', name_en: 'North Pattaya', name_ru: 'Северная Паттайя', lat: 12.9520, lng: 100.8890 },
  { slug: 'south-pattaya', name_en: 'South Pattaya', name_ru: 'Южная Паттайя', lat: 12.9200, lng: 100.8780 },
  { slug: 'east-pattaya', name_en: 'East Pattaya', name_ru: 'Восточная Паттайя', lat: 12.9200, lng: 100.9400 },
  { slug: 'naklua', name_en: 'Naklua', name_ru: 'Наклуа', lat: 12.9700, lng: 100.8950 },
  { slug: 'na-jomtien', name_en: 'Na Jomtien', name_ru: 'На Джомтьен', lat: 12.8200, lng: 100.9000 },
  { slug: 'bang-saray', name_en: 'Bang Saray', name_ru: 'Банг Сарай', lat: 12.7600, lng: 100.9100 },
  { slug: 'huay-yai', name_en: 'Huay Yai', name_ru: 'Хуай Яй', lat: 12.8500, lng: 100.9600 },
  { slug: 'mabprachan', name_en: 'Mabprachan & Pong', name_ru: 'Мапрачан и Понг', lat: 12.9300, lng: 100.9900 },
  { slug: 'banglamung', name_en: 'Banglamung', name_ru: 'Бангламунг', lat: 13.0400, lng: 100.9200 },
  { slug: 'sattahip', name_en: 'Sattahip', name_ru: 'Саттахип', lat: 12.6700, lng: 100.9000 },
  { slug: 'sriracha', name_en: 'Sriracha', name_ru: 'Шрирача', lat: 13.1700, lng: 100.9300 },
];

// realgoodwin location slug (most specific) → area, for places that need no coordinate split
const BY_LOCATION = {
  'na-chom-thian': 'na-jomtien', 'bang-sare': 'bang-saray', 'huai-yai': 'huay-yai', pong: 'mabprachan',
  'bang-lamung': 'banglamung', 'nong-pla-lai': 'banglamung', 'takhian-tia': 'banglamung',
  sattahip: 'sattahip', 'thung-sukhla': 'sriracha', 'si-racha': 'sriracha',
};

function byCoords(lat, lng) {
  if (lat == null || lng == null) return null;
  if (lat < 12.80) return lng > 100.95 ? 'sattahip' : 'bang-saray';
  if (lat < 12.855) return lng > 100.93 ? 'huay-yai' : 'na-jomtien';
  if (lng >= 100.955) return lat < 12.88 ? 'huay-yai' : 'mabprachan';
  if (lng >= 100.900) return lat > 12.99 ? 'banglamung' : 'east-pattaya';
  if (lat < 12.906) return 'jomtien';
  if (lat < 12.926) return lng < 100.877 ? 'pratumnak' : 'south-pattaya';
  if (lat < 12.943) return 'central-pattaya';
  if (lat < 12.953) return 'north-pattaya';
  if (lat < 13.0) return lng < 100.893 ? 'wongamat' : 'naklua';
  return 'banglamung';
}

function classifyArea(item) {
  const slugs = (item.location || []).map(l => l.slug);
  const last = slugs[slugs.length - 1];
  if (BY_LOCATION[last]) return BY_LOCATION[last];
  if (last === 'na-kluea') {
    const a = byCoords(item.lat, item.lng);
    return ['wongamat', 'naklua', 'north-pattaya', 'banglamung'].includes(a) ? a : 'naklua';
  }
  return byCoords(item.lat, item.lng) || 'central-pattaya';
}

module.exports = { AREAS, BY_LOCATION, classifyArea, byCoords };
