const { CURRENCIES } = require('../i18n');

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Price in THB -> formatted string in selected currency.
function money(thb, cur, settings, opts = {}) {
  if (thb == null || thb === '') return '';
  let v = Number(thb);
  if (cur && cur !== 'THB') v = v * Number(settings['rate_' + cur] || 1);
  const sym = CURRENCIES[cur] || '฿';
  let s;
  if (opts.short && v >= 1e6) s = (Math.round(v / 1e5) / 10).toLocaleString('en-US') + 'M';
  else if (opts.short && v >= 1e4) s = Math.round(v / 1e3).toLocaleString('en-US') + 'K';
  else s = Math.round(v).toLocaleString('en-US');
  return sym + s;
}

function toInt(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseInt(String(v).replace(/[^\d-]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
}
function toFloat(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function arr(v) {
  if (v == null || v === '') return [];
  return Array.isArray(v) ? v : [v];
}
function json(v, fallback = []) {
  try { return JSON.parse(v); } catch { return fallback; }
}

module.exports = { slugify, esc, money, toInt, toFloat, arr, json };
