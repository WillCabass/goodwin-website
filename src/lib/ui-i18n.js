// Interface translation for the CMS and the public site (EN → RU / TH / any added language).
//
// How it works: templates are written in English (admin) or EN/RU (site). When a page is rendered for
// another language, translateHtml() swaps every interface text that exactly matches a known English
// string (text between tags + placeholder / title / aria-label / data-tip / alt) for its translation.
// Listing/project texts are NOT touched: they have their own _ru/_th columns.
//
// Phrases with changing parts are one dictionary entry: "#" stands for any number, "{}" for any text
// ("#% above average", "Prices in {}"). In the translation the values are put back in the same order;
// "#1", "#2" / "{1}", "{2}" change the order. Word forms after a number: "# [лид|лида|лидов]".
//
// Dictionaries: src/locales/<lang>.json (shipped) + table ui_translations (AI or manual, wins).
// Admin → Settings → Languages shows how much is translated and fills the rest with Claude in one click.
const fs = require('fs');
const path = require('path');
const { db } = require('../db');

db.exec(`CREATE TABLE IF NOT EXISTS ui_translations (
  lang TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL,
  source TEXT DEFAULT 'ai',            -- ai | manual
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (lang, src)
)`);

const LOCALES = path.join(__dirname, '..', 'locales');
const VIEWS = path.join(__dirname, '..', '..', 'views');

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#34;': '"', '&nbsp;': '\u00a0' };
const decode = s => s.replace(/&(amp|lt|gt|quot|nbsp|#39|#34);/g, m => ENT[m]);
const encText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const encAttr = s => encText(s).replace(/"/g, '&#34;');
const norm = s => decode(s).replace(/\s+/g, ' ').trim();

// ---------- dictionaries ----------
const cache = new Map();
function seed(lang) {
  try { return JSON.parse(fs.readFileSync(path.join(LOCALES, lang + '.json'), 'utf8')); } catch { return {}; }
}
function dict(lang) {
  if (cache.has(lang)) return cache.get(lang);
  const m = new Map();
  for (const [k, v] of Object.entries(seed(lang))) if (v) m.set(norm(k), v);
  for (const r of db.prepare('SELECT src, dst FROM ui_translations WHERE lang=?').all(lang)) if (r.dst) m.set(r.src, r.dst);
  cache.set(lang, m);
  return m;
}
function save(lang, pairs, source = 'ai') {
  const st = db.prepare(`INSERT INTO ui_translations (lang, src, dst, source, updated_at) VALUES (?,?,?,?,datetime('now'))
    ON CONFLICT(lang, src) DO UPDATE SET dst=excluded.dst, source=excluded.source, updated_at=excluded.updated_at`);
  db.transaction(() => { for (const [k, v] of pairs) if (k && v) st.run(lang, norm(k), String(v).trim(), source); })();
  cache.delete(lang);
}
function clear(lang, source) {
  db.prepare('DELETE FROM ui_translations WHERE lang=?' + (source ? ' AND source=?' : '')).run(...(source ? [lang, source] : [lang]));
  cache.delete(lang);
}

// ---------- HTML translation ----------
const SKIP = new Set(['script', 'style', 'textarea', 'pre', 'code', 'svg']);
const ATTRS = /\s(placeholder|title|aria-label|data-tip|alt|data-confirm|data-l-\w+|data-ok)="([^"]*)"/g;
const NUM = /\d+(?:[.,\u00a0]\d+)*/g;
const plural = (n, f) => { // Russian forms: 1 лид, 2 лида, 5 лидов
  const v = Number(String(n).replace(/[,\u00a0]/g, ''));
  if (!Number.isInteger(v)) return f[1] || f[0];
  const a = v % 100, b = v % 10;
  return a > 10 && a < 20 ? f[2] || f[1] : b === 1 ? f[0] : b > 1 && b < 5 ? f[1] : f[2] || f[1];
};
function putNumbers(dst, nums) {
  let i = 0, last = nums[0];
  return dst.replace(/#(\d?)|\[([^\[\]|]+(?:\|[^\[\]|]+)+)\]/g, (a, idx, forms) => {
    if (forms) return plural(last, forms.split('|'));
    last = nums[idx ? idx - 1 : i++] ?? '';
    return last;
  });
}
const patterns = new WeakMap(); // dictionary → compiled "{}" phrases, longest first
function patternsOf(m) {
  let p = patterns.get(m);
  if (!p) {
    p = [...m].filter(([k]) => k.includes('{}')).sort((a, b) => b[0].length - a[0].length).map(([k, v]) => {
      const parts = k.split('{}');
      return { start: parts[0].split('#')[0], end: parts[parts.length - 1].split('#').pop(), re: new RegExp('^' + parts.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/#/g, '(\\d+(?:[.,]\\d+)*)')).join('(.+?)') + '$', 'u'), kinds: k.match(/\{\}|#/g), dst: v };
    });
    patterns.set(m, p);
  }
  return p;
}
function lookup(m, raw, depth = 0) {
  const k = norm(raw);
  if (!k || !/\p{L}/u.test(k)) return null;
  const exact = m.get(k);
  if (exact) return exact;
  if (k.length > 400) return null;
  const nums = k.match(NUM);
  if (nums) { const t = m.get(k.replace(NUM, '#')); if (t) return putNumbers(t, nums); }
  for (const p of patternsOf(m)) {
    if (!k.startsWith(p.start) || !k.endsWith(p.end)) continue;
    const r = k.match(p.re);
    if (!r) continue;
    const n = [], txt = [];
    p.kinds.forEach((x, i) => (x === '#' ? n : txt).push(r[i + 1]));
    let j = 0;
    // numbers first: the inserted text may itself contain "#"
    return putNumbers(p.dst, n).replace(/\{(\d?)\}/g, (a, idx) => { const v = txt[idx ? idx - 1 : j++] ?? ''; return (depth < 3 && lookup(m, v, depth + 1)) || v; });
  }
  return null;
}
// One phrase, for texts that do not go through an HTML page (JSON answers)
const text = (s, lang) => (lang && lang !== 'en' && lookup(dict(lang), s)) || s;
const CONFIRM = /(\b(?:confirm|alert)\(')([^'\\]+)('\))/g; // onclick="return confirm('Delete?')"
function translateHtml(html, lang) {
  if (!lang || lang === 'en' || typeof html !== 'string') return html;
  const m = dict(lang);
  if (!m.size) return html;
  const attrs = tag => tag.replace(ATTRS, (a, attr, val) => {
    const tr = lookup(m, val);
    return tr ? ` ${attr}="${encAttr(tr)}"` : a;
  }).replace(CONFIRM, (a, open, val, close) => {
    const tr = lookup(m, val);
    return tr ? open + encAttr(tr).replace(/'/g, '’') + close : a;
  });
  // <option>published</option>: the text is also the value that the form sends, so keep it in value=""
  html = html.replace(/<option\b((?:(?!\svalue=)[^<>])*)>([^<]+)(?=<)/gi, (a, rest, txt) => {
    const tr = lookup(m, txt);
    return tr && tr !== norm(txt) ? `<option${rest} value="${encAttr(norm(txt))}">${txt}` : a;
  });
  let skip = null, skipDepth = 0, no = null, noDepth = 0, lastTag = '';
  const out = html.replace(/<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)[^>]*>|[^<]+/g, (tok, name) => {
    if (tok.startsWith('<!--')) return tok;
    if (tok[0] === '<') {
      const n = (name || '').toLowerCase(), closing = tok[1] === '/', selfClose = /\/>$/.test(tok);
      if (skip) { if (n === skip) { if (closing) { if (--skipDepth === 0) skip = null; } else if (!selfClose) skipDepth++; } return tok; }
      if (no) { if (n === no) { if (closing) { if (--noDepth === 0) no = null; } else if (!selfClose) noDepth++; } return tok; }
      if (!closing && SKIP.has(n) && !selfClose) { skip = n; skipDepth = 1; return n === 'textarea' ? attrs(tok) : tok; } // a textarea keeps its text, its placeholder is interface
      if (!closing && /\stranslate="no"/.test(tok) && !selfClose && !/^(input|img|br|hr|meta|link)$/.test(n)) { no = n; noDepth = 1; return tok; }
      lastTag = closing ? '' : tok;
      if (closing || !tok.includes('="')) return tok;
      if (n === 'html') tok = tok.replace(/\slang="[^"]*"/, ` lang="${lang}"`);
      return attrs(tok);
    }
    if (skip || no) return tok;
    if (/^<option\b/i.test(lastTag) && !/\svalue=/.test(lastTag)) return tok; // option text is its value
    const tr = lookup(m, tok);
    if (!tr) return tok;
    const lead = tok.match(/^\s*/)[0], trail = tok.match(/\s*$/)[0];
    return lead + encText(tr) + trail;
  });
  return out;
}

// ---------- texts inside browser scripts ----------
// Scripts of the CMS write UT('English text') or UT('Moved to {}', name). uiClient() prints the function together
// with the translations of every UT('…') found in public/js and in the inline scripts of the templates.
const UT_CALL = /\bUT\('((?:\\.|[^'\\])+)'/g;
let clientList = null;
function clientStrings() {
  if (clientList) return clientList;
  const js = path.join(__dirname, '..', '..', 'public', 'js');
  const files = fs.readdirSync(js).filter(f => f.endsWith('.js')).map(f => path.join(js, f)).concat(walk(VIEWS));
  const set = new Set();
  for (const f of files) for (const x of fs.readFileSync(f, 'utf8').matchAll(UT_CALL)) set.add(x[1].replace(/\\(.)/g, '$1'));
  return (clientList = [...set]);
}
function uiClient(lang) {
  const d = {};
  if (lang && lang !== 'en') { const m = dict(lang); for (const s of clientStrings()) { const t = m.get(norm(s)) || lookup(m, s); if (t) d[s] = t; } }
  return `window.UT=(d=>(s,v)=>(d[s]||s).replace('{}',()=>v??''))(${JSON.stringify(d).replace(/</g, '\\u003c')})`;
}

// Express middleware: translate HTML responses when res.locals.uiLang is not English.
function middleware(req, res, next) {
  const send = res.send, json = res.json;
  res.locals.uiClient = () => uiClient(res.locals.uiLang);
  res.json = function (body) { // messages of the CMS endpoints shown by scripts
    const lang = res.locals.uiLang;
    if (lang && lang !== 'en' && body && typeof body.error === 'string') { const t = lookup(dict(lang), body.error); if (t) body = { ...body, error: t }; }
    return json.call(this, body);
  };
  res.send = function (body) {
    const lang = res.locals.uiLang;
    if (lang && lang !== 'en' && typeof body === 'string' && /^\s*</.test(body) && /html/.test(res.get('Content-Type') || 'text/html')) {
      try { body = translateHtml(body, lang); } catch (e) { console.error('ui-i18n', e.message); }
    }
    return send.call(this, body);
  };
  next();
}

// ---------- collecting the interface strings (for "translate the rest with AI") ----------
function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out); else if (f.name.endsWith('.ejs')) out.push(p);
  }
  return out;
}
const UI_LIT = /^[A-Z¿←→✓✨·•][^<>{}\\]*[\p{L}.!?)…:]$/u;
function collect(scope = 'all') {
  const set = new Set();
  const add = s => { const k = norm(s); if (k.length > 1 && k.length < 1200 && /\p{L}{2}/u.test(k) && !/^[a-z0-9_.\-/:#?=&]+$/.test(k) && !/[<>{};=]|<%/.test(k) && !/[\u0400-\u04ff\u0e01-\u0e3a\u0e40-\u0e5b\u3040-\u9fff]/.test(k)) set.add(k); };
  const dirs = scope === 'site' ? ['v2', 'partials'] : scope === 'admin' ? ['v2/admin', 'admin', 'crm'] : ['v2', 'admin', 'partials', 'crm'];
  for (const d of dirs) {
    const files = walk(path.join(VIEWS, d)).filter(f => scope !== 'site' || !f.includes(path.join('v2', 'admin')));
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      const isAdmin = f.includes(path.sep + 'admin') || f.includes(path.sep + 'crm' + path.sep); // CMS + CRM app
      const html = src.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<%[\s\S]*?%>/g, '\u0000');
      for (const x of html.matchAll(/>([^<>\u0000]+)</g)) add(x[1]);
      for (const x of html.split(/<[^>]*>/)) for (const part of x.split('\u0000')) if (/\p{L}{3}/u.test(part) && part.trim().length < 300) add(part);
      if (isAdmin) for (const x of src.matchAll(CONFIRM)) if (!x[2].includes('<%')) add(x[2]);
      for (const x of html.matchAll(/\s(?:placeholder|title|aria-label|data-tip|alt|data-confirm)="([^"\u0000]+)"/g)) add(x[1]);
      // string literals inside EJS code: ternaries "R ? 'ru' : 'en'" (EN side) and, in admin views, label-like literals
      for (const code of src.matchAll(/<%[=-]?([\s\S]*?)%>/g)) {
        const c = code[1];
        for (const x of c.matchAll(/\?\s*(['"`])((?:\\.|(?!\1).)*?)\1\s*:\s*(['"`])((?:\\.|(?!\3).)*?)\3/g)) { if (!x[4].includes('${')) add(x[4].replace(/\\(.)/g, '$1')); }
        if (isAdmin) for (const x of c.matchAll(/(['"])((?:\\.|(?!\1).){2,200}?)\1/g)) { const s = x[2].replace(/\\(.)/g, '$1'); if (UI_LIT.test(s) && /[a-z]/.test(s) && !s.includes('${')) add(s); }
      }
    }
  }
  if (scope !== 'site') {
    for (const h of Object.values(require('./admin-help'))) { add(h.title); for (const s of h.steps || []) add(s); for (const s of h.tips || []) add(s); }
    for (const s of clientStrings()) if (/\p{L}{2}/u.test(s)) set.add(norm(s));
  }
  return [...set];
}
// RU pages of the site carry their own Russian in the templates, so for RU only the CMS phrases count
const collected = {};
function strings(lang) { const sc = lang === 'ru' ? 'admin' : 'all'; return collected[sc] || (collected[sc] = collect(sc)); }
function stats(lang) {
  const all = strings(lang), m = dict(lang);
  const done = all.filter(s => m.has(s)).length;
  const ai = db.prepare("SELECT COUNT(*) n FROM ui_translations WHERE lang=? AND source='ai'").get(lang).n;
  return { total: all.length, done, missing: all.length - done, ai, pct: all.length ? Math.round(done / all.length * 100) : 100 };
}
const missing = lang => { const m = dict(lang); return strings(lang).filter(s => !m.has(s)); };

// Background AI job: translate missing interface strings for one language
const job = { running: false, lang: null, done: 0, total: 0, errors: 0, last: '', stop: false };
async function aiFill(lang, ai) {
  if (job.running) return job;
  const list = missing(lang);
  Object.assign(job, { running: true, lang, done: 0, total: list.length, errors: 0, last: '', stop: false });
  (async () => {
    for (let i = 0; i < list.length && !job.stop; i += 80) {
      const batch = list.slice(i, i + 80);
      try {
        const out = await ai.translateUi(batch, lang);
        save(lang, batch.map((s, j) => [s, out[j]]).filter(([, v]) => v), 'ai');
      } catch (e) { job.errors++; job.last = e.message; if (e.status === 400) break; }
      job.done = Math.min(list.length, i + batch.length);
    }
    job.running = false;
  })();
  return job;
}

module.exports = { translateHtml, text, uiClient, middleware, dict, save, clear, collect, strings, stats, missing, aiFill, job, norm };
