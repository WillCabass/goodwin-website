// Ad spend per day and channel → CPL and ROI on the dashboard.
//
// Sources:
//   • Meta Ads: Marketing API insights of the chosen ad account. Uses the Facebook account connected in
//     Admin → Analytics → Meta (scope ads_management already allows reading insights).
//   • Google Ads: Google Ads API v26 (googleAds:search). Needs the Google account from Admin → Analytics,
//     reconnected once after this update (adds the "Google Ads" permission), a developer token from
//     Google Ads → Tools → API Center and the customer id (123-456-7890).
//   • Manual: any channel, any period (TikTok, Yandex Direct, portals, a banner) — Dashboard → Ad spend.
// Amounts are stored in the account currency and in THB (converted with the site's currency rates).
const { db, getSettings, setSetting } = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS ad_spend (
  day TEXT NOT NULL, channel TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'manual',  -- api | manual
  amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'THB', amount_thb REAL NOT NULL DEFAULT 0,
  clicks INTEGER, impressions INTEGER, note TEXT,
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (day, channel, source)
)`);

const GRAPH = 'https://graph.facebook.com/v26.0';
const GADS = 'https://googleads.googleapis.com/v26';
const API_CHANNELS = { meta_ads: 'Meta Ads (Facebook, Instagram)', google_ads: 'Google Ads' };

function readJson(key) { try { return JSON.parse(getSettings()[key] || '{}'); } catch { return {}; } }
const config = () => readJson('adspend_config');
const saveConfig = patch => setSetting('adspend_config', JSON.stringify({ ...config(), ...patch }));

// 1 unit of `cur` in THB (site rates are "1 THB = x CUR")
function toThb(amount, cur) {
  cur = String(cur || 'THB').toUpperCase();
  if (cur === 'THB') return amount;
  const r = require('./fx').rates()[cur];
  return r > 0 ? amount / r : amount;
}
const ymd = d => d.toISOString().slice(0, 10);

function put(day, channel, source, amount, currency, extra = {}) {
  db.prepare(`INSERT INTO ad_spend (day, channel, source, amount, currency, amount_thb, clicks, impressions, note, updated_at)
    VALUES (@day,@channel,@source,@amount,@currency,@thb,@clicks,@impressions,@note,datetime('now'))
    ON CONFLICT(day, channel, source) DO UPDATE SET amount=@amount, currency=@currency, amount_thb=@thb, clicks=@clicks, impressions=@impressions, note=@note, updated_at=datetime('now')`)
    .run({ day, channel, source, amount, currency, thb: Math.round(toThb(amount, currency) * 100) / 100, clicks: extra.clicks ?? null, impressions: extra.impressions ?? null, note: extra.note ?? null });
}

// Manual entry: a total for a period is spread evenly over its days (so weekly CPL stays honest)
function addManual({ channel, from, to, amount, currency = 'THB', note = '' }) {
  const a = Number(String(amount).replace(/[^\d.]/g, ''));
  if (!channel || !(a > 0)) throw new Error('Choose a channel and enter the amount');
  const d1 = new Date(from + 'T00:00:00Z'), d2 = new Date((to || from) + 'T00:00:00Z');
  if (isNaN(d1) || isNaN(d2) || d2 < d1) throw new Error('Check the dates');
  const days = Math.round((d2 - d1) / 864e5) + 1;
  if (days > 366) throw new Error('Period is longer than a year');
  const per = a / days;
  db.transaction(() => { for (let i = 0; i < days; i++) put(ymd(new Date(d1.getTime() + i * 864e5)), channel, 'manual', per, currency, { note }); })();
  return days;
}
function clearManual(channel, from, to) {
  return db.prepare(`DELETE FROM ad_spend WHERE source='manual' AND channel=? AND day BETWEEN ? AND ?`).run(channel, from, to || from).changes;
}

// ---------- Meta ----------
async function jfetch(url, opts = {}, label = 'API') {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  if (!r.ok) {
    const e = Array.isArray(j) ? j[0]?.error : j.error;
    const detail = e?.details?.[0]?.errors?.[0]?.message;
    throw new Error(`${label}: ${detail || e?.message || e?.error_user_msg || r.status}`);
  }
  return j;
}
const metaToken = () => require('./analytics').secrets().meta_user_token;
async function metaAccounts() {
  const t = metaToken();
  if (!t) throw new Error('Connect Facebook first: Admin → Analytics → Meta');
  const j = await jfetch(`${GRAPH}/me/adaccounts?fields=name,account_id,currency,account_status&limit=200&access_token=${encodeURIComponent(t)}`, {}, 'Meta');
  return (j.data || []).map(a => ({ id: a.account_id, name: a.name, currency: a.currency, active: a.account_status === 1 }));
}
async function syncMeta(days = 30) {
  const c = config(), t = metaToken();
  if (!t || !c.meta_account_id) return { skipped: true };
  const since = ymd(new Date(Date.now() - (days - 1) * 864e5)), until = ymd(new Date());
  let url = `${GRAPH}/act_${encodeURIComponent(c.meta_account_id)}/insights?` + new URLSearchParams({
    fields: 'spend,clicks,impressions,account_currency', time_increment: '1', level: 'account',
    time_range: JSON.stringify({ since, until }), limit: '100', access_token: t });
  let n = 0;
  while (url) {
    const j = await jfetch(url, {}, 'Meta Ads');
    for (const r of j.data || []) { put(r.date_start, 'meta_ads', 'api', Number(r.spend) || 0, r.account_currency || c.meta_currency || 'USD', { clicks: +r.clicks || 0, impressions: +r.impressions || 0 }); n++; }
    url = j.paging && j.paging.next;
  }
  return { rows: n };
}

// ---------- Google Ads ----------
const gadsId = v => String(v || '').replace(/\D/g, '');
async function gadsCall(path, body) {
  const c = config();
  const token = await require('./analytics').googleToken();
  const headers = { Authorization: `Bearer ${token}`, 'developer-token': (c.gads_dev_token || '').trim(), 'Content-Type': 'application/json' };
  if (gadsId(c.gads_login_customer_id)) headers['login-customer-id'] = gadsId(c.gads_login_customer_id);
  return jfetch(`${GADS}/${path}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined }, 'Google Ads');
}
async function syncGoogle(days = 30) {
  const c = config();
  const cid = gadsId(c.gads_customer_id);
  if (!cid || !c.gads_dev_token) return { skipped: true };
  const since = ymd(new Date(Date.now() - (days - 1) * 864e5)), until = ymd(new Date());
  const q = `SELECT segments.date, customer.currency_code, metrics.cost_micros, metrics.clicks, metrics.impressions FROM customer WHERE segments.date BETWEEN '${since}' AND '${until}'`;
  let n = 0, pageToken;
  do {
    const j = await gadsCall(`customers/${cid}/googleAds:search`, { query: q, ...(pageToken ? { pageToken } : {}) });
    for (const r of j.results || []) {
      put(r.segments.date, 'google_ads', 'api', (Number(r.metrics.costMicros) || 0) / 1e6, r.customer.currencyCode || 'THB', { clicks: +r.metrics.clicks || 0, impressions: +r.metrics.impressions || 0 });
      n++;
    }
    pageToken = j.nextPageToken;
  } while (pageToken);
  return { rows: n };
}

async function sync() {
  const out = {};
  for (const [k, fn] of [['meta_ads', syncMeta], ['google_ads', syncGoogle]]) {
    try { out[k] = await fn(); } catch (e) { out[k] = { error: e.message }; }
  }
  const st = { at: new Date().toISOString(), result: out };
  setSetting('adspend_last_sync', JSON.stringify(st));
  return out;
}
function lastSync() { return readJson('adspend_last_sync'); }
function status() {
  const c = config(), a = require('./analytics').secrets();
  return {
    meta: { connected: !!a.meta_user_token, account: c.meta_account_id ? `${c.meta_account_name || ''} (${c.meta_account_id})` : '', ready: !!(a.meta_user_token && c.meta_account_id) },
    google: { connected: !!a.google_refresh_token, customer: c.gads_customer_id || '', devToken: !!c.gads_dev_token, ready: !!(a.google_refresh_token && gadsId(c.gads_customer_id) && c.gads_dev_token) },
    last: lastSync(),
  };
}

// totals per channel for the last `days` (THB)
function byChannel(days = 30, offset = 0) {
  return db.prepare(`SELECT channel, SUM(amount_thb) thb, SUM(clicks) clicks FROM ad_spend
    WHERE day > date('now', @a) AND day <= date('now', @b) GROUP BY channel`).all({ a: `-${days + offset} days`, b: `-${offset} days` });
}

// totals per channel between two days (inclusive, 'YYYY-MM-DD')
function byRange(fromDay, toDay) {
  return db.prepare(`SELECT channel, SUM(amount_thb) thb, SUM(clicks) clicks FROM ad_spend WHERE day >= ? AND day <= ? GROUP BY channel`).all(fromDay, toDay);
}

function start() {
  // every 6 hours (Meta and Google update yesterday's numbers during the morning)
  const tick = () => { const s = status(); if (s.meta.ready || s.google.ready) sync().catch(e => console.error('adspend:', e.message)); };
  setTimeout(tick, 90e3).unref();
  setInterval(tick, 6 * 3600e3).unref();
}

module.exports = { API_CHANNELS, config, saveConfig, addManual, clearManual, metaAccounts, sync, syncMeta, syncGoogle, status, byChannel, byRange, start, toThb };
