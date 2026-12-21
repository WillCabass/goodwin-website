// Currency rates for the price switcher, the currency converter and the calculators.
// Rates are "1 THB = x CUR" (same as the rate_USD… settings in Admin → Settings).
// With fx_auto = 1 (default) they are refreshed once a day from open.er-api.com (free, no key).
// Admin → Buyer tools → PDF & calculators shows the rates and can switch auto-update off.
const { db, getSettings, setSetting } = require('../db');
const { CURRENCIES } = require('../i18n');

// Converter list: site currencies first, then other currencies buyers in Pattaya often use.
const EXTRA = { GBP: '£', AUD: 'A$', SGD: 'S$', HKD: 'HK$', JPY: '¥', KRW: '₩', INR: '₹', KZT: '₸', AED: 'AED ', CHF: 'CHF ', SEK: 'kr ', NOK: 'kr ', ILS: '₪' };
const ALL = { ...CURRENCIES, ...EXTRA };
const FALLBACK = { USD: 0.0295, EUR: 0.0272, RUB: 2.65, CNY: 0.214, GBP: 0.0232, AUD: 0.045, SGD: 0.0396, HKD: 0.23, JPY: 4.45, KRW: 41, INR: 2.5, KZT: 15, AED: 0.108, CHF: 0.026, SEK: 0.31, NOK: 0.32, ILS: 0.107 };

for (const [k, v] of Object.entries({ fx_auto: '1', fx_rates: '', fx_updated_at: '' }))
  db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)').run(k, v);

function rates(s = getSettings()) {
  let extra = {};
  try { extra = JSON.parse(s.fx_rates || '{}'); } catch {}
  const out = { THB: 1 };
  for (const c of Object.keys(ALL)) {
    if (c === 'THB') continue;
    const manual = Number(s['rate_' + c]);
    out[c] = manual > 0 ? manual : Number(extra[c]) > 0 ? Number(extra[c]) : FALLBACK[c];
  }
  return out;
}

async function refresh() {
  const r = await fetch('https://open.er-api.com/v6/latest/THB', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('Rates service answered ' + r.status);
  const j = await r.json();
  if (j.result !== 'success' || !j.rates) throw new Error('Rates service error');
  const keep = {};
  for (const c of Object.keys(ALL)) if (c !== 'THB' && j.rates[c]) keep[c] = j.rates[c];
  setSetting('fx_rates', JSON.stringify(keep));
  // the site's price switcher uses rate_<CUR>: keep them current too
  for (const c of Object.keys(CURRENCIES)) if (c !== 'THB' && keep[c]) setSetting('rate_' + c, String(+keep[c].toPrecision(4)));
  setSetting('fx_updated_at', new Date().toISOString());
  return keep;
}

function start() {
  const tick = () => {
    const s = getSettings();
    if (s.fx_auto !== '1') return;
    if (s.fx_updated_at && Date.now() - Date.parse(s.fx_updated_at) < 20 * 3600 * 1000) return;
    refresh().catch(e => console.warn('[fx] ' + e.message));
  };
  setTimeout(tick, 15000);
  setInterval(tick, 3600 * 1000).unref();
}

module.exports = { rates, refresh, start, ALL };
