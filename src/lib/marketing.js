// Marketing: shared helpers for ad feeds, portal feeds, autoposting and share images.
// Settings: `marketing_config` (JSON, safe to show) and `marketing_secrets` (JSON, tokens — never shown in full).
// Admin → Marketing.
const crypto = require('crypto');
const { db, getSettings, setSetting } = require('../db');
const { DICT } = require('../i18n');
const { money } = require('./util');

db.exec(`
-- one row per (listing, event, channel): drafts waiting for approval, queued, sent, failed
CREATE TABLE IF NOT EXISTS social_posts (
  id INTEGER PRIMARY KEY,
  listing_id INTEGER REFERENCES listings(id) ON DELETE CASCADE,
  event TEXT NOT NULL,                 -- new | price_drop | manual
  channel TEXT NOT NULL,               -- telegram | facebook | instagram | line
  lang TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'draft',-- draft | queued | sending | sent | error | skipped
  text TEXT,
  ai INTEGER DEFAULT 0,
  external_id TEXT, external_url TEXT, error TEXT, tries INTEGER DEFAULT 0,
  old_price INTEGER, new_price INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_social_posts_status ON social_posts(status);
-- last price the autoposter has seen, to detect price drops made anywhere (CMS, import, MCP)
CREATE TABLE IF NOT EXISTS listing_price_seen (
  listing_id INTEGER PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  price_sale INTEGER, price_rent INTEGER, status TEXT,
  seen_at TEXT DEFAULT (datetime('now'))
);
`);

const CHANNELS = ['telegram', 'facebook', 'instagram', 'line'];
const CHANNEL_NAME = { telegram: 'Telegram channel', facebook: 'Facebook page', instagram: 'Instagram', line: 'LINE Official Account' };
const PORTALS = {
  ddproperty: { name: 'DDproperty (PropertyGuru)', site: 'https://www.ddproperty.com' },
  fazwaz: { name: 'FazWaz', site: 'https://www.fazwaz.com' },
  hipflat: { name: 'Hipflat', site: 'https://www.hipflat.com' },
  generic: { name: 'Other portals (Kyero-style XML)', site: '' },
};

const DEFAULT_CONFIG = {
  // autoposting
  autopost_on: false,
  mode: 'approve',               // approve = drafts wait for a click; auto = send right away
  on_new: true, on_price_drop: true, min_drop_pct: 1,
  min_photos: 1, max_photos: 8, use_ai: true, hashtags: '#Pattaya #PattayaRealEstate #Jomtien #ThailandProperty',
  since: '',                     // only listings published after this moment are "new"
  channels: {
    telegram: { on: false, chat_id: '', lang: 'ru' },
    facebook: { on: false, page_id: '', page_name: '', lang: 'en' },
    instagram: { on: false, ig_user_id: '', ig_username: '', lang: 'en' },
    line: { on: false, lang: 'en', bot_name: '' },
  },
  // feeds
  feeds_include_reserved: true,
  utm: true,
  portals: {
    ddproperty: { on: false, scope: 'all', agent_id: '' },
    fazwaz: { on: false, scope: 'all', agent_id: '' },
    hipflat: { on: false, scope: 'all', agent_id: '' },
    generic: { on: false, scope: 'all', agent_id: '' },
  },
};

function readJson(key) { try { return JSON.parse(getSettings()[key] || '{}'); } catch { return {}; } }
function config() {
  const c = readJson('marketing_config');
  const out = { ...DEFAULT_CONFIG, ...c };
  out.channels = Object.fromEntries(CHANNELS.map(k => [k, { ...DEFAULT_CONFIG.channels[k], ...(c.channels || {})[k] }]));
  out.portals = Object.fromEntries(Object.keys(PORTALS).map(k => [k, { ...DEFAULT_CONFIG.portals[k], ...(c.portals || {})[k] }]));
  return out;
}
function saveConfig(patch) {
  const c = config();
  const next = { ...c, ...patch };
  if (patch.channels) next.channels = Object.fromEntries(CHANNELS.map(k => [k, { ...c.channels[k], ...(patch.channels[k] || {}) }]));
  if (patch.portals) next.portals = Object.fromEntries(Object.keys(PORTALS).map(k => [k, { ...c.portals[k], ...(patch.portals[k] || {}) }]));
  setSetting('marketing_config', JSON.stringify(next));
  return next;
}
// telegram_token, fb_page_token, fb_user_token, line_token
function secrets() { return readJson('marketing_secrets'); }
function saveSecrets(patch) {
  const s = { ...secrets(), ...patch };
  for (const k of Object.keys(s)) if (s[k] === '' || s[k] == null) delete s[k];
  setSetting('marketing_secrets', JSON.stringify(s));
}
const masked = v => (v ? '…' + String(v).slice(-4) : '');

// Secret part of all feed URLs, so competitors can't simply download the whole catalogue.
function feedKey() {
  let k = getSettings().feeds_key;
  if (!k) { k = crypto.randomBytes(9).toString('base64url'); setSetting('feeds_key', k); }
  return k;
}
function newFeedKey() { const k = crypto.randomBytes(9).toString('base64url'); setSetting('feeds_key', k); return k; }

// Public address of the site for links in feeds and posts made outside a request (the worker).
function publicBase(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/+$/, '');
  if (req) {
    const b = `${req.protocol}://${req.get('host')}`;
    if (!/localhost|127\.0\.0\.1/.test(b) && getSettings().public_base_url !== b) setSetting('public_base_url', b);
    return b;
  }
  return (getSettings().public_base_url || 'http://localhost:' + (process.env.PORT || 3000)).replace(/\/+$/, '');
}

// ---------- listing data in one shape for feeds and posts ----------
const LISTING_SQL = `SELECT l.*, a.slug AS area_slug, a.name_en AS area_en, a.name_ru AS area_ru, p.name AS project_name, p.slug AS project_slug, p.completion_year AS project_year,
  u.name AS agent_name, u.email AS agent_email, u.phone AS agent_phone
  FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN projects p ON p.id=l.project_id LEFT JOIN users u ON u.id=l.agent_id`;

function photosOf(id, n = 20) {
  return db.prepare('SELECT id, file FROM listing_photos WHERE listing_id=? ORDER BY sort, id LIMIT ?').all(id, n);
}
function getListing(id) { return db.prepare(LISTING_SQL + ' WHERE l.id=?').get(id); }
function feedListings({ includeReserved = config().feeds_include_reserved, scope = 'all' } = {}) {
  const st = includeReserved ? `('published','reserved')` : `('published')`;
  const extra = scope === 'exclusive' ? ' AND l.exclusive=1' : scope === 'featured' ? ' AND (l.featured=1 OR l.exclusive=1)' : '';
  return db.prepare(LISTING_SQL + ` WHERE l.status IN ${st}${extra} ORDER BY l.id DESC`).all();
}

const typeName = (t, lang = 'en') => DICT.type[t]?.[lang] || DICT.type[t]?.en || t;
const areaName = (l, lang = 'en') => (lang === 'ru' ? l.area_ru || l.area_en : l.area_en) || 'Pattaya';
const titleOf = (l, lang = 'en') => (lang === 'ru' ? l.title_ru || l.title_en : l.title_en) || '';
const descrOf = (l, lang = 'en') => (lang === 'ru' ? l.description_ru || l.description_en : l.description_en) || '';
const isRent = l => l.deal === 'rent' || (!l.price_sale && l.price_rent);
const mainPrice = l => (isRent(l) ? l.price_rent : l.price_sale) || null;
function priceLabel(l, lang = 'en', settings = getSettings()) {
  const parts = [];
  if (l.deal !== 'rent' && l.price_sale) parts.push(money(l.price_sale, 'THB', settings));
  if (l.deal !== 'sale' && l.price_rent) parts.push(money(l.price_rent, 'THB', settings) + (lang === 'ru' ? '/мес' : '/mo'));
  return parts.join(' · ');
}
function factsLine(l, lang = 'en') {
  const R = lang === 'ru';
  const out = [];
  if (l.type !== 'land') out.push(l.bedrooms ? (R ? `${l.bedrooms} спал.` : `${l.bedrooms} bed${l.bedrooms > 1 ? 's' : ''}`) : (R ? 'Студия' : 'Studio'));
  if (l.area_sqm) out.push(`${Math.round(l.area_sqm)} m²`);
  else if (l.land_sqm) out.push(`${Math.round(l.land_sqm)} m²`);
  out.push(areaName(l, lang));
  return out.join(' · ');
}
const langPrefix = lang => (lang === 'en' ? '' : '/' + lang);
function listingUrl(l, lang, base, utm) {
  const u = `${base}${langPrefix(lang)}/property/${l.slug}`;
  if (!utm) return u;
  return u + '?' + new URLSearchParams({ utm_source: utm.source, utm_medium: utm.medium || 'social', utm_campaign: utm.campaign || 'autopost' });
}
// JPEG copies of photos (Instagram, LINE, Meta and Google only accept JPEG/PNG; our originals are WebP)
const photoJpg = (base, photoId, variant = '') => `${base}/media/photo/${photoId}${variant ? '-' + variant : ''}.jpg`;
const ogJpg = (base, kind, id, lang = 'en') => `${base}/media/og/${kind}/${id}${lang === 'en' ? '' : '-' + lang}.jpg`;

module.exports = {
  CHANNELS, CHANNEL_NAME, PORTALS, config, saveConfig, secrets, saveSecrets, masked,
  feedKey, newFeedKey, publicBase, getListing, feedListings, photosOf,
  typeName, areaName, titleOf, descrOf, isRent, mainPrice, priceLabel, factsLine, listingUrl, photoJpg, ogJpg,
};
