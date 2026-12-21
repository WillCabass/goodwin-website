// Saved searches: a buyer saves the current search and gets new matching listings
// by email, Telegram or LINE. Admin → Buyer tools shows subscriptions and channel settings.
//
// Flow:  search page → "Get new listings" → POST /api/alerts
//   email    → confirmation email with a link (/alerts/confirm/<token>) → active
//   telegram → https://t.me/<bot>?start=<token> → our webhook gets "/start <token>" → active
//   line     → user sends "ALERT-<code>" to the LINE OA → our webhook links the user → active
// A lead (kind "saved_search") is created when a subscription becomes active and is forwarded to Kommo/Telegram.
// Every 15 minutes new published listings that match are sent (instant) or once a day (daily).
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');
const { search, buildWhere, BASE } = require('./search');
const { DICT, loc, d } = require('../i18n');
const { money, esc } = require('./util');
const { src } = require('./images');

db.exec(`
CREATE TABLE IF NOT EXISTS saved_searches (
  id INTEGER PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  code TEXT,                                    -- short code for LINE linking
  channel TEXT NOT NULL,                        -- email | telegram | line
  status TEXT NOT NULL DEFAULT 'pending',       -- pending | active | paused | unsubscribed
  frequency TEXT NOT NULL DEFAULT 'instant',    -- instant | daily
  name TEXT, email TEXT, tg_chat_id TEXT, tg_username TEXT, line_user_id TEXT,
  lang TEXT DEFAULT 'en', cur TEXT DEFAULT 'THB',
  filters TEXT NOT NULL DEFAULT '{}', label TEXT, url TEXT, base_url TEXT,
  lead_id INTEGER, sent_count INTEGER DEFAULT 0,
  last_checked_at TEXT, last_sent_at TEXT, confirmed_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_saved_searches_status ON saved_searches(status, channel);
CREATE TABLE IF NOT EXISTS saved_search_sent (
  search_id INTEGER NOT NULL REFERENCES saved_searches(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL,
  sent_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (search_id, listing_id)
);
`);
for (const [k, v] of Object.entries({
  smtp_host: '', smtp_port: '587', smtp_user: '', smtp_pass: '', smtp_from: '',
  alerts_tg_token: '', alerts_tg_username: '', alerts_tg_secret: '', alerts_tg_ready: '0',
  alerts_line_token: '', alerts_line_secret: '', alerts_line_id: '', newsletter_on: '1',
})) db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)').run(k, v);

const FILTER_KEYS = ['deal', 'type', 'area', 'pmin', 'pmax', 'beds', 'ownership', 'view', 'smin', 'pet', 'q', 'collection', 'project', 'poly', 'watch', 'watch_price'];
// watch = one listing id: "Tell me when the price drops" (Zillow / Rightmove style). watch_price = last price we told the buyer about.
const tgToken = s => s.alerts_tg_token || s.telegram_bot_token;

// ---------- Channels available on the site ----------
function channels(s = getSettings()) {
  return {
    email: !!(s.smtp_host && s.smtp_from),
    telegram: !!(tgToken(s) && s.alerts_tg_ready === '1' && s.alerts_tg_username),
    line: !!(s.alerts_line_token && s.alerts_line_secret && s.alerts_line_id),
  };
}

// ---------- Filters from a search page URL ----------
// pathname like /ru/buy/condo/jomtien or /collections/sea-view, query string from the page
function filtersFromUrl(pathname, qs) {
  const segs = String(pathname || '').split('?')[0].split('/').filter(Boolean);
  if (segs[0] === 'ru') segs.shift();
  const f = {};
  const q = new URLSearchParams(String(qs || '').replace(/^\?/, ''));
  if (segs[0] === 'property' && segs[1] && q.get('watch')) {
    const l = db.prepare('SELECT id, deal, price_sale, price_rent FROM listings WHERE slug=?').get(segs[1]);
    if (l) return { watch: l.id, watch_price: (l.deal === 'rent' ? l.price_rent : l.price_sale || l.price_rent) || 0, deal: l.deal === 'rent' ? 'rent' : 'sale' };
  }
  for (const k of FILTER_KEYS.filter(k => k !== 'watch' && k !== 'watch_price')) {
    const all = q.getAll(k).map(v => String(v).slice(0, 60)).filter(Boolean);
    if (all.length) f[k] = ['type', 'area', 'beds', 'ownership', 'view'].includes(k) ? all : all[0];
  }
  if (segs[0] === 'buy' || segs[0] === 'rent') {
    f.deal = segs[0] === 'rent' ? 'rent' : 'sale';
    const areas = new Set(db.prepare('SELECT slug FROM areas').all().map(r => r.slug));
    for (const s of segs.slice(1)) {
      if (DICT.type[s]) f.type = [s];
      else if (areas.has(s)) f.area = [s];
    }
  } else if (segs[0] === 'collections' && DICT.collections[segs[1]]) {
    f.collection = segs[1];
    if (['high-yield', 'under-3m', 'price-drop'].includes(segs[1])) f.deal = 'sale';
  } else if (segs[0] === 'property' && segs[1]) {
    // "similar to this listing": same deal, type, area and bedrooms
    const l = db.prepare('SELECT l.deal, l.type, l.bedrooms, a.slug area FROM listings l LEFT JOIN areas a ON a.id=l.area_id WHERE l.slug=?').get(segs[1]);
    if (l) { f.deal = l.deal === 'rent' ? 'rent' : 'sale'; f.type = [l.type]; if (l.area) f.area = [l.area]; if (l.type !== 'land') f.beds = [String(Math.min(l.bedrooms || 0, 4))]; }
  }
  if (!f.deal) f.deal = 'sale';
  return f;
}

// Public URL of the search (path + query) for "see all" links
function urlFor(f, lang) {
  const pre = lang === 'ru' ? '/ru' : '';
  if (f.watch) { const l = db.prepare('SELECT slug FROM listings WHERE id=?').get(f.watch); return pre + (l ? '/property/' + l.slug : '/'); }
  const q = new URLSearchParams();
  let p;
  if (f.collection) p = '/collections/' + f.collection;
  else {
    p = f.deal === 'rent' ? '/rent' : '/buy';
    const types = [].concat(f.type || []), areas = [].concat(f.area || []);
    if (types.length === 1) p += '/' + types[0]; else types.forEach(t => q.append('type', t));
    if (areas.length === 1) p += '/' + areas[0]; else areas.forEach(a => q.append('area', a));
  }
  for (const k of ['pmin', 'pmax', 'smin', 'pet', 'q', 'project', 'poly']) if (f[k]) q.set(k, f[k]);
  for (const k of ['beds', 'ownership', 'view']) [].concat(f[k] || []).forEach(v => q.append(k, v));
  const s = q.toString();
  return pre + p + (s ? '?' + s : '');
}

// Human-readable description: "Condos for sale · Jomtien · up to ฿5M · 2 BR"
function label(f, lang = 'en', cur = 'THB', s = getSettings()) {
  const R = lang === 'ru';
  if (f.watch) {
    const l = db.prepare('SELECT ref, title_en, title_ru FROM listings WHERE id=?').get(f.watch) || {};
    return (R ? 'Снижение цены: ' : 'Price drop: ') + (loc(l, 'title', lang) || '') + (l.ref ? ' (' + l.ref + ')' : '');
  }
  const parts = [];
  const types = [].concat(f.type || []);
  const what = types.length ? types.map(t => d('type', t, lang, true)).join(', ') : (R ? 'Недвижимость' : 'Property');
  parts.push(f.collection ? (DICT.collections[f.collection]?.[lang] || f.collection) : `${what} ${f.deal === 'rent' ? (R ? 'в аренду' : 'for rent') : (R ? 'на продажу' : 'for sale')}`);
  const areas = [].concat(f.area || []);
  if (areas.length) {
    const names = db.prepare(`SELECT name_en, name_ru FROM areas WHERE slug IN (${areas.map(() => '?').join(',')})`).all(...areas);
    parts.push(names.map(a => R ? (a.name_ru || a.name_en) : a.name_en).join(', '));
  } else parts.push(R ? 'Паттайя' : 'Pattaya');
  const m = v => money(v, cur, s, { short: true });
  if (f.pmin && f.pmax) parts.push(`${m(f.pmin)} – ${m(f.pmax)}`);
  else if (f.pmin) parts.push((R ? 'от ' : 'from ') + m(f.pmin));
  else if (f.pmax) parts.push((R ? 'до ' : 'up to ') + m(f.pmax));
  const beds = [].concat(f.beds || []);
  if (beds.length) parts.push(beds.map(b => b == 0 ? (R ? 'студия' : 'studio') : b + (b == 4 ? '+' : '')).join('/') + (beds.every(b => b == 0) ? '' : (R ? ' сп.' : ' BR')));
  for (const v of [].concat(f.view || [])) parts.push(d('view', v, lang));
  for (const o of [].concat(f.ownership || [])) parts.push(d('ownership', o, lang));
  if (f.smin) parts.push((R ? 'от ' : 'from ') + f.smin + ' m²');
  if (f.pet) parts.push(R ? 'с питомцами' : 'pets OK');
  if (f.q) parts.push('“' + f.q + '”');
  if (f.poly) parts.push(R ? 'область на карте' : 'area on the map');
  return parts.join(' · ');
}

function countMatches(f) {
  if (f.watch) return 1;
  const { sql, params } = buildWhere(f);
  return db.prepare(`SELECT COUNT(*) n ${BASE} ${sql}`).get(params).n;
}

// ---------- Create / confirm / unsubscribe ----------
function create({ filters, channel, email, name, lang, cur, frequency, baseUrl }) {
  const s = getSettings();
  if (!channels(s)[channel]) throw Object.assign(new Error('Channel is not available'), { status: 400 });
  lang = lang === 'ru' ? 'ru' : 'en';
  if (channel === 'email') {
    email = String(email || '').trim().toLowerCase().slice(0, 120);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw Object.assign(new Error(lang === 'ru' ? 'Проверьте email' : 'Please check the email'), { status: 400 });
    const n = db.prepare(`SELECT COUNT(*) n FROM saved_searches WHERE email=? AND status IN ('pending','active')`).get(email).n;
    if (n >= 10) throw Object.assign(new Error(lang === 'ru' ? 'Слишком много подписок на этот email' : 'Too many alerts for this email'), { status: 429 });
  }
  const token = crypto.randomBytes(16).toString('hex');
  const code = 'ALERT-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const f = {};
  for (const k of FILTER_KEYS) if (filters[k] != null && filters[k] !== '') f[k] = filters[k];
  const row = {
    token, code, channel, status: 'pending', frequency: ['daily', 'weekly'].includes(frequency) ? frequency : 'instant',
    name: String(name || '').slice(0, 120) || null, email: channel === 'email' ? email : null,
    lang, cur: cur || 'THB', filters: JSON.stringify(f), label: label(f, lang, cur || 'THB', s), url: urlFor(f, lang), base_url: String(baseUrl || '').replace(/\/$/, ''),
  };
  const info = db.prepare(`INSERT INTO saved_searches (token,code,channel,status,frequency,name,email,lang,cur,filters,label,url,base_url)
    VALUES (@token,@code,@channel,@status,@frequency,@name,@email,@lang,@cur,@filters,@label,@url,@base_url)`).run(row);
  row.id = Number(info.lastInsertRowid);
  if (channel === 'email') sendConfirmEmail(row).catch(e => console.warn('[alerts] confirm email: ' + e.message));
  const out = { ok: true, channel, label: row.label };
  if (channel === 'telegram') out.link = `https://t.me/${s.alerts_tg_username}?start=${token}`;
  if (channel === 'line') { out.code = code; out.link = `https://line.me/R/oaMessage/${encodeURIComponent(s.alerts_line_id)}/?${encodeURIComponent(code)}`; }
  return out;
}

function byToken(token) { return db.prepare('SELECT * FROM saved_searches WHERE token=?').get(String(token || '')); }

// Subscription becomes active: create a lead for the agents and send what we already have (up to 3)
async function activate(row, extra = {}) {
  const fields = { ...extra, status: 'active', confirmed_at: new Date().toISOString(), last_checked_at: new Date().toISOString() };
  const sets = Object.keys(fields).map(k => `${k}=@${k}`).join(',');
  db.prepare(`UPDATE saved_searches SET ${sets} WHERE id=@id`).run({ ...fields, id: row.id });
  row = { ...row, ...fields };
  if (!row.lead_id) {
    const messenger = row.channel === 'telegram' ? 'Telegram' + (row.tg_username ? ' @' + row.tg_username : '') : row.channel === 'line' ? 'LINE' : '';
    const lead = {
      kind: 'saved_search', name: row.name || (row.tg_username ? '@' + row.tg_username : null), phone: null, email: row.email, messenger,
      message: `Saved search (${row.channel}, ${row.frequency}): ${row.label}`, page_url: row.base_url + row.url, lang: row.lang,
    };
    try {
      const info = db.prepare(`INSERT INTO leads (kind,name,phone,email,messenger,message,page_url,lang,utm_source,utm_medium) VALUES (@kind,@name,@phone,@email,@messenger,@message,@page_url,@lang,'saved_search',@channel)`).run({ ...lead, channel: row.channel });
      lead.id = Number(info.lastInsertRowid);
      db.prepare('UPDATE saved_searches SET lead_id=? WHERE id=?').run(lead.id, row.id);
      // same path as site leads: CRM (agent assignment, Kommo/Bitrix/webhooks) → Telegram notification
      const crm = (() => { try { return require('./crm'); } catch { return null; } })();
      (crm ? crm.onCreated(lead.id, 'website') : Promise.resolve()).catch(e => console.warn('[alerts] crm: ' + e.message)).then(() => require('./notify').forwardLead(lead)).catch(() => {});
    } catch (e) { console.warn('[alerts] lead: ' + e.message); }
  }
  // welcome message with current best matches
  const f = JSON.parse(row.filters || '{}');
  const rows = f.watch ? watched(f.watch) : search({ ...f, per: 3, sort: 'new' }).rows;
  const total = f.watch ? 0 : countMatches(f);
  await deliver(row, rows, { welcome: true, total }).catch(e => console.warn('[alerts] welcome: ' + e.message));
  markSent(row.id, rows);
  return row;
}

function unsubscribe(row) { db.prepare(`UPDATE saved_searches SET status='unsubscribed' WHERE id=?`).run(row.id); }
function markSent(id, rows) {
  const ins = db.prepare('INSERT OR IGNORE INTO saved_search_sent (search_id, listing_id) VALUES (?,?)');
  for (const r of rows) ins.run(id, r.id);
}

// ---------- Matching job ----------
function watched(id) {
  const { COLS } = require('./search');
  return db.prepare(`SELECT ${COLS} ${BASE} WHERE l.id = ? AND l.status IN ('published','reserved')`).all(id);
}
// price-drop watch: send the listing again when its price is lower than the last price we sent
function watchDrop(row) {
  const f = JSON.parse(row.filters || '{}');
  const [l] = watched(f.watch);
  if (!l) return null;
  const price = (l.deal === 'rent' ? l.price_rent : l.price_sale || l.price_rent) || 0;
  if (price && f.watch_price && price < f.watch_price) {
    const was = f.watch_price;
    f.watch_price = price; // saved only after the message went out
    return { rows: [l], was, filters: JSON.stringify(f) };
  }
  if (price > (f.watch_price || 0)) { f.watch_price = price; db.prepare('UPDATE saved_searches SET filters=? WHERE id=?').run(JSON.stringify(f), row.id); }
  return null;
}
function newMatches(row, limit = 10) {
  const f = JSON.parse(row.filters || '{}');
  const since = (row.confirmed_at || row.created_at || '').replace('T', ' ').slice(0, 19);
  const { sql, params } = buildWhere(f);
  const where = (sql ? sql + ' AND ' : 'WHERE ') + `replace(COALESCE(l.published_at, l.created_at), 'T', ' ') >= @since_ AND l.status='published' AND l.id NOT IN (SELECT listing_id FROM saved_search_sent WHERE search_id=@sid_)`;
  const rows = db.prepare(`SELECT l.*, a.slug AS area_slug, a.name_en AS area_name_en, a.name_ru AS area_name_ru, a.name_th AS area_name_th,
      (SELECT file FROM listing_photos ph WHERE ph.listing_id = l.id ORDER BY sort, id LIMIT 1) AS cover
      ${BASE} ${where} ORDER BY COALESCE(l.published_at, l.created_at) DESC LIMIT ${limit + 1}`).all({ ...params, since_: since, sid_: row.id });
  return rows;
}

let running = false;
async function runOnce({ force = false } = {}) {
  if (running) return { skipped: true };
  running = true;
  const stats = { checked: 0, sent: 0, listings: 0, errors: 0 };
  try {
    const ch = channels();
    const list = db.prepare(`SELECT * FROM saved_searches WHERE status='active'`).all();
    for (const row of list) {
      if (!ch[row.channel]) continue;
      const gap = { daily: 23.5, weekly: 7 * 24 - 0.5 }[row.frequency];
      if (!force && gap && row.last_checked_at && Date.now() - Date.parse(row.last_checked_at + (row.last_checked_at.includes('Z') ? '' : 'Z')) < gap * 3600 * 1000) continue;
      stats.checked++;
      const isWatch = !!JSON.parse(row.filters || '{}').watch;
      const drop = isWatch ? watchDrop(row) : null;
      const rows = isWatch ? (drop ? drop.rows : []) : newMatches(row, 10);
      db.prepare('UPDATE saved_searches SET last_checked_at=? WHERE id=?').run(new Date().toISOString(), row.id);
      if (!rows.length) continue;
      const more = rows.length > 10;
      const send = rows.slice(0, 10);
      try {
        await deliver(row, send, { more, drop: drop ? drop.was : null });
        if (drop) db.prepare('UPDATE saved_searches SET filters=? WHERE id=?').run(drop.filters, row.id);
        markSent(row.id, send);
        db.prepare('UPDATE saved_searches SET last_sent_at=?, sent_count=sent_count+? WHERE id=?').run(new Date().toISOString(), send.length, row.id);
        stats.sent++; stats.listings += send.length;
      } catch (e) {
        stats.errors++;
        console.warn(`[alerts] #${row.id} ${row.channel}: ${e.message}`);
        if (e.blocked) unsubscribe(row); // user blocked the bot
      }
    }
    setSetting('alerts_last_run', JSON.stringify({ at: new Date().toISOString(), ...stats }));
  } finally { running = false; }
  return stats;
}
function start() {
  setTimeout(() => runOnce().catch(e => console.warn('[alerts] ' + e.message)), 60 * 1000);
  setInterval(() => runOnce().catch(e => console.warn('[alerts] ' + e.message)), 15 * 60 * 1000).unref();
}

// ---------- Message content ----------
function item(row, l) {
  const s = getSettings(), R = row.lang === 'ru';
  const rent = l.deal === 'rent';
  const price = rent ? l.price_rent : (l.price_sale || l.price_rent);
  const facts = [
    d('type', l.type, row.lang),
    l.type === 'land' ? null : (l.bedrooms ? `${l.bedrooms} ${R ? 'сп.' : 'BR'}` : (R ? 'студия' : 'studio')),
    l.area_sqm ? `${Math.round(l.area_sqm)} m²` : (l.land_sqm ? `${Math.round(l.land_sqm)} m²` : null),
    R ? (l.area_name_ru || l.area_name_en) : l.area_name_en,
  ].filter(Boolean).join(' · ');
  const img = l.cover ? src(l.cover, 'lg') : null;
  return {
    title: loc(l, 'title', row.lang), facts, ref: l.ref,
    price: price ? money(price, row.cur || 'THB', s) + (rent ? (R ? '/мес' : '/mo') : '') : '',
    drop: !rent && l.price_old && l.price_sale && l.price_old > l.price_sale ? money(l.price_old, row.cur || 'THB', s) : '',
    url: `${row.base_url}${R ? '/ru' : ''}/property/${l.slug}?utm_source=alert&utm_medium=${row.channel}&utm_campaign=saved_search`,
    img: img ? (/^https?:/.test(img) ? img : row.base_url + img) : null,
  };
}
function texts(row, { welcome, total, more, drop } = {}) {
  const R = row.lang === 'ru';
  if (JSON.parse(row.filters || '{}').watch) return {
    subject: welcome ? (R ? `Следим за ценой: ${row.label}` : `Watching the price: ${row.label}`) : (R ? `Цена снизилась: ${row.label}` : `Price reduced: ${row.label}`),
    intro: welcome ? (R ? 'Готово! Напишем, как только цена на этот объект снизится.' : 'Done! We will tell you as soon as the price of this property goes down.')
      : (R ? `Хорошая новость: цена снизилась${drop ? ' (было ' + money(drop, row.cur || 'THB', getSettings()) + ')' : ''}.` : `Good news: the price went down${drop ? ' (was ' + money(drop, row.cur || 'THB', getSettings()) + ')' : ''}.`),
    now: '', all: R ? 'Открыть объект' : 'Open the listing', unsub: R ? 'Отписаться' : 'Unsubscribe', more: '',
  };
  return {
    subject: welcome ? (R ? `Подписка оформлена: ${row.label}` : `Alert is on: ${row.label}`) : (R ? `Новые объекты: ${row.label}` : `New listings: ${row.label}`),
    intro: welcome
      ? (R ? `Готово! Будем присылать новые объекты по запросу «${row.label}» ${({ daily: 'раз в день', weekly: 'раз в неделю' })[row.frequency] || 'сразу после публикации'}.` : `Done! We will send new listings for “${row.label}” ${({ daily: 'once a day', weekly: 'once a week' })[row.frequency] || 'as soon as they are published'}.`)
      : (R ? `Новые объекты по вашему запросу «${row.label}»:` : `New listings for your search “${row.label}”:`),
    now: welcome && total ? (R ? `Сейчас по запросу ${total} объектов. Вот самые свежие:` : `There are ${total} listings for this search now. The newest:`) : '',
    all: R ? 'Смотреть все объекты' : 'See all listings',
    unsub: R ? 'Отписаться' : 'Unsubscribe',
    more: more ? (R ? 'И ещё объекты на сайте.' : 'More on the website.') : '',
  };
}

// ---------- Delivery ----------
async function deliver(row, rows, opts = {}) {
  if (!rows.length && !opts.welcome) return;
  if (row.channel === 'email') return sendEmail(row, rows, opts);
  if (row.channel === 'telegram') return sendTelegram(row, rows, opts);
  if (row.channel === 'line') return sendLine(row, rows, opts);
}

let transport = null, transportKey = '';
function mailer() {
  const s = getSettings();
  const key = [s.smtp_host, s.smtp_port, s.smtp_user, s.smtp_pass].join('|');
  if (!transport || key !== transportKey) {
    const nodemailer = require('nodemailer');
    const port = Number(s.smtp_port) || 587;
    transport = nodemailer.createTransport({ host: s.smtp_host, port, secure: port === 465, auth: s.smtp_user ? { user: s.smtp_user, pass: s.smtp_pass } : undefined });
    transportKey = key;
  }
  return { transport, from: s.smtp_from, s };
}
function emailShell(row, body, s) {
  const unsub = `${row.base_url}${row.lang === 'ru' ? '/ru' : ''}/alerts/unsubscribe/${row.token}`;
  return `<!DOCTYPE html><html><body style="margin:0;background:#F4F6F5;font-family:Arial,Helvetica,sans-serif;color:#0F1D24">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F5;padding:24px 0"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0F1D24;padding:18px 24px"><img src="${esc(row.base_url)}${esc(s.brand_logo && !String(s.brand_logo).startsWith('/img/') ? s.brand_logo : '/img/logo-white.png')}" alt="${esc(s.company_name)}" height="32" style="height:32px"></td></tr>
<tr><td style="padding:24px">${body}</td></tr>
<tr><td style="padding:16px 24px;background:#F4F6F5;font-size:12px;color:#5B6B70">${esc(s.company_name)} · ${esc(s.phone || '')} · ${esc(s.email || '')}<br>${esc(s.address || '')}<br><br>
<a href="${esc(unsub)}" style="color:#5B6B70">${row.lang === 'ru' ? 'Отписаться от этой рассылки' : 'Unsubscribe from this alert'}</a></td></tr>
</table></td></tr></table></body></html>`;
}
function emailCards(row, rows) {
  return rows.map(l => { const it = item(row, l); return `
<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #D9E0DF;border-radius:12px;overflow:hidden"><tr>
${it.img ? `<td width="200" style="width:200px"><a href="${esc(it.url)}"><img src="${esc(it.img)}" width="200" style="display:block;width:200px;height:140px;object-fit:cover" alt=""></a></td>` : ''}
<td style="padding:12px 16px;vertical-align:top"><a href="${esc(it.url)}" style="color:#0F1D24;font-weight:bold;font-size:15px;text-decoration:none">${esc(it.title)}</a>
<div style="font-size:13px;color:#5B6B70;margin:6px 0">${esc(it.facts)}</div>
<div style="font-size:18px;font-weight:bold;color:#00A89E">${it.drop ? `<s style="color:#9AA7AA;font-size:13px;font-weight:normal">${esc(it.drop)}</s> ` : ''}${esc(it.price)}</div>
<div style="font-size:12px;color:#9AA7AA;margin-top:4px">${esc(it.ref)}</div></td></tr></table>`; }).join('');
}
async function sendEmail(row, rows, opts) {
  const { transport, from, s } = mailer();
  const tx = texts(row, opts);
  const all = row.base_url + row.url + (row.url.includes('?') ? '&' : '?') + 'utm_source=alert&utm_medium=email&utm_campaign=saved_search';
  const body = `<p style="font-size:15px;line-height:1.5;margin:0 0 16px">${esc(tx.intro)}</p>${tx.now ? `<p style="font-size:14px;color:#5B6B70;margin:0 0 16px">${esc(tx.now)}</p>` : ''}
${emailCards(row, rows)}
<p style="margin:20px 0 0"><a href="${esc(all)}" style="display:inline-block;background:#E2643F;color:#fff;padding:12px 22px;border-radius:24px;text-decoration:none;font-weight:bold">${esc(tx.all)}</a></p>`;
  await transport.sendMail({
    from, to: row.email, subject: tx.subject, html: emailShell(row, body, s),
    headers: { 'List-Unsubscribe': `<${row.base_url}${row.lang === 'ru' ? '/ru' : ''}/alerts/unsubscribe/${row.token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  });
}
async function sendConfirmEmail(row) {
  const { transport, from, s } = mailer();
  const R = row.lang === 'ru';
  const link = `${row.base_url}${R ? '/ru' : ''}/alerts/confirm/${row.token}`;
  const body = `<h2 style="margin:0 0 12px;font-size:20px">${R ? 'Подтвердите подписку' : 'Please confirm your alert'}</h2>
<p style="font-size:15px;line-height:1.5">${R ? `Вы подписались на новые объекты: <b>${esc(row.label)}</b>. Нажмите кнопку, чтобы начать получать письма.` : `You asked for new listings: <b>${esc(row.label)}</b>. Press the button to start receiving emails.`}</p>
<p style="margin:20px 0"><a href="${esc(link)}" style="display:inline-block;background:#00A89E;color:#fff;padding:12px 22px;border-radius:24px;text-decoration:none;font-weight:bold">${R ? 'Подтвердить подписку' : 'Confirm alert'}</a></p>
<p style="font-size:12px;color:#5B6B70">${R ? 'Если это были не вы, просто удалите письмо.' : 'If it wasn’t you, just ignore this email.'}</p>`;
  await transport.sendMail({ from, to: row.email, subject: R ? 'Подтвердите подписку на новые объекты' : 'Confirm your property alert', html: emailShell(row, body, s) });
}
async function testEmail(to) {
  const { transport, from, s } = mailer();
  await transport.sendMail({ from, to, subject: 'Test email from ' + s.company_name, text: 'SMTP works. Saved-search emails will be sent from this address.' });
}

// Telegram
async function tg(method, body, token = tgToken(getSettings())) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw Object.assign(new Error(j.description || 'Telegram error ' + r.status), { blocked: j.error_code === 403 });
  return j.result;
}
const h = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
async function sendTelegram(row, rows, opts) {
  const tx = texts(row, opts);
  const chat_id = row.tg_chat_id;
  await tg('sendMessage', { chat_id, text: [tx.intro, tx.now].filter(Boolean).join('\n\n'), disable_web_page_preview: true });
  for (const l of rows.slice(0, 8)) {
    const it = item(row, l);
    const caption = `<b>${h(it.title)}</b>\n${h(it.facts)}\n💰 ${it.drop ? `<s>${h(it.drop)}</s> ` : ''}<b>${h(it.price)}</b>\n🔑 ${h(it.ref)}`;
    const reply_markup = { inline_keyboard: [[{ text: row.lang === 'ru' ? 'Открыть объект' : 'Open listing', url: it.url }]] };
    if (it.img) await tg('sendPhoto', { chat_id, photo: it.img, caption, parse_mode: 'HTML', reply_markup }).catch(() => tg('sendMessage', { chat_id, text: caption, parse_mode: 'HTML', reply_markup }));
    else await tg('sendMessage', { chat_id, text: caption, parse_mode: 'HTML', reply_markup });
  }
  await tg('sendMessage', { chat_id, text: (tx.more ? tx.more + '\n' : '') + `/stop — ${tx.unsub}`, reply_markup: { inline_keyboard: [[{ text: tx.all, url: row.base_url + row.url }]] } });
}

// Telegram webhook update → link "/start <token>", handle /stop and /list
async function onTelegramUpdate(u) {
  // "/start gw…" = connecting a team chat for notifications (CRM → Telegram), same bot
  if (await require('./tg-notify').onUpdate(u).catch(() => false)) return;
  const m = u.message || u.edited_message;
  if (!m || !m.text) return;
  const chat_id = String(m.chat.id), text = m.text.trim();
  const ru = (m.from && m.from.language_code || '').startsWith('ru');
  const start = text.match(/^\/start(?:\s+([a-f0-9]{32}))?/);
  if (start && start[1]) {
    const row = byToken(start[1]);
    if (!row || row.channel !== 'telegram') return tg('sendMessage', { chat_id, text: ru ? 'Ссылка устарела. Откройте поиск на сайте и подпишитесь ещё раз.' : 'This link has expired. Open the search on the website and subscribe again.' });
    if (row.status === 'active' && row.tg_chat_id === chat_id) return tg('sendMessage', { chat_id, text: (row.lang === 'ru' ? 'Подписка уже активна: ' : 'Already subscribed: ') + row.label });
    const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || null;
    await activate(row, { tg_chat_id: chat_id, tg_username: m.from?.username || null, name: row.name || name });
    return;
  }
  if (/^\/stop/.test(text)) {
    const n = db.prepare(`UPDATE saved_searches SET status='unsubscribed' WHERE tg_chat_id=? AND status='active'`).run(chat_id).changes;
    return tg('sendMessage', { chat_id, text: n ? (ru ? `Вы отписались (${n}). Подписаться снова можно на сайте.` : `Unsubscribed (${n}). You can subscribe again on the website.`) : (ru ? 'Активных подписок нет.' : 'You have no active alerts.') });
  }
  if (/^\/(list|start)/.test(text)) {
    const rows = db.prepare(`SELECT label FROM saved_searches WHERE tg_chat_id=? AND status='active'`).all(chat_id);
    return tg('sendMessage', { chat_id, text: rows.length ? (ru ? 'Ваши подписки:\n' : 'Your alerts:\n') + rows.map(r => '• ' + r.label).join('\n') + '\n\n/stop' : (ru ? 'Здесь будут приходить новые объекты. Подпишитесь на поиск на сайте — кнопка «Получать новые объекты».' : 'New listings will arrive here. Subscribe on the website: “Get new listings” button on any search.') });
  }  // anything else a client writes in a private chat → CRM → Inbox (not team chats connected for notifications)
  if (m.chat.type === 'private' && !text.startsWith('/') && !require('./tg-notify').conf().chats.some(c => c.chat_id === chat_id)) {
    const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || null;
    await require('./inbox').incoming({ channel: 'telegram', peer: chat_id, name, username: m.from?.username || null, text, lang: ru ? 'ru' : 'en' });
  }
}
async function connectTelegram(baseUrl) {
  const s = getSettings();
  const token = tgToken(s);
  if (!token) throw new Error('Add the Telegram bot token first');
  const me = await tg('getMe', {}, token);
  const secret = s.alerts_tg_secret || crypto.randomBytes(16).toString('hex');
  if (!/^https:\/\//.test(baseUrl)) throw new Error('The site must open over https:// for Telegram (it does on the live server)');
  await tg('setWebhook', { url: baseUrl.replace(/\/$/, '') + '/api/alerts/telegram', secret_token: secret, allowed_updates: ['message'] }, token);
  setSetting('alerts_tg_secret', secret); setSetting('alerts_tg_username', me.username); setSetting('alerts_tg_ready', '1');
  return me.username;
}

// LINE Messaging API
async function line(pathname, body) {
  const s = getSettings();
  const r = await fetch('https://api.line.me/v2/bot/' + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.alerts_line_token }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw Object.assign(new Error('LINE ' + r.status + ' ' + t.slice(0, 200)), { blocked: r.status === 403 }); }
}
async function sendLine(row, rows, opts) {
  const tx = texts(row, opts);
  const lines = [tx.intro, tx.now].filter(Boolean);
  for (const l of rows.slice(0, 6)) { const it = item(row, l); lines.push(`🏠 ${it.title}\n${it.facts}\n💰 ${it.price}\n${it.url}`); }
  lines.push(`${tx.all}: ${row.base_url + row.url}\n${tx.unsub}: ${row.base_url}${row.lang === 'ru' ? '/ru' : ''}/alerts/unsubscribe/${row.token}`);
  await line('message/push', { to: row.line_user_id, messages: [{ type: 'text', text: lines.join('\n\n').slice(0, 4900) }] });
}
function lineSignatureOk(raw, sig) {
  const s = getSettings();
  if (!s.alerts_line_secret || !sig) return false;
  const mac = crypto.createHmac('sha256', s.alerts_line_secret).update(raw).digest('base64');
  return mac.length === sig.length && crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(sig));
}
async function onLineEvents(events) {
  for (const ev of events || []) {
    const userId = ev.source && ev.source.userId;
    if (!userId) continue;
    const reply = text => ev.replyToken ? line('message/reply', { replyToken: ev.replyToken, messages: [{ type: 'text', text }] }) : null;
    if (ev.type === 'message' && ev.message.type === 'text') {
      const code = (ev.message.text.match(/ALERT-[0-9A-F]{6}/i) || [])[0];
      if (code) {
        const row = db.prepare(`SELECT * FROM saved_searches WHERE code=? AND channel='line'`).get(code.toUpperCase());
        if (!row) { await reply('Code not found. Please subscribe again on the website. / Код не найден, подпишитесь ещё раз на сайте.'); continue; }
        if (row.status !== 'active') await activate(row, { line_user_id: userId });
        else await reply(row.lang === 'ru' ? 'Подписка уже активна.' : 'Already subscribed.');
      } else if (/^(stop|стоп|unsubscribe|отписаться)$/i.test(ev.message.text.trim())) {
        const n = db.prepare(`UPDATE saved_searches SET status='unsubscribed' WHERE line_user_id=? AND status='active'`).run(userId).changes;
        await reply(n ? 'Unsubscribed. / Вы отписались.' : 'No active alerts. / Активных подписок нет.');
      } else {
        let name = null;
        try { const r = await fetch('https://api.line.me/v2/bot/profile/' + encodeURIComponent(userId), { headers: { Authorization: 'Bearer ' + getSettings().alerts_line_token }, signal: AbortSignal.timeout(5000) }); if (r.ok) name = (await r.json()).displayName || null; } catch {}
        await require('./inbox').incoming({ channel: 'line', peer: userId, name, text: ev.message.text, lang: /[а-яё]/i.test(ev.message.text) ? 'ru' : 'en' });
      }
    }
  }
}

module.exports = {
  channels, filtersFromUrl, urlFor, label, countMatches, create, byToken, activate, unsubscribe, runOnce, start,
  onTelegramUpdate, connectTelegram, lineSignatureOk, onLineEvents, testEmail, tgToken, newMatches, mailer,
};
