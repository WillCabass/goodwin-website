// "Describe what you need" search box: free text → search filters → /buy?… or /rent?… URL.
// With a Claude key (Admin → AI) the model reads the request; without it a rule parser handles the
// common cases in English and Russian ("2 bed condo in Jomtien under 5M sea view", "вилла с бассейном до 20 млн").
const { db, getSettings } = require('../db');
const { DICT } = require('../i18n');

const TYPES = Object.keys(DICT.type), VIEWS = Object.keys(DICT.view);
const lower = s => String(s || '').toLowerCase();

function areas() { return db.prepare('SELECT slug, name_en, name_ru FROM areas ORDER BY sort, name_en').all(); }
function projects() { return db.prepare(`SELECT p.slug, p.name FROM projects p WHERE EXISTS (SELECT 1 FROM listings l WHERE l.project_id=p.id AND l.status='published') ORDER BY p.name LIMIT 400`).all(); }

// ---------- rules ----------
function num(s, unit) {
  let n = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  if (!n) return null;
  const u = lower(unit);
  if (/^(m|mm|mln|million|млн|миллион)/.test(u)) n *= 1e6;
  else if (/^(k|тыс|к)/.test(u)) n *= 1e3;
  else if (n < 1000) n *= 1e6; // "under 5" for a sale means 5M
  return Math.round(n);
}
// Values picked in the home search form next to the text (deal, type, area, budget). The text wins where both say something.
function base(b) {
  const o = {}; if (!b || typeof b !== 'object') return o;
  if (b.deal === 'rent') o.deal = 'rent';
  if (TYPES.includes(b.type)) o.type = b.type;
  if (b.area && areas().some(a => a.slug === b.area)) o.area = b.area;
  if (Number(b.pmax) > 0) o.pmax = Math.round(Number(b.pmax));
  return o;
}
function rules(q, picked = {}) {
  const t = lower(q), f = picked.deal === 'rent' && !/\b(buy|purchase|for sale)\b|купить|куплю|покупк|продаж/.test(t) ? { deal: 'rent' } : { deal: 'sale' };
  if (/\b(rent|rental|lease|per month|monthly)\b|аренд|снять|сним|в месяц|помесячн/.test(t)) f.deal = 'rent';
  const typeRx = [['condo', /condo|apartment|flat|кондо|квартир|апартамент/], ['villa', /villa|вилл/], ['townhouse', /town ?house|таунхаус/], ['house', /\bhouse|\bhome\b|(?:^|[^а-яё])дом/], ['land', /\bland\b|plot|земл|участ/], ['commercial', /commercial|shop|office|коммерч|магазин|офис/]];
  for (const [k, rx] of typeRx) if (rx.test(t)) { f.type = k; break; }
  const b = t.match(/(\d)\s*(?:-|\s)?\s*(?:br\b|bed|bdr|bedroom|спал|комнат|-комн|к\b)/) || t.match(/(?:одн|one)\w*[\s-]*(?:спал|bed|комнат)/) && ['', '1'] || t.match(/(?:двух|two)\w*[\s-]*(?:спал|bed|комнат)/) && ['', '2'] || t.match(/(?:тр[её]х|three)\w*[\s-]*(?:спал|bed|комнат)/) && ['', '3'];
  if (b) f.beds = b[1];
  else if (/studio|студи/.test(t)) f.beds = '0';
  const usd = /\$|usd|dollar|доллар/.test(t), rate = Number(getSettings().rate_USD) || 0;
  const conv = n => (usd && rate ? Math.round(n / rate) : n);
  const max = t.match(/(?:under|below|up to|max(?:imum)?|less than|до|не дороже|не более|максимум)\s*[฿$]?\s*([\d.,\s]+?)\s*(mln|million|млн|m\b|k\b|тыс|к\b)?(?=\D|$)/);
  if (max) { const n = num(max[1], max[2] || (f.deal === 'rent' ? 'k?' : '')); if (n) f.pmax = conv(f.deal === 'rent' && n >= 1e6 && !/m|млн/.test(max[2] || '') ? n / 1e3 : n); }
  const min = t.match(/(?:from|over|above|more than|от|дороже|минимум)\s*[฿$]?\s*([\d.,\s]+?)\s*(mln|million|млн|m\b|k\b|тыс|к\b)?(?=\D|$)/);
  if (min) { const n = num(min[1], min[2] || ''); if (n) f.pmin = conv(n); }
  if (/sea ?view|ocean view|вид на море|видом на море|морем/.test(t)) f.view = 'sea';
  else if (/city view|вид на город/.test(t)) f.view = 'city';
  else if (/mountain|вид на горы/.test(t)) f.view = 'mountain';
  if (/\bpets?\b|pet[- ]friendly|животн|собак|кошк/.test(t)) f.pet = '1';
  if (/foreign (?:quota|name|freehold)|иностранн\w* квот|на иностранца/.test(t)) f.ownership = 'foreign';
  for (const a of areas().sort((x, y) => y.slug.length - x.slug.length)) { // longest first: "na jomtien" before "jomtien"
    // Russian "на Джомтьене" usually means "in Jomtien", so a Russian name that starts with "на " needs the hyphen form
    const ru = lower(a.name_ru), ruNames = /^на /.test(ru) ? [ru.replace(/^на /, 'на-')] : [ru];
    const names = [a.slug.replace(/-/g, ' '), a.slug, lower(a.name_en), ...ruNames].filter(Boolean);
    if (names.some(n => t.includes(n) || (n.length > 6 && t.includes(n.slice(0, n.length - 2))))) { f.area = a.slug; break; }
  }
  for (const p of projects()) if (p.name.length > 3 && t.includes(lower(p.name))) { f.project = p.slug; break; }
  return f;
}

// ---------- Claude ----------
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['deal', 'type', 'area', 'beds', 'price_min_thb', 'price_max_thb', 'view', 'pet', 'foreign_quota', 'project'],
  properties: {
    deal: { type: 'string', enum: ['sale', 'rent'] },
    type: { type: 'string', enum: ['', ...TYPES] },
    area: { type: 'string', description: 'area slug from the list or empty' },
    beds: { type: 'string', description: 'number of bedrooms 0-4 (4 = 4+), empty if not said' },
    price_min_thb: { type: 'integer', description: '0 if not said' },
    price_max_thb: { type: 'integer', description: '0 if not said' },
    view: { type: 'string', enum: ['', ...VIEWS] },
    pet: { type: 'boolean' },
    foreign_quota: { type: 'boolean' },
    project: { type: 'string', description: 'project slug from the list or empty' },
  },
};
async function viaClaude(q, lang, picked = {}) {
  const ai = require('./ai');
  if (!ai.enabled()) return null;
  const s = getSettings();
  const prompt = `A visitor of a Pattaya real estate website typed this search request (language: ${lang}):
"""${String(q).slice(0, 300)}"""

Turn it into search filters. Prices are in Thai baht (THB); convert other currencies with 1 USD = ${s.rate_USD ? (1 / Number(s.rate_USD)).toFixed(1) : '33'} THB, 1 EUR = ${s.rate_EUR ? (1 / Number(s.rate_EUR)).toFixed(1) : '36'} THB, 1 RUB = ${s.rate_RUB ? (1 / Number(s.rate_RUB)).toFixed(3) : '0.4'} THB. "5M" or "5 млн" means 5,000,000. For rent the price is per month.
${picked.deal === 'rent' ? 'They opened the Rent tab: deal is "rent" unless they clearly want to buy.' : 'deal is "rent" only if they want to rent; otherwise "sale".'} Leave a field empty / 0 / false if the request does not say it. Never guess an area or a project that is not clearly named.
Areas (slug: names): ${areas().map(a => `${a.slug}: ${a.name_en} / ${a.name_ru || ''}`).join('; ')}
Projects (slug: name): ${projects().map(p => `${p.slug}: ${p.name}`).join('; ')}`;
  const r = await ai.ask(prompt, SCHEMA, { maxTokens: 400, system: 'You convert real estate search requests into structured filters. Answer only with the JSON object.' });
  const f = { deal: r.deal === 'rent' ? 'rent' : 'sale' };
  if (TYPES.includes(r.type)) f.type = r.type;
  if (areas().some(a => a.slug === r.area)) f.area = r.area;
  if (/^[0-4]$/.test(String(r.beds))) f.beds = String(r.beds);
  if (r.price_min_thb > 0) f.pmin = r.price_min_thb;
  if (r.price_max_thb > 0) f.pmax = r.price_max_thb;
  if (VIEWS.includes(r.view)) f.view = r.view;
  if (r.pet) f.pet = '1';
  if (r.foreign_quota) f.ownership = 'foreign';
  if (r.project && projects().some(p => p.slug === r.project)) f.project = r.project;
  return f;
}

function toUrl(f, lang) {
  const base = (lang && lang !== 'en' ? '/' + lang : '') + (f.deal === 'rent' ? '/rent' : '/buy');
  const path = base + (f.type ? '/' + f.type : '') + (f.area ? '/' + f.area : '');
  const qs = new URLSearchParams();
  for (const k of ['beds', 'pmin', 'pmax', 'view', 'pet', 'ownership', 'project']) if (f[k] !== undefined && f[k] !== '') qs.set(k, f[k]);
  return path + (qs.toString() ? '?' + qs : '');
}

async function parse(q, lang = 'en', picked = {}) {
  q = String(q || '').trim().slice(0, 300);
  if (!q) return { url: toUrl(picked, lang), filters: picked, how: 'empty' };
  let f = null, how = 'rules';
  try { f = await viaClaude(q, lang, picked); if (f) how = 'ai'; } catch (e) { console.warn('[ai-search] ' + e.message); }
  if (!f) f = rules(q, picked);
  const { pmax, ...rest } = picked;
  f = { ...rest, ...(pmax && !(f.pmin >= pmax) && (picked.deal || 'sale') === f.deal ? { pmax } : {}), ...f };
  return { url: toUrl(f, lang), filters: f, how };
}

module.exports = { parse, rules, toUrl, base };
