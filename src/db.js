// SQLite database: schema, migrations and small query helpers.
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'site.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'agent',          -- admin | agent
  phone TEXT, whatsapp TEXT, line_id TEXT, languages TEXT, photo TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name_en TEXT NOT NULL, name_ru TEXT,
  intro_en TEXT, intro_ru TEXT,
  seo_en TEXT, seo_ru TEXT,
  lat REAL, lng REAL,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL,
  developer TEXT,
  stage TEXT DEFAULT 'ready',                  -- ready | under_construction | off_plan
  completion_year INTEGER,
  floors INTEGER, units INTEGER,
  price_from INTEGER,
  facilities TEXT DEFAULT '[]',
  description_en TEXT, description_ru TEXT,
  cover TEXT,
  lat REAL, lng REAL,
  featured INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY,
  ref TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  deal TEXT NOT NULL DEFAULT 'sale',            -- sale | rent | both
  type TEXT NOT NULL DEFAULT 'condo',           -- condo | house | villa | townhouse | land | commercial
  status TEXT NOT NULL DEFAULT 'draft',         -- draft | published | reserved | sold | rented
  title_en TEXT NOT NULL, title_ru TEXT,
  description_en TEXT, description_ru TEXT,
  price_sale INTEGER, price_rent INTEGER, price_old INTEGER,
  bedrooms INTEGER DEFAULT 0, bathrooms INTEGER DEFAULT 1,
  area_sqm REAL, land_sqm REAL,
  floor INTEGER, floors_total INTEGER,
  ownership TEXT DEFAULT 'foreign',             -- foreign | thai | company | leasehold
  view TEXT,                                    -- sea | city | pool | garden | mountain
  furnished TEXT DEFAULT 'full',                -- full | partial | none
  pet_friendly INTEGER DEFAULT 0,
  amenities TEXT DEFAULT '[]',
  area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  agent_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  lat REAL, lng REAL,
  video_url TEXT, tour_url TEXT,
  featured INTEGER DEFAULT 0, hot INTEGER DEFAULT 0, exclusive INTEGER DEFAULT 0,
  rental_yield REAL,
  meta_title TEXT, meta_description TEXT,
  views INTEGER DEFAULT 0,
  owner_name TEXT, owner_phone TEXT, internal_note TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_listings_search ON listings(status, deal, type, area_id);
CREATE INDEX IF NOT EXISTS ix_listings_project ON listings(project_id, status);

CREATE TABLE IF NOT EXISTS listing_photos (
  id INTEGER PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  file TEXT NOT NULL,
  sort INTEGER DEFAULT 0
);
-- cover photo + photo count are looked up per listing on every list page: without this index each lookup scans all photos
CREATE INDEX IF NOT EXISTS ix_listing_photos_listing ON listing_photos(listing_id, sort, id);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY,
  kind TEXT DEFAULT 'enquiry',                  -- enquiry | viewing | valuation | list_property | callback
  name TEXT, phone TEXT, email TEXT, messenger TEXT, message TEXT,
  listing_id INTEGER REFERENCES listings(id) ON DELETE SET NULL,
  page_url TEXT, lang TEXT,
  utm_source TEXT, utm_medium TEXT, utm_campaign TEXT, utm_term TEXT, utm_content TEXT,
  gclid TEXT, fbclid TEXT, referrer TEXT,
  status TEXT DEFAULT 'new',                    -- new | in_progress | won | lost | spam
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  forwarded TEXT,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

// Lightweight migrations: add columns that newer versions need.
function addColumn(table, col, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
addColumn('areas', 'faq_en', "TEXT DEFAULT '[]'");
addColumn('areas', 'faq_ru', "TEXT DEFAULT '[]'");

// SEO: per-entity overrides (EN fields of listings reuse the old meta_title / meta_description columns)
for (const [t, cols] of Object.entries({
  listings: ['meta_title_ru', 'meta_description_ru', 'h1_en', 'h1_ru', 'canonical', 'og_image', 'schema_json'],
  projects: ['meta_title_en', 'meta_title_ru', 'meta_description_en', 'meta_description_ru', 'h1_en', 'h1_ru', 'canonical', 'og_image', 'schema_json'],
})) for (const c of cols) addColumn(t, c, 'TEXT');
addColumn('listings', 'noindex', 'INTEGER DEFAULT 0');
// Thai texts (AI → EN/RU/TH descriptions; used by portals/feeds, shown on the site once Thai is enabled)
addColumn('listings', 'title_th', 'TEXT');
addColumn('listings', 'description_th', 'TEXT');
addColumn('projects', 'noindex', 'INTEGER DEFAULT 0');
// Thai version of the site (/th/): texts and SEO fields per language; empty → English is shown
for (const [t, cols] of Object.entries({
  listings: ['meta_title_th', 'meta_description_th', 'h1_th'],
  projects: ['description_th', 'meta_title_th', 'meta_description_th', 'h1_th'],
  areas: ['name_th', 'intro_th', 'seo_th'],
})) for (const c of cols) addColumn(t, c, 'TEXT');
addColumn('areas', 'faq_th', "TEXT DEFAULT '[]'");
addColumn('users', 'ui_lang', 'TEXT'); // CMS interface language (en | ru | th), account menu → Language
addColumn('users', 'ui_mode', 'TEXT'); // CMS view: basic | pro, empty = by role (src/lib/admin-mode.js)
{ // Thai names of the standard Pattaya districts (only where empty)
  const TH = { jomtien: 'จอมเทียน', pratumnak: 'เขาพระตำหนัก', wongamat: 'วงศ์อมาตย์', 'central-pattaya': 'พัทยากลาง', 'north-pattaya': 'พัทยาเหนือ',
    'south-pattaya': 'พัทยาใต้', 'east-pattaya': 'พัทยาตะวันออก', naklua: 'นาเกลือ', 'na-jomtien': 'นาจอมเทียน', 'bang-saray': 'บางเสร่',
    'huay-yai': 'ห้วยใหญ่', mabprachan: 'มาบประชัน และโป่ง', banglamung: 'บางละมุง', sattahip: 'สัตหีบ', sriracha: 'ศรีราชา' };
  const st = db.prepare("UPDATE areas SET name_th=? WHERE slug=? AND (name_th IS NULL OR name_th='')");
  for (const [slug, name] of Object.entries(TH)) st.run(name, slug);
}

addColumn('projects', 'updated_at', 'TEXT');

db.exec(`
-- SEO override for any public URL (path without the language prefix, e.g. /buy/condo/jomtien)
CREATE TABLE IF NOT EXISTS seo_pages (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL,
  lang TEXT NOT NULL,
  title TEXT, description TEXT, h1 TEXT,
  intro TEXT, text_html TEXT,
  canonical TEXT, robots TEXT,
  og_title TEXT, og_description TEXT, og_image TEXT,
  schema_json TEXT,
  in_sitemap INTEGER DEFAULT 1, priority REAL, changefreq TEXT,
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE(path, lang)
);
-- what changed through the MCP server / AI (audit trail shown in Admin → SEO → Claude & MCP)
CREATE TABLE IF NOT EXISTS change_log (
  id INTEGER PRIMARY KEY,
  source TEXT, action TEXT, target TEXT, detail TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
-- 301/302 redirects; from_path is stored decoded (UTF-8), without trailing slash
CREATE TABLE IF NOT EXISTS redirects (
  id INTEGER PRIMARY KEY,
  from_path TEXT UNIQUE NOT NULL,
  to_path TEXT NOT NULL,
  code INTEGER NOT NULL DEFAULT 301,
  note TEXT,
  hits INTEGER DEFAULT 0,
  last_hit TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

const DEFAULT_SETTINGS = {
  company_name: 'Goodwin Properties',
  tagline_en: 'Your trusted real estate partner in Pattaya',
  tagline_ru: 'Ваш надёжный партнёр по недвижимости в Паттайе',
  tagline_th: 'พาร์ทเนอร์อสังหาริมทรัพย์ที่คุณไว้ใจได้ในพัทยา',
  site_langs: 'en,ru,th', // Admin → Settings → Languages
  admin_lang: 'en',
  phone: '+66 83 633 3300',
  whatsapp: '66836333300',
  line_id: '@realgoodwin',
  telegram: '',
  email: 'info@realgoodwin.com',
  address: '29/1124 Riviera Jomtien CU17, Moo 12, Nongprue, Banglamung, Chonburi 20150',
  facebook: 'https://www.facebook.com/realgoodwin.thai',
  instagram: 'https://www.instagram.com/realgoodwin.thai/',
  youtube: '',
  google_rating: '4.9',
  google_reviews: '120',
  founded: '2014',
  years: String(new Date().getFullYear() - 2014),
  rate_USD: '0.0295',
  rate_EUR: '0.0272',
  rate_RUB: '2.65',
  rate_CNY: '0.214',
  kommo_webhook: '',
  telegram_bot_token: '',
  telegram_chat_id: '',
  gtm_id: '',
  meta_pixel_id: '',
  head_code: '',
  // General (Admin → Settings → General)
  timezone: 'Asia/Bangkok',
  date_format: 'DD.MM.YYYY',
  time_format: '24h',
  default_currency: 'THB',
  session_hours: '12',
  admin_per_page: '50',
  listing_default_status: 'draft',
  listing_default_deal: 'sale',
  listing_default_type: 'condo',
  // SEO (Admin → SEO)
  seo_title_suffix: ' | Goodwin Properties',
  seo_noindex_filters: '1',
  seo_sitemap_listings: '1',
  seo_sitemap_sold: '0',
  seo_sitemap_landings: '1',
  seo_sitemap_images: '1',
  robots_txt: '',
  google_site_verification: '',
  yandex_verification: '',
  bing_verification: '',
  og_default_image: '',
  twitter_site: '',
  // AI (Claude API) for SEO texts and translations
  anthropic_api_key: '',
  ai_model: 'claude-opus-5-5',
  ai_effort: 'low',
  // MCP server (/mcp) for Claude and other AI clients
  mcp_token: '',
  mcp_readonly: '0',
};
const insSetting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES (?,?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insSetting.run(k, v);

function getSettings() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
}

module.exports = { db, getSettings, setSetting, DATA_DIR };
