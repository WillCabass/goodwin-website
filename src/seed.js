// Demo data: areas, projects, team, ~60 listings, generated illustration photos.
// Usage: npm run seed  (wipes listings/projects/areas/leads and recreates demo content)
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const { UPLOAD_DIR } = require('./lib/images');
const { slugify } = require('./lib/util');

let s = 42; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));

// ---------- generated "photos" (SVG scenes → WebP) ----------
function sceneSVG(kind, i, w = 1600, h = 1200) {
  const skies = [['#7cc4f0', '#d8eefc'], ['#f7b267', '#fde2c4'], ['#5aa9e6', '#c7e6fb'], ['#ff9a8b', '#ffd3b5']];
  const [s1, s2] = skies[i % skies.length];
  const sea = ['#1b7fb3', '#2196c9', '#11698e'][i % 3];
  if (kind === 'interior') {
    const wall = ['#efe9e1', '#e8edf2', '#f3efe8', '#e9e4dc'][i % 4];
    const sofa = ['#5b6b7c', '#8a6f5a', '#2f4858', '#a3885f'][i % 4];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 160 120">
      <rect width="160" height="120" fill="${wall}"/><rect y="88" width="160" height="32" fill="#c9b79c"/>
      <rect x="18" y="14" width="74" height="52" fill="url(#g)"/><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s1}"/><stop offset=".62" stop-color="${s2}"/><stop offset=".62" stop-color="${sea}"/></linearGradient></defs>
      <rect x="18" y="14" width="74" height="52" fill="none" stroke="#fff" stroke-width="2"/><line x1="55" y1="14" x2="55" y2="66" stroke="#fff" stroke-width="1.5"/>
      <rect x="100" y="20" width="40" height="30" fill="#fff" opacity=".5"/><rect x="104" y="24" width="32" height="22" fill="${['#d9a72b','#7aa095','#c06c4f','#5d7aa6'][i%4]}" opacity=".7"/>
      <rect x="30" y="72" width="70" height="20" rx="4" fill="${sofa}"/><rect x="26" y="68" width="10" height="24" rx="3" fill="${sofa}"/><rect x="94" y="68" width="10" height="24" rx="3" fill="${sofa}"/>
      <ellipse cx="120" cy="100" rx="22" ry="4" fill="#fff" opacity=".6"/><rect x="108" y="86" width="24" height="3" fill="#6b4f3a"/><rect x="118" y="89" width="4" height="10" fill="#6b4f3a"/>
      <circle cx="140" cy="74" r="7" fill="#4f7d4a"/><rect x="138" y="80" width="4" height="10" fill="#8b5e3c"/></svg>`;
  }
  if (kind === 'villa') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 160 120">
      <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s1}"/><stop offset="1" stop-color="${s2}"/></linearGradient></defs>
      <rect width="160" height="120" fill="url(#s)"/><rect y="70" width="160" height="50" fill="#7fb069"/>
      <rect x="30" y="40" width="100" height="42" fill="#f8f5f0"/><polygon points="24,42 80,20 136,42" fill="${['#8c4a32','#3d3d3d','#6d5843'][i%3]}"/>
      <rect x="40" y="52" width="22" height="18" fill="#9ed0f0"/><rect x="70" y="52" width="22" height="30" fill="#5b4636"/><rect x="100" y="52" width="22" height="18" fill="#9ed0f0"/>
      <rect x="20" y="88" width="120" height="22" rx="3" fill="#36b5d8"/><rect x="20" y="88" width="120" height="22" rx="3" fill="none" stroke="#e8e2d6" stroke-width="3"/>
      <path d="M14 70 q4-22 8-30 q2 10 2 30z" fill="#3f6b35"/><circle cx="18" cy="38" r="8" fill="#4f8a43"/><circle cx="146" cy="44" r="9" fill="#4f8a43"/><rect x="144" y="50" width="3" height="22" fill="#7a5230"/></svg>`;
  }
  if (kind === 'land') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 160 120">
      <rect width="160" height="120" fill="${s2}"/><path d="M0 60 Q40 40 80 55 T160 50 V120 H0z" fill="#8fbf6a"/><path d="M0 80 Q50 70 100 82 T160 78 V120 H0z" fill="#6fa34f"/>
      <path d="M0 50 Q30 30 60 45 Q90 25 120 42 Q140 30 160 40 V60 H0z" fill="#5d7f8a" opacity=".5"/>
      ${[20, 45, 70, 110, 135].map((x, k) => `<circle cx="${x}" cy="${70 + (k % 2) * 6}" r="6" fill="#3f7a35"/>`).join('')}
      <line x1="10" y1="100" x2="150" y2="96" stroke="#e0c27a" stroke-width="2" stroke-dasharray="4 3"/></svg>`;
  }
  // condo tower by the sea
  const towers = [[18, 30, 22], [46, 18, 26], [80, 36, 20], [108, 24, 24], [136, 44, 18]];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 160 120">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s1}"/><stop offset="1" stop-color="${s2}"/></linearGradient></defs>
    <rect width="160" height="120" fill="url(#s)"/><circle cx="${30 + (i * 23) % 100}" cy="22" r="9" fill="#fff6d5" opacity=".9"/>
    ${towers.map(([x, y, wd], k) => `<rect x="${x - wd / 2}" y="${y + (i * 7 + k * 5) % 14}" width="${wd}" height="${100 - y}" fill="${['#e9eef3', '#d6dde6', '#f4f1ea', '#cfd8e3'][(k + i) % 4]}"/>` +
      Array.from({ length: 8 }, (_, r) => `<rect x="${x - wd / 2 + 3}" y="${y + 6 + r * 9 + (i * 7 + k * 5) % 14}" width="${wd - 6}" height="3" fill="#8fb3cf" opacity=".8"/>`).join('')).join('')}
    <rect y="92" width="160" height="28" fill="${sea}"/><rect y="88" width="160" height="5" fill="#ecd9a8"/>
    <path d="M0 100 q10-2 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0" stroke="#fff" stroke-opacity=".35" fill="none"/>
    <path d="M150 88 q2-20 6-28" stroke="#6b4f2a" stroke-width="2" fill="none"/><path d="M156 60 q-8 0 -12 6 M156 60 q6 -2 4 8 M156 60 q-4 -6 -10 -4" stroke="#3f7a35" stroke-width="3" fill="none"/></svg>`;
}
async function makeImg(id, kind, i, w, h, dir = UPLOAD_DIR, sizes = true) {
  const buf = Buffer.from(sceneSVG(kind, i));
  if (!sizes) return sharp(buf).resize(w, h, { fit: 'cover' }).webp({ quality: 78 }).toFile(path.join(dir, id));
  await sharp(buf).resize(1600, 1200).webp({ quality: 78 }).toFile(path.join(dir, `${id}-lg.webp`));
  await sharp(buf).resize(640, 480).webp({ quality: 72 }).toFile(path.join(dir, `${id}-sm.webp`));
}

(async () => {
  console.log('Generating demo images…');
  const kinds = { tower: 8, villa: 6, interior: 10, land: 3 };
  const imgs = {};
  for (const [k, n] of Object.entries(kinds)) {
    imgs[k] = [];
    for (let i = 0; i < n; i++) { const id = `demo-${k}-${i}`; await makeImg(id, k, i); imgs[k].push(id); }
  }
  await makeImg('hero.webp', 'tower', 2, 1920, 900, path.join(__dirname, '..', 'public', 'img'), false);

  db.exec('DELETE FROM leads; DELETE FROM listing_photos; DELETE FROM listings; DELETE FROM projects; DELETE FROM areas;');

  // ---------- team ----------
  const team = [
    ['admin@goodwin.local', 'Admin', 'admin', 'EN · RU · TH'],
    ['anna@goodwin.local', 'Anna Petrova', 'agent', 'RU · EN'],
    ['mark@goodwin.local', 'Mark Davies', 'agent', 'EN'],
    ['ploy@goodwin.local', 'Ploy Srisuk', 'agent', 'TH · EN · CN'],
  ];
  for (const [email, name, role, langs] of team) {
    const pass = bcrypt.hashSync(email.startsWith('admin') ? (process.env.ADMIN_PASSWORD || 'goodwin2026') : 'agent2026', 10);
    db.prepare(`INSERT INTO users (email,name,role,password_hash,languages,phone,whatsapp,line_id) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(email) DO UPDATE SET name=excluded.name, role=excluded.role, languages=excluded.languages`).run(email, name, role, pass, langs, '+66 83 633 3300', '66836333300', '@realgoodwin');
  }
  const agentIds = db.prepare(`SELECT id FROM users WHERE role='agent'`).all().map(r => r.id);

  // ---------- areas ----------
  const areas = [
    ['jomtien', 'Jomtien', 'Джомтьен', 12.8851, 100.8763, 'Long sandy beach, relaxed atmosphere and the widest choice of sea-view condos.', 'Длинный пляж, спокойная атмосфера и самый большой выбор кондо с видом на море.'],
    ['pratumnak', 'Pratumnak Hill', 'Пратамнак', 12.9180, 100.8650, 'Quiet green hill between Pattaya and Jomtien with premium low-rise condos.', 'Тихий зелёный холм между Паттайей и Джомтьеном, премиальные малоэтажные кондо.'],
    ['wongamat', 'Wongamat', 'Вонгамат', 12.9640, 100.8880, 'Prestigious beach in Naklua with luxury high-rise developments.', 'Престижный пляж в Наклуа с элитными высотками.'],
    ['central-pattaya', 'Central Pattaya', 'Центральная Паттайя', 12.9330, 100.8830, 'Walk to the beach, malls and nightlife. Strong short-term rental demand.', 'Пешком до пляжа, ТЦ и ночной жизни. Высокий спрос на краткосрочную аренду.'],
    ['north-pattaya', 'North Pattaya', 'Северная Паттайя', 12.9520, 100.8890, 'Close to Terminal 21 and Central Marina, popular with long-stay expats.', 'Рядом Terminal 21 и Central Marina, популярно у экспатов.'],
    ['south-pattaya', 'South Pattaya', 'Южная Паттайя', 12.9200, 100.8780, 'Walking Street area and Bali Hai pier, affordable city condos.', 'Район Walking Street и пирса Бали Хай, доступные городские кондо.'],
    ['east-pattaya', 'East Pattaya', 'Восточная Паттайя', 12.9200, 100.9400, 'Houses and pool villas with land, international schools and golf courses.', 'Дома и виллы с землёй, международные школы и гольф-поля.'],
    ['naklua', 'Naklua', 'Наклуа', 12.9700, 100.8950, 'Authentic Thai neighbourhood with local markets and seafood.', 'Аутентичный тайский район с местными рынками и морепродуктами.'],
    ['na-jomtien', 'Na Jomtien', 'На Джомтьен', 12.8200, 100.9000, 'Beachfront resorts and new developments south of Jomtien.', 'Курортные комплексы и новостройки на первой линии к югу от Джомтьена.'],
    ['bang-saray', 'Bang Saray', 'Банг Сарай', 12.7600, 100.9100, 'Fishing village vibe, big plots and sea-view villas.', 'Атмосфера рыбацкой деревни, большие участки и виллы с видом на море.'],
  ];
  areas.forEach((a, i) => db.prepare(`INSERT INTO areas (slug,name_en,name_ru,lat,lng,intro_en,intro_ru,seo_en,seo_ru,sort) VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    a[0], a[1], a[2], a[3], a[4], a[5], a[6],
    `<h2>Buying property in ${a[1]}</h2><p>${a[5]} Foreigners can own condominium units freehold under the 49% foreign quota; houses are usually bought via a Thai company or on a 30-year lease.</p><h2>Prices and rental yield</h2><p>See the live market table on the home page — medians and yields are calculated from our current listings.</p>`,
    `<h2>Покупка недвижимости: ${a[2]}</h2><p>${a[6]} Иностранцы могут владеть кондо в полной собственности в пределах 49% иностранной квоты; дома обычно оформляются на тайскую компанию или в долгосрочную аренду (лизхолд).</p>`,
    i));
  const areaId = Object.fromEntries(db.prepare('SELECT slug,id FROM areas').all().map(r => [r.slug, r.id]));
  const areaGeo = Object.fromEntries(areas.map(a => [a[0], [a[3], a[4]]]));

  // ---------- projects ----------
  const projects = [
    ['Riviera Jomtien', 'jomtien', 'Riviera Group', 'ready', 2019, 34, 1052, 3200000, ['pool', 'gym', 'security', 'parking', 'sauna', 'beach', 'kids', 'cowork']],
    ['Copacabana Beach Jomtien', 'jomtien', 'Copacabana Co.', 'ready', 2018, 53, 1288, 3500000, ['pool', 'gym', 'security', 'parking', 'beach', 'sauna']],
    ['The Riviera Wongamat', 'wongamat', 'Riviera Group', 'ready', 2017, 31, 740, 4200000, ['pool', 'gym', 'security', 'parking', 'beach', 'jacuzzi']],
    ['Arcadia Millennium Tower', 'na-jomtien', 'Heights Holdings', 'ready', 2021, 41, 1300, 2600000, ['pool', 'gym', 'security', 'parking', 'kids', 'shuttle']],
    ['Coral Bay Residences', 'wongamat', 'Coral Developments', 'under_construction', 2027, 44, 620, 5400000, ['pool', 'gym', 'security', 'parking', 'beach', 'cowork', 'kids']],
    ['Palm Hill Pratumnak', 'pratumnak', 'Hilltop Estates', 'off_plan', 2028, 12, 180, 3900000, ['pool', 'gym', 'security', 'garden', 'sauna']],
    ['Central Park Residence', 'central-pattaya', 'City Living Co.', 'ready', 2020, 28, 860, 2100000, ['pool', 'gym', 'security', 'parking', 'cowork']],
    ['Siam Garden Villas', 'east-pattaya', 'Siam Garden Group', 'under_construction', 2026, 2, 48, 9800000, ['private_pool', 'garden', 'security', 'parking']],
  ];
  projects.forEach((p, i) => {
    const [lat, lng] = areaGeo[p[1]];
    db.prepare(`INSERT INTO projects (slug,name,area_id,developer,stage,completion_year,floors,units,price_from,facilities,description_en,description_ru,cover,lat,lng,featured) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      slugify(p[0]), p[0], areaId[p[1]], p[2], p[3], p[4], p[5], p[6], p[7], JSON.stringify(p[8]),
      `${p[0]} is a ${p[5]}-storey ${p[3] === 'ready' ? 'completed' : 'upcoming'} development in ${areas.find(a => a[0] === p[1])[1]} with ${p[6]} units. Facilities include ${p[8].join(', ')}.\n\nDemo description — replace in the CMS.`,
      `${p[0]} — ${p[5]}-этажный комплекс (${p[6]} юнитов). Инфраструктура: бассейн, фитнес, охрана.\n\nДемо-описание — замените в CMS.`,
      p[1] === 'east-pattaya' ? imgs.villa[i % imgs.villa.length] : imgs.tower[i % imgs.tower.length],
      lat + (rnd() - .5) * .01, lng + (rnd() - .5) * .006, i < 4 ? 1 : 0);
  });
  const projRows = db.prepare('SELECT id, area_id, name FROM projects').all();

  // ---------- listings ----------
  const views = ['sea', 'city', 'pool', 'garden', 'sea', 'sea', 'city'];
  const ins = db.prepare(`INSERT INTO listings (ref,slug,deal,type,status,title_en,title_ru,description_en,description_ru,price_sale,price_rent,price_old,bedrooms,bathrooms,area_sqm,land_sqm,floor,floors_total,ownership,view,furnished,pet_friendly,amenities,area_id,project_id,agent_id,lat,lng,featured,hot,exclusive,rental_yield,views,created_at,published_at,video_url)
    VALUES (@ref,@slug,@deal,@type,@status,@title_en,@title_ru,@description_en,@description_ru,@price_sale,@price_rent,@price_old,@bedrooms,@bathrooms,@area_sqm,@land_sqm,@floor,@floors_total,@ownership,@view,@furnished,@pet_friendly,@amenities,@area_id,@project_id,@agent_id,@lat,@lng,@featured,@hot,@exclusive,@rental_yield,@views,@created_at,@published_at,@video_url)`);
  const insPh = db.prepare('INSERT INTO listing_photos (listing_id,file,sort) VALUES (?,?,?)');
  const N = 64;
  for (let i = 1; i <= N; i++) {
    const type = i % 9 === 0 ? 'land' : i % 7 === 0 ? 'house' : i % 5 === 0 ? 'villa' : i % 13 === 0 ? 'townhouse' : 'condo';
    const deal = type === 'land' ? 'sale' : i % 4 === 0 ? 'rent' : i % 6 === 0 ? 'both' : 'sale';
    let proj = null, areaSlug;
    if (type === 'condo') { proj = pick(projRows.filter(p => p.name !== 'Siam Garden Villas')); areaSlug = Object.keys(areaId).find(k => areaId[k] === proj.area_id); }
    else { areaSlug = pick(['east-pattaya', 'east-pattaya', 'bang-saray', 'na-jomtien', 'pratumnak', 'naklua']); if (type === 'villa' && rnd() < .3) proj = projRows.find(p => p.name === 'Siam Garden Villas'); }
    const beds = type === 'condo' ? pick([0, 1, 1, 1, 2, 2, 3]) : type === 'land' ? 0 : pick([2, 3, 3, 4, 5]);
    const size = type === 'condo' ? [28, 38, 62, 95][Math.min(beds, 3)] + between(-4, 12) : type === 'land' ? null : between(120, 420);
    const land = ['house', 'villa', 'townhouse'].includes(type) ? between(200, 900) : type === 'land' ? between(800, 6400) : null;
    const ppsqm = type === 'condo' ? between(75, 160) * 1000 : 0;
    let sale = type === 'condo' ? Math.round(size * ppsqm / 10000) * 10000 : type === 'land' ? Math.round(land * between(9, 30) * 1000 / 100000) * 100000 : Math.round(between(45, 260) * 100000 / 10) * 10;
    let rent = type === 'condo' ? Math.round(sale * between(55, 80) / 1000 / 12 / 500) * 500 : Math.round(between(35, 180) * 1000 / 1000) * 1000;
    if (deal === 'rent') sale = null;
    if (deal === 'sale') rent = null;
    const priceOld = sale && i % 8 === 3 ? Math.round(sale * 1.12 / 10000) * 10000 : null;
    const [alat, alng] = areaGeo[areaSlug];
    const projName = proj ? proj.name : '';
    const bedEn = beds === 0 ? 'Studio' : `${beds}BR`;
    const bedRu = beds === 0 ? 'Студия' : `${beds}-спальн.`;
    const tEn = { condo: `${bedEn} condo${views[i % views.length] === 'sea' ? ' with sea view' : ''} in ${projName}`, house: `${bedEn} house with garden, ${areas.find(a => a[0] === areaSlug)[1]}`, villa: `${bedEn} pool villa${proj ? ' in ' + projName : ''}`, townhouse: `${bedEn} townhouse near Sukhumvit`, land: `${(land / 1600).toFixed(1)} rai land plot, ${areas.find(a => a[0] === areaSlug)[1]}` }[type];
    const tRu = { condo: `${bedRu} кондо${views[i % views.length] === 'sea' ? ' с видом на море' : ''} в ${projName}`, house: `${bedRu} дом с садом, ${areas.find(a => a[0] === areaSlug)[2]}`, villa: `${bedRu} вилла с бассейном${proj ? ' в ' + projName : ''}`, townhouse: `${bedRu} таунхаус у Сукхумвит`, land: `Участок ${(land / 1600).toFixed(1)} рай, ${areas.find(a => a[0] === areaSlug)[2]}` }[type];
    const ref = `GW-${({ condo: 'C', house: 'H', villa: 'V', townhouse: 'T', land: 'L' })[type]}${1000 + i}`;
    const created = new Date(Date.now() - (N - i) * 86400000 * 1.7).toISOString();
    const status = i % 17 === 0 ? 'reserved' : i % 23 === 0 ? 'sold' : i === 61 ? 'draft' : 'published';
    const id = ins.run({
      ref, slug: slugify(`${tEn} ${ref}`), deal, type, status, title_en: tEn, title_ru: tRu,
      description_en: `Demo listing. ${tEn}. ${size ? `Living area ${size} m². ` : ''}${type === 'condo' ? `High floor, ${views[i % views.length]} view, fully furnished and ready to move in. Walking distance to the beach, shops and restaurants.` : 'Quiet location, covered parking, close to international schools and Sukhumvit Road.'}\n\nOwnership: ${type === 'condo' ? 'foreign freehold quota' : 'company / leasehold'}. Transfer fees split 50/50.\n\nContact us to arrange a viewing or a video tour.`,
      description_ru: `Демо-объект. ${tRu}. ${size ? `Площадь ${size} м². ` : ''}${type === 'condo' ? 'Высокий этаж, полностью меблирован, можно заезжать. Пешком до пляжа, магазинов и ресторанов.' : 'Тихое место, крытая парковка, рядом международные школы и Сукхумвит.'}\n\nСвяжитесь с нами, чтобы записаться на просмотр или видеотур.`,
      price_sale: sale, price_rent: rent, price_old: priceOld,
      bedrooms: beds, bathrooms: type === 'land' ? 0 : Math.max(1, beds - (beds > 2 ? 1 : 0)),
      area_sqm: size, land_sqm: land,
      floor: type === 'condo' ? between(3, 38) : null, floors_total: type === 'condo' ? 40 : (type === 'land' ? null : 2),
      ownership: type === 'condo' ? (i % 5 === 1 ? 'thai' : 'foreign') : type === 'land' ? 'thai' : pick(['company', 'leasehold', 'thai']),
      view: type === 'land' ? 'mountain' : type === 'condo' ? views[i % views.length] : pick(['pool', 'garden']),
      furnished: pick(['full', 'full', 'partial', 'none']), pet_friendly: i % 3 === 0 ? 1 : 0,
      amenities: JSON.stringify(type === 'condo' ? ['pool', 'gym', 'security', 'parking', 'balcony', 'kitchen'].filter(() => rnd() > .2) : type === 'land' ? [] : ['private_pool', 'garden', 'parking', 'kitchen', 'maid'].filter(() => rnd() > .3)),
      area_id: areaId[areaSlug], project_id: proj ? proj.id : null, agent_id: agentIds[i % agentIds.length],
      lat: alat + (rnd() - .5) * .018, lng: alng + (rnd() - .5) * .012,
      featured: i % 6 === 1 ? 1 : 0, hot: i % 10 === 2 ? 1 : 0, exclusive: i % 11 === 4 ? 1 : 0,
      rental_yield: sale && rent ? Math.round(rent * 12 / sale * 1000) / 10 : (type === 'condo' && sale ? between(50, 85) / 10 : null),
      views: between(5, 400), created_at: created, published_at: status === 'draft' ? null : created,
      video_url: i % 5 === 0 ? 'https://www.youtube.com/' : null,
    }).lastInsertRowid;
    const ext = type === 'condo' ? imgs.tower : type === 'land' ? imgs.land : imgs.villa;
    const files = [ext[i % ext.length]];
    if (type !== 'land') for (let k = 0; k < between(3, 7); k++) files.push(imgs.interior[(i + k * 3) % imgs.interior.length]);
    else files.push(imgs.land[(i + 1) % imgs.land.length]);
    files.forEach((f, k) => insPh.run(id, f, k));
  }

  // ---------- a few demo leads ----------
  const firstListing = db.prepare(`SELECT id FROM listings WHERE status='published' LIMIT 1`).get().id;
  const leads = [
    ['viewing', 'John Smith', '+44 7700 900123', 'WhatsApp', 'I would like to view this unit next week', firstListing, 'google', 'cpc', 'pattaya_condo_search', 'Cj0KCQ-demo'],
    ['request', 'Ирина', '+7 916 000 00 00', 'Telegram', 'Ищу 1-спальную у моря до 4 млн', null, 'facebook', 'paid', 'ru_lookalike', null],
    ['valuation', 'Somchai', '+66 81 000 0000', 'LINE', 'Riviera Jomtien 2BR, 66 m², want to sell', null, null, null, null, null],
  ];
  for (const l of leads) db.prepare(`INSERT INTO leads (kind,name,phone,messenger,message,listing_id,utm_source,utm_medium,utm_campaign,gclid,lang,page_url) VALUES (?,?,?,?,?,?,?,?,?,?,'en','/')`).run(...l);

  console.log(`Seeded: ${areas.length} areas, ${projects.length} projects, ${N} listings, ${team.length} users.`);
  console.log('Admin login: admin@goodwin.local / ' + (process.env.ADMIN_PASSWORD || 'goodwin2026'));
})();
