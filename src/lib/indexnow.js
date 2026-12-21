// IndexNow: tells Yandex, Bing (and other IndexNow engines) instantly that a page was added or changed.
// Admin → SEO → Bing & IndexNow. Key file is served at /<key>.txt (src/routes/seo.js).
// Pings only from the live site: BASE_URL set and NOINDEX off. URLs are batched for 30 s.
const crypto = require('crypto');
const { getSettings, setSetting } = require('../db');

const ENDPOINT = 'https://api.indexnow.org/indexnow'; // shared with Bing, Yandex, Seznam, Naver…
const on = (s = getSettings()) => s.indexnow_on === '1' && !!s.indexnow_key;
const base = () => (process.env.BASE_URL || '').replace(/\/$/, '');
const live = () => !!base() && !/^(1|true|yes)$/i.test(process.env.NOINDEX || '');

function ensureKey() {
  let k = getSettings().indexnow_key;
  if (!k) { k = crypto.randomBytes(16).toString('hex'); setSetting('indexnow_key', k); }
  return k;
}
async function send(urls) {
  const s = getSettings(), b = base();
  if (!urls.length) return { ok: true, sent: 0 };
  if (!live()) throw new Error('IndexNow works only on the live site (BASE_URL set, NOINDEX off)');
  const host = new URL(b).host;
  let sent = 0, status = 0;
  for (let i = 0; i < urls.length; i += 10000) {
    const r = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ host, key: s.indexnow_key, keyLocation: `${b}/${s.indexnow_key}.txt`, urlList: urls.slice(i, i + 10000) }) });
    status = r.status;
    if (![200, 202].includes(r.status)) throw new Error(`IndexNow answered HTTP ${r.status}${r.status === 403 ? ' (key file not reachable)' : r.status === 422 ? ' (URLs do not match the host)' : ''}`);
    sent += Math.min(10000, urls.length - i);
  }
  setSetting('indexnow_last', JSON.stringify({ at: new Date().toISOString(), sent, status }));
  return { ok: true, sent };
}

// Queue paths like "/property/slug" (both languages are added).
const pending = new Set(); let timer = null;
function queue(paths) {
  if (!on() || !live()) return;
  for (const p of [].concat(paths)) { if (!p) continue; pending.add(base() + p); pending.add(base() + '/ru' + p); }
  if (!timer) timer = setTimeout(() => { timer = null; const urls = [...pending]; pending.clear(); send(urls).catch(e => setSetting('indexnow_last', JSON.stringify({ at: new Date().toISOString(), error: e.message }))); }, 30000);
}
function last() { try { return JSON.parse(getSettings().indexnow_last || 'null'); } catch { return null; } }

module.exports = { on, live, ensureKey, send, queue, last, ENDPOINT };
