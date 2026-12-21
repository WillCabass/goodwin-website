// Chat bots on the website (Admin → AI → Chat bots).
// 1) Widgets: any chat/bot service (Chatfuel, Tidio, Jivo, Crisp, Botpress, Voiceflow, Chatbase…) gives an
//    install code; it is stored here with display rules and injected into every public page.
// 2) Incoming leads: bots send collected contacts to POST /api/bot-lead (JSON) → CMS Leads (+ Kommo/Telegram routing).
// Whole configuration can be exported / imported as JSON.
const crypto = require('crypto');
const { getSettings, setSetting } = require('../db');

const PROVIDERS = [
  { id: 'chatfuel', name: 'Chatfuel', docs: 'https://chatfuel.com/docs/website/set-up-chat-widget-for-website',
    where: { en: 'Chatfuel → Settings → Website → set the look, add your domain → copy the installation code.', ru: 'Chatfuel → Settings → Website → настройте вид, добавьте домен → скопируйте код установки.' } },
  { id: 'tidio', name: 'Tidio', docs: 'https://help.tidio.com/hc/en-us/articles/5378348485660',
    where: { en: 'Tidio → Settings → Live chat → Installation → JavaScript → copy the code.', ru: 'Tidio → Settings → Live chat → Installation → JavaScript → скопируйте код.' } },
  { id: 'jivo', name: 'Jivo (JivoChat / JivoSite)', docs: 'https://jivochat.com/help/',
    where: { en: 'Jivo → Settings → Channels → your website → Installation → copy the code.', ru: 'Jivo → Управление → Каналы связи → ваш сайт → Установка → скопируйте код.' } },
  { id: 'crisp', name: 'Crisp', docs: 'https://help.crisp.chat/en/article/how-to-install-a-chat-widget-software-on-my-website-10wcj3l/',
    where: { en: 'Crisp → Settings → Workspace settings → Setup & integrations → HTML → copy the code.', ru: 'Crisp → Settings → Workspace settings → Setup & integrations → HTML → скопируйте код.' } },
  { id: 'botpress', name: 'Botpress', docs: 'https://botpress.com/docs/webchat-v2',
    where: { en: 'Botpress Studio → Webchat → Deploy / Embed → copy the embed code (two &lt;script&gt; lines).', ru: 'Botpress Studio → Webchat → Deploy / Embed → скопируйте код (две строки &lt;script&gt;).' } },
  { id: 'voiceflow', name: 'Voiceflow', docs: 'https://www.voiceflow.com/docs/guides/channels/web/html-and-javascript',
    where: { en: 'Voiceflow → your agent → Publish → Web chat → Installation → copy the code snippet.', ru: 'Voiceflow → ваш агент → Publish → Web chat → Installation → скопируйте фрагмент кода.' } },
  { id: 'chatbase', name: 'Chatbase', docs: 'https://chatbase.co/docs/developer-guides/javascript-embed',
    where: { en: 'Chatbase → your agent → Deploy → Chat widget → Embed → copy the script.', ru: 'Chatbase → ваш агент → Deploy → Chat widget → Embed → скопируйте скрипт.' } },
  { id: 'custom', name: 'Other / custom code', docs: '',
    where: { en: 'Any service: find “Install”, “Embed” or “Website widget” in its settings and copy the code.', ru: 'Любой сервис: найдите в его настройках «Install», «Embed» или «Website widget» и скопируйте код.' } },
];
const PAGES = { all: 'All pages', home: 'Home page only', listings: 'Listing & project pages only', 'not-listings': 'All pages except listings & projects' };
const DEVICES = { all: 'Desktop and mobile', desktop: 'Desktop only', mobile: 'Mobile only' };

function clean(b, i = 0) {
  const pick = (v, list, d) => (Object.prototype.hasOwnProperty.call(list, v) ? v : d);
  const langs = (Array.isArray(b.langs) ? b.langs : String(b.langs || 'en,ru').split(',')).map(x => String(x).trim()).filter(x => ['en', 'ru', 'th'].includes(x));
  return {
    id: String(b.id || '').match(/^[a-z0-9]{6,20}$/) ? b.id : crypto.randomBytes(5).toString('hex'),
    name: String(b.name || 'Chat bot ' + (i + 1)).slice(0, 80),
    provider: PROVIDERS.some(p => p.id === b.provider) ? b.provider : 'custom',
    enabled: b.enabled === undefined ? true : (b.enabled === true || b.enabled === 1 || b.enabled === '1' || b.enabled === 'on'),
    code: String(b.code || '').slice(0, 20000),
    langs: langs.length ? langs : ['en', 'ru'],
    pages: pick(b.pages, PAGES, 'all'),
    device: pick(b.device, DEVICES, 'all'),
    delay: Math.max(0, Math.min(120, parseInt(b.delay, 10) || 0)),
  };
}
function list() { try { const a = JSON.parse(getSettings().chat_bots || '[]'); return Array.isArray(a) ? a.map(clean) : []; } catch { return []; } }
function saveAll(a) { setSetting('chat_bots', JSON.stringify(a.map(clean))); }
function upsert(b) {
  const a = list(), x = clean(b, a.length), i = a.findIndex(y => y.id === x.id);
  if (i >= 0) a[i] = x; else a.push(x);
  saveAll(a); return x;
}
function remove(id) { saveAll(list().filter(x => x.id !== id)); }

// JSON export/import. Accepts [bot, …] or { bots: [ … ] }; mode "replace" or "add".
function exportJson() { return JSON.stringify({ version: 1, bots: list().map(({ id, ...b }) => b) }, null, 2); }
function importJson(text, mode = 'add') {
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('This is not valid JSON: ' + e.message); }
  const arr = Array.isArray(j) ? j : Array.isArray(j.bots) ? j.bots : (j && typeof j === 'object' && (j.code || j.name)) ? [j] : null;
  if (!arr) throw new Error('JSON must be a list of bots or {"bots": [...]}');
  const items = arr.map((b, i) => clean({ ...b, id: undefined }, i));
  if (items.some(b => !b.code.trim())) throw new Error('Every bot needs "code" — the install code from the bot service');
  saveAll(mode === 'replace' ? items : [...list(), ...items]);
  return items.length;
}

// ---------- Public site: inject enabled widgets ----------
const isListing = p => /^\/(ru\/)?(property|projects)\/./.test(p);
const isHome = p => p === '/' || p === '/ru' || p === '/ru/';
function matches(b, path, lang) {
  if (!b.enabled || !b.code.trim() || !b.langs.includes(lang)) return false;
  if (b.pages === 'home') return isHome(path);
  if (b.pages === 'listings') return isListing(path);
  if (b.pages === 'not-listings') return !isListing(path);
  return true;
}
// Rules that can't be done on the server (device, delay) are handled by a tiny loader in the browser.
function html(path, lang) {
  const out = list().filter(b => matches(b, path, lang));
  if (!out.length) return '';
  const simple = out.filter(b => b.device === 'all' && !b.delay).map(b => `<!-- chat bot: ${b.name.replace(/--/g, '')} -->\n${b.code}`);
  const deferred = out.filter(b => b.device !== 'all' || b.delay);
  let s = simple.join('\n');
  if (deferred.length) {
    s += deferred.map(b => `\n<template data-chatbot data-device="${b.device}" data-delay="${b.delay}">${b.code.replace(/<\/template/gi, '<\\/template')}</template>`).join('');
    s += `\n<script>(function(){document.querySelectorAll('template[data-chatbot]').forEach(function(t){var d=t.dataset.device,m=matchMedia('(max-width: 768px)').matches;if(d==='mobile'&&!m||d==='desktop'&&m)return;setTimeout(function(){var f=t.content.cloneNode(true);f.querySelectorAll('script').forEach(function(o){var n=document.createElement('script');for(var i=0;i<o.attributes.length;i++)n.setAttribute(o.attributes[i].name,o.attributes[i].value);n.text=o.text;o.replaceWith(n)});document.body.appendChild(f)},(+t.dataset.delay||0)*1000)})})();</script>`;
  }
  return s;
}

// ---------- Incoming leads from bots (JSON API) ----------
function token() { return getSettings().bot_api_token || ''; }
function newToken() { const t = 'bot_' + crypto.randomBytes(18).toString('base64url'); setSetting('bot_api_token', t); return t; }
function authorized(req) {
  const t = token(); if (!t) return false;
  const auth = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const got = auth || String(req.get('x-api-key') || req.query.token || (req.body && req.body.token) || '').trim();
  const a = Buffer.from(got), b = Buffer.from(t);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// Map whatever the bot sends to a lead. Known fields + everything else goes into the message.
const KNOWN = ['token', 'name', 'first_name', 'last_name', 'phone', 'email', 'messenger', 'message', 'source', 'bot', 'ref', 'listing_ref', 'lang', 'kind', 'page_url', 'utm_source', 'utm_medium', 'utm_campaign'];
function toLead(b, db) {
  const s = v => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).trim();
  const name = s(b.name) || [s(b.first_name), s(b.last_name)].filter(Boolean).join(' ');
  const extra = Object.entries(b).filter(([k, v]) => !KNOWN.includes(k) && s(v)).map(([k, v]) => `${k}: ${s(v)}`);
  const ref = s(b.listing_ref || b.ref);
  const listing = ref ? db.prepare('SELECT id FROM listings WHERE ref=? COLLATE NOCASE').get(ref) : null;
  const source = s(b.source || b.bot) || 'chatbot';
  return {
    kind: 'chatbot', name: name.slice(0, 120), phone: s(b.phone).slice(0, 40), email: s(b.email).slice(0, 120),
    messenger: s(b.messenger).slice(0, 40),
    message: [s(b.message), ...extra].filter(Boolean).join('\n').slice(0, 3000),
    listing_id: listing ? listing.id : null, page_url: s(b.page_url).slice(0, 500), lang: s(b.lang).slice(0, 5),
    utm_source: s(b.utm_source) || source, utm_medium: s(b.utm_medium) || 'chatbot', utm_campaign: s(b.utm_campaign) || null,
  };
}

module.exports = { PROVIDERS, PAGES, DEVICES, list, upsert, remove, exportJson, importJson, html, token, newToken, authorized, toLead };
