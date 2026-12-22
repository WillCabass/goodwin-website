// Finds listings whose description contradicts the fields of the card: another price or another ownership type.
// Admin → Dashboard → Catalogue quality → "Text contradicts the card". Pure text rules, no AI.
// conflicts(l) → [{ field: 'price_sale' | 'price_rent' | 'ownership', card, text }]
const { db } = require('../db');

const NUM = String.raw`\d{1,3}(?:[ \u00a0,.]\d{3})+(?!\d)|\d+(?:[.,]\d+)?`;
const MLN = String.raw`(?:\s?(million|mln|mio|m(?![²2a-z])|млн))?`;
const CUR = String.raw`(?:thb|baht|฿|бат(?:ов|а)?)`;
const PRICE = new RegExp(`(?:${CUR}\\s?(${NUM})${MLN})|(?:(?<![\\d.,])(${NUM})${MLN}\\s?${CUR})`, 'gi');
// numbers in baht that are not the price of the unit
const NOT_PRICE = /(per|\/|за)\s*(sq|m²|m2|кв|unit|year|night|day|week|ноч|сут|год)|maintenance|common (area )?fee|\bcam\b|sinking|transfer|deposit|booking|reserv|discount|reduced from|was |previous|original|before|market (price|value)|down ?payment|instal|furniture|renovat|electric|water|internet|income|yield|return|депозит|брон|скидк|обслуж|взнос|доход|раньше|прежн/i;
const MONTH = /^\W{0,4}(per|a|\/|each|в)\s*(calendar )?(month|mo\b|мес)|^\W{0,4}monthly/i;

function toNumber(s, mln) {
  const grouped = /^\d{1,3}([ \u00a0,.]\d{3})+$/.test(s);
  const v = grouped ? Number(s.replace(/[ \u00a0,.]/g, '')) : Number(s.replace(',', '.'));
  return mln ? v * 1e6 : v;
}
function pricesIn(text) {
  const sale = [], rent = [];
  for (const m of String(text || '').matchAll(PRICE)) {
    const v = toNumber(m[1] || m[3], m[2] || m[4]);
    const before = text.slice(Math.max(0, m.index - 45), m.index).split(/[\n.;]\s/).pop(), after = text.slice(m.index + m[0].length, m.index + m[0].length + 24);
    if (MONTH.test(after)) { if (v >= 3000 && v < 2e6 && !/maintenance|common|deposit|income|electric|water|обслуж|депозит/i.test(before)) rent.push(v); continue; }
    if (NOT_PRICE.test(before) || NOT_PRICE.test(after)) continue;
    if (v >= 400000) sale.push(v);
  }
  return { sale, rent };
}

const OWN = [
  ['company', /\b(thai )?company (name|quota|ownership|owned)\b|registered (in|under) (a |the )?(thai )?company\b|на (тайск\S+ )?компани/i],
  ['thai', /\bthai (name|quota|ownership|freehold)\b|тайск\S+ квот/i],
  ['foreign', /\bforeign(er)?('s)? (name|quota|ownership|freehold)\b|иностранн\S+ квот/i],
  ['leasehold', /\bleasehold\b|лизхолд/i],
];
function ownershipIn(text) { return OWN.filter(([, re]) => re.test(text || '')).map(([k]) => k); }

const near = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.02; // "9.35 million" for 9,349,000 is fine
const closest = (list, v) => list.slice().sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0];

function conflicts(l) {
  const out = [];
  for (const text of [l.description_en, l.description_ru]) {
    if (!text) continue;
    const p = pricesIn(text), add = c => { if (!out.some(o => o.field === c.field)) out.push(c); };
    if (l.deal !== 'rent' && l.price_sale && p.sale.length && !p.sale.some(v => near(v, l.price_sale))) add({ field: 'price_sale', card: l.price_sale, text: closest(p.sale, l.price_sale) });
    if (l.deal !== 'sale' && l.price_rent && p.rent.length && !p.rent.some(v => near(v, l.price_rent))) add({ field: 'price_rent', card: l.price_rent, text: closest(p.rent, l.price_rent) });
    const own = ownershipIn(text);
    if (l.ownership && own.length && !own.includes(l.ownership)) add({ field: 'ownership', card: l.ownership, text: own[0] });
  }
  return out;
}

// SQL: has_conflict(deal, price_sale, price_rent, ownership, description_en, description_ru) → 0 / 1
db.function('has_conflict', { deterministic: true }, (deal, price_sale, price_rent, ownership, description_en, description_ru) =>
  (conflicts({ deal, price_sale, price_rent, ownership, description_en, description_ru }).length ? 1 : 0));
const SQL = 'has_conflict(l.deal, l.price_sale, l.price_rent, l.ownership, l.description_en, l.description_ru) = 1';

module.exports = { conflicts, pricesIn, ownershipIn, SQL };
