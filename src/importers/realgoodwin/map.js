// realgoodwin.com feature names → prototype dictionaries (src/i18n.js: amenity, view).
const VIEW_PRIORITY = [['Sea View', 'sea'], ['Mountain View', 'mountain'], ['Lake View', 'garden'], ['Pool View', 'pool'], ['City View', 'city']];
const LISTING_AMENITY = {
  'Balcony': 'balcony', 'Private Pool': 'private_pool', 'Jacuzzi': 'jacuzzi', 'Built-in Kitchen': 'kitchen',
  'Private Garden': 'garden', 'Air Conditioning': 'aircon', 'Cooker Hob': 'hob', 'Intercom': 'intercom',
  'Corner Unit': 'corner', 'Duplex': 'duplex',
};
const PROJECT_FACILITY = {
  'Swimming pool': 'pool', 'Fitness': 'gym', 'Security 24H': 'security', 'Outside Parking': 'parking', 'Covered parking': 'covered_parking',
  'Sauna': 'sauna', 'Garden zone': 'garden', 'Shuttle bus to the beach': 'shuttle', 'Kids zone': 'kids', 'Jacuzzi': 'jacuzzi',
  'Business centre': 'cowork', 'CCTV': 'cctv', 'Key card access': 'keycard', 'Internet Wi-Fi': 'wifi', 'Cleaning & laundry': 'cleaning',
  'Reception': 'reception', 'Restaurant / Cafe': 'restaurant', 'Tennis court': 'tennis', 'Game room': 'game_room', 'Club house': 'clubhouse',
};

function mapListingFeatures(features = []) {
  const set = new Set(features);
  const view = (VIEW_PRIORITY.find(([n]) => set.has(n)) || [])[1] || null;
  const amenities = [], unmapped = [];
  for (const f of features) {
    if (LISTING_AMENITY[f]) amenities.push(LISTING_AMENITY[f]);
    else if (!VIEW_PRIORITY.some(([n]) => n === f)) unmapped.push(f);
  }
  return { view, amenities: [...new Set(amenities)], unmapped };
}
function mapProjectFeatures(features = []) {
  return [...new Set(features.map(f => PROJECT_FACILITY[f]).filter(Boolean))];
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', laquo: '«', raquo: '»', hellip: '…', times: '×', sup2: '²', deg: '°', bull: '•' };
function decode(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e.toLowerCase()] ?? m;
  });
}
// The CMS stores plain text (paragraphs separated by blank lines); the old site stores HTML.
function htmlToText(html) {
  if (!html) return null;
  let s = String(html)
    .replace(/\r/g, '')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|div|ul|ol|li|tr)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  s = decode(s).replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/(\n• [^\n]*)\n\n(?=• )/g, '$1\n');
  return s.trim() || null;
}

module.exports = { mapListingFeatures, mapProjectFeatures, htmlToText, LISTING_AMENITY, PROJECT_FACILITY };
