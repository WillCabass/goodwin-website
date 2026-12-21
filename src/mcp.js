// MCP server: lets Claude (claude.ai custom connector, Claude Desktop, Claude Code) or any MCP client
// manage SEO and content of the site. Endpoint: POST /mcp (Streamable HTTP, stateless).
// Auth: "Authorization: Bearer <token>" — token from Admin → AI → Claude chat & MCP (or env MCP_TOKEN).
const crypto = require('crypto');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');
const { db, getSettings, setSetting } = require('./db');
const { DICT, LANGS } = require('./i18n');
const SEO = require('./lib/seo');
const redirects = require('./lib/redirects');
const { slugify } = require('./lib/util');
const { sitemapEntries } = require('./routes/seo');
const adminSeo = require('./routes/admin-seo');

const PKG = require('../package.json');
const logAs = (source, action, target, detail) => {
  try { db.prepare('INSERT INTO change_log (source, action, target, detail) VALUES (?,?,?,?)').run(source, action, String(target), detail ? JSON.stringify(detail).slice(0, 2000) : null); } catch {}
};
const ok = data => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });
const fail = msg => ({ content: [{ type: 'text', text: msg }], isError: true });
const wrap = fn => async (args) => { try { return await fn(args || {}); } catch (e) { return fail('Error: ' + e.message); } };
const langEnum = z.enum(['en', 'ru', 'th']);
const RO = { readOnlyHint: true, openWorldHint: false };
const RW = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

function token() { return (process.env.MCP_TOKEN || getSettings().mcp_token || '').trim(); }
function authorized(req) {
  const t = token();
  if (!t) return false;
  // "Authorization: Bearer <t>", "Authorization: <t>" or "x-api-key: <t>" (claude.ai "API key" sign-in may send any of these)
  const auth = String(req.get('authorization') || '').trim();
  const got = (auth.replace(/^Bearer\s+/i, '') || String(req.get('x-api-key') || '')).trim();
  const a = Buffer.from(got), b = Buffer.from(t);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const LISTING_EDITABLE = ['title_en', 'title_ru', 'description_en', 'description_ru', 'meta_title', 'meta_title_ru', 'meta_description', 'meta_description_ru', 'h1_en', 'h1_ru', 'canonical', 'og_image', 'schema_json', 'noindex', 'slug'];
const PROJECT_EDITABLE = ['description_en', 'description_ru', 'meta_title_en', 'meta_title_ru', 'meta_description_en', 'meta_description_ru', 'h1_en', 'h1_ru', 'canonical', 'og_image', 'schema_json', 'noindex', 'slug'];
const AREA_EDITABLE = ['name_ru', 'intro_en', 'intro_ru', 'seo_en', 'seo_ru', 'faq_en', 'faq_ru'];

function findListing(idOrRef) {
  const k = String(idOrRef).trim();
  return db.prepare('SELECT * FROM listings WHERE id=? OR ref=? OR slug=?').get(/^\d+$/.test(k) ? Number(k) : -1, k, k);
}
function movedAll(oldPath, newPath, note) {
  db.prepare('UPDATE seo_pages SET path=? WHERE path=?').run(newPath, oldPath);
  for (const l of LANGS) { const pre = l === 'en' ? '' : '/' + l; redirects.moved(pre + oldPath, pre + newPath, note); }
}
function applyUpdate(table, row, fields, allowed, urlPrefix) {
  const v = {};
  for (const [k, x] of Object.entries(fields)) {
    if (!allowed.includes(k) || x === undefined) continue;
    if (k === 'noindex') v[k] = x ? 1 : 0;
    else if (k === 'slug') { const s = slugify(x); if (!s) throw new Error('Empty slug'); v.slug = s; }
    else v[k] = x === null || String(x).trim() === '' ? null : String(x);
  }
  if (v.schema_json) JSON.parse(v.schema_json);
  if (!Object.keys(v).length) throw new Error('Nothing to update. Editable fields: ' + allowed.join(', '));
  if (v.slug && v.slug !== row.slug) {
    if (db.prepare(`SELECT id FROM ${table} WHERE slug=? AND id<>?`).get(v.slug, row.id)) throw new Error('Slug already used: ' + v.slug);
    movedAll(urlPrefix + row.slug, urlPrefix + v.slug, `auto: ${table} URL changed (MCP)`);
  } else delete v.slug;
  const extra = table === 'listings' || table === 'projects' ? ", updated_at=datetime('now')" : '';
  db.prepare(`UPDATE ${table} SET ${Object.keys(v).map(k => `${k}=@${k}`).join(',')}${extra} WHERE id=@id`).run({ ...v, id: row.id });
  return v;
}
const listingOut = (l, full) => ({
  id: l.id, ref: l.ref, url: '/property/' + l.slug, status: l.status, deal: l.deal, type: l.type,
  price_sale_thb: l.price_sale, price_rent_thb: l.price_rent, bedrooms: l.bedrooms, size_sqm: l.area_sqm, area: l.area_name_en,
  title_en: l.title_en, title_ru: l.title_ru,
  ...(full ? {
    description_en: l.description_en, description_ru: l.description_ru, bathrooms: l.bathrooms, floor: l.floor, view: l.view, furnished: l.furnished,
    ownership: l.ownership, amenities: JSON.parse(l.amenities || '[]'), project: l.project_name,
  } : {}),
  seo: { meta_title: l.meta_title, meta_title_ru: l.meta_title_ru, meta_description: l.meta_description, meta_description_ru: l.meta_description_ru, h1_en: l.h1_en, h1_ru: l.h1_ru, noindex: !!l.noindex, canonical: l.canonical, ...(full ? { og_image: l.og_image, schema_json: l.schema_json } : {}) },
});

// opts (used by the built-in CMS assistant): { readonly, source } — source is written to the change log.
function buildServer(baseUrl, opts = {}) {
  const settings = getSettings();
  const readonly = opts.readonly ?? settings.mcp_readonly === '1';
  const log = (action, target, detail) => logAs(opts.source || 'mcp', action, target, detail);
  const server = new McpServer({ name: 'goodwin-cms', version: PKG.version }, {
    instructions: `CMS of ${settings.company_name} (real estate agency, Pattaya). Site languages: English at /, Russian at /ru/. Prices are in THB.
SEO priority: per-URL override (update_page_seo) > listing/project SEO fields > templates (update_seo_settings) > defaults.
Paths in tools are WITHOUT the /ru prefix; pick the language with "lang". Titles ≤ 60 chars, descriptions 140–160 chars.
Changing a slug creates 301 redirects automatically. Use only facts from the data; never invent prices, sizes or amenities.${readonly ? '\nThis connection is READ-ONLY: write tools are disabled.' : ''}`,
  });
  const tool = (name, cfg, fn, write = false) => { if (write && readonly) return; server.registerTool(name, { ...cfg, annotations: write ? RW : RO }, wrap(fn)); };

  // ---------- overview & audit ----------
  tool('site_overview', { title: 'Site overview', description: 'Counts of listings/projects/areas/redirects, SEO settings summary and site URL.' }, () => {
    const c = sql => db.prepare(sql).get().n;
    return ok({
      site: baseUrl, company: settings.company_name, languages: LANGS,
      listings: { published: c(`SELECT COUNT(*) n FROM listings WHERE status='published'`), reserved: c(`SELECT COUNT(*) n FROM listings WHERE status='reserved'`), sold_or_rented: c(`SELECT COUNT(*) n FROM listings WHERE status IN ('sold','rented')`), draft: c(`SELECT COUNT(*) n FROM listings WHERE status='draft'`) },
      projects: c('SELECT COUNT(*) n FROM projects'), areas: db.prepare('SELECT slug, name_en FROM areas ORDER BY sort').all(),
      property_types: Object.keys(DICT.type), redirects: c('SELECT COUNT(*) n FROM redirects'), url_overrides: c('SELECT COUNT(*) n FROM seo_pages'),
      seo: { title_suffix: settings.seo_title_suffix, noindex_filtered_urls: settings.seo_noindex_filters === '1', staging_noindex: /^(1|true|yes)$/i.test(process.env.NOINDEX || '') },
      readonly,
    });
  });
  tool('seo_audit', { title: 'SEO audit', description: 'Run the SEO audit: duplicate titles, missing Russian texts, thin descriptions, listings without photos, long meta, areas without SEO text, broken redirects. Returns counts and up to `limit` examples per issue.', inputSchema: { limit: z.number().int().min(1).max(200).default(20) } },
    ({ limit }) => ok(adminSeo.audit().map(i => ({ issue: i.key, label: i.label, count: i.rows.length, hint: i.hint, examples: i.rows.slice(0, limit) }))));

  // ---------- pages / URL overrides ----------
  tool('list_pages', { title: 'List site URLs', description: 'Public URLs (home, static pages, buy/rent landings by type and area, collections, projects) with their manual SEO overrides. Filter by text or kind.', inputSchema: { query: z.string().optional(), kind: z.enum(['home', 'page', 'search', 'collection', 'project', 'edited']).optional(), limit: z.number().int().min(1).max(500).default(100) } },
    ({ query, kind, limit }) => {
      const ov = {};
      for (const o of db.prepare('SELECT path, lang, title, description, h1, robots FROM seo_pages').all()) (ov[o.path] ||= {})[o.lang] = o;
      const paths = new Set(sitemapEntries().map(e => e.path).filter(p => !p.startsWith('/property/')));
      Object.keys(ov).forEach(p => paths.add(p));
      let rows = [...paths].map(p => ({ path: p, kind: adminSeo.kindOf(p), overrides: ov[p] || null }));
      if (kind === 'edited') rows = rows.filter(r => r.overrides); else if (kind) rows = rows.filter(r => r.kind === kind);
      if (query) rows = rows.filter(r => r.path.includes(query.toLowerCase()));
      return ok({ total: rows.length, rows: rows.slice(0, limit) });
    });
  tool('get_page_seo', { title: 'Get SEO of a URL', description: 'What a page outputs now (status, title, description, H1, robots, canonical) and its manual overrides, for both languages. Path without /ru prefix, e.g. /buy/condo/jomtien.', inputSchema: { path: z.string() } },
    async ({ path }) => {
      const p = SEO.splitLang(path, LANGS).path, out = { path: p, redirect: redirects.resolve(p) };
      for (const l of LANGS) out[l] = { live: await adminSeo.livePreview(p, l), override: SEO.getOverride(p, l) };
      return ok(out);
    });
  tool('update_page_seo', { title: 'Set SEO of a URL', description: 'Set manual SEO for any public URL in one language. Only the fields you pass change; pass "" to clear a field. text_html is shown below the listings on search pages (or at the bottom of other pages); intro under the H1 on search pages. Title is used exactly (no suffix).', inputSchema: {
    path: z.string(), lang: langEnum,
    title: z.string().optional(), description: z.string().optional(), h1: z.string().optional(), intro: z.string().optional(), text_html: z.string().optional(),
    canonical: z.string().optional(), robots: z.enum(['', ...SEO.ROBOTS]).optional(), og_title: z.string().optional(), og_description: z.string().optional(), og_image: z.string().optional(),
    schema_json: z.string().optional().describe('JSON-LD object as a JSON string'), in_sitemap: z.boolean().optional(), priority: z.number().min(0).max(1).optional(), changefreq: z.enum(['', 'always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never']).optional(),
  } }, ({ path, lang, ...patch }) => {
    const p = SEO.splitLang(path, LANGS).path;
    const row = SEO.upsertPageOverride(p, lang, patch);
    log('update_page_seo', `${lang} ${p}`, patch);
    return ok({ saved: true, path: p, lang, override: row });
  }, true);
  tool('reset_page_seo', { title: 'Reset SEO of a URL', description: 'Remove all manual SEO of a URL (both languages or one) so it uses templates again.', inputSchema: { path: z.string(), lang: langEnum.optional() } }, ({ path, lang }) => {
    const p = SEO.splitLang(path, LANGS).path;
    const n = lang ? db.prepare('DELETE FROM seo_pages WHERE path=? AND lang=?').run(p, lang).changes : db.prepare('DELETE FROM seo_pages WHERE path=?').run(p).changes;
    log('reset_page_seo', p, { lang });
    return ok({ removed: n });
  }, true);

  // ---------- listings ----------
  tool('search_listings', { title: 'Search listings', description: 'Find listings by text (ref, title, project), status, deal, type, area, or by what is missing for SEO.', inputSchema: {
    query: z.string().optional(), status: z.enum(['published', 'reserved', 'sold', 'rented', 'draft', 'live']).default('live').describe('live = published + reserved'),
    deal: z.enum(['sale', 'rent']).optional(), type: z.string().optional(), area: z.string().optional().describe('area slug'),
    missing: z.enum(['ru_title', 'ru_description', 'meta_en', 'meta_ru', 'photos', 'short_description']).optional(),
    limit: z.number().int().min(1).max(200).default(30), offset: z.number().int().min(0).default(0),
  } }, ({ query, status, deal, type, area, missing, limit, offset }) => {
    const w = [], p = {};
    if (status === 'live') w.push(`l.status IN ('published','reserved')`); else { w.push('l.status=@status'); p.status = status; }
    if (deal) { w.push(`l.deal IN (@deal,'both')`); p.deal = deal; }
    if (type) { w.push('l.type=@type'); p.type = type; }
    if (area) { w.push('a.slug=@area'); p.area = area; }
    if (query) { w.push('(l.ref LIKE @q OR l.title_en LIKE @q OR l.title_ru LIKE @q OR pr.name LIKE @q)'); p.q = `%${query}%`; }
    const miss = { ru_title: `COALESCE(l.title_ru,'')=''`, ru_description: `COALESCE(l.description_ru,'')=''`, meta_en: `COALESCE(l.meta_title,'')='' OR COALESCE(l.meta_description,'')=''`, meta_ru: `COALESCE(l.meta_title_ru,'')='' OR COALESCE(l.meta_description_ru,'')=''`, photos: 'NOT EXISTS (SELECT 1 FROM listing_photos ph WHERE ph.listing_id=l.id)', short_description: `LENGTH(COALESCE(l.description_en,''))<300` };
    if (missing) w.push(`(${miss[missing]})`);
    const from = `FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN projects pr ON pr.id=l.project_id WHERE ${w.join(' AND ')}`;
    const total = db.prepare(`SELECT COUNT(*) n ${from}`).get(p).n;
    const rows = db.prepare(`SELECT l.*, a.name_en AS area_name_en ${from} ORDER BY l.id DESC LIMIT ${limit} OFFSET ${offset}`).all(p);
    return ok({ total, offset, rows: rows.map(r => listingOut(r, false)) });
  });
  tool('get_listing', { title: 'Get listing', description: 'Full listing data incl. descriptions and SEO fields. Accepts id, ref or slug.', inputSchema: { id: z.string() } }, ({ id }) => {
    const l = findListing(id); if (!l) return fail('Listing not found');
    const extra = db.prepare('SELECT a.name_en AS area_name_en, pr.name AS project_name FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN projects pr ON pr.id=l.project_id WHERE l.id=?').get(l.id);
    const photos = db.prepare('SELECT COUNT(*) n FROM listing_photos WHERE listing_id=?').get(l.id).n;
    return ok({ ...listingOut({ ...l, ...extra }, true), photos });
  });
  tool('update_listing', { title: 'Update listing texts & SEO', description: 'Update texts and SEO of a listing (not prices/status). Pass only fields to change; "" clears. meta_title/meta_description are English, *_ru are Russian. Changing slug adds 301 redirects.', inputSchema: {
    id: z.string().describe('id, ref or slug'),
    title_en: z.string().optional(), title_ru: z.string().optional(), description_en: z.string().optional(), description_ru: z.string().optional(),
    meta_title: z.string().optional(), meta_title_ru: z.string().optional(), meta_description: z.string().optional(), meta_description_ru: z.string().optional(),
    h1_en: z.string().optional(), h1_ru: z.string().optional(), canonical: z.string().optional(), og_image: z.string().optional(), schema_json: z.string().optional(), noindex: z.boolean().optional(), slug: z.string().optional(),
  } }, ({ id, ...fields }) => {
    const l = findListing(id); if (!l) return fail('Listing not found');
    const v = applyUpdate('listings', l, fields, LISTING_EDITABLE, '/property/');
    log('update_listing', l.ref, v);
    return ok({ saved: true, ref: l.ref, changed: Object.keys(v), url: '/property/' + (v.slug || l.slug) });
  }, true);

  // ---------- projects ----------
  tool('list_projects', { title: 'List projects', description: 'Condo / development projects with SEO fields. Filter by text.', inputSchema: { query: z.string().optional(), limit: z.number().int().min(1).max(500).default(50), offset: z.number().int().min(0).default(0) } }, ({ query, limit, offset }) => {
    const p = { q: `%${query || ''}%` };
    const rows = db.prepare(`SELECT p.id, p.slug, p.name, p.developer, p.stage, p.completion_year, a.name_en AS area, LENGTH(COALESCE(p.description_en,'')) AS desc_en_len, LENGTH(COALESCE(p.description_ru,'')) AS desc_ru_len, p.meta_title_en, p.meta_title_ru, p.noindex,
      (SELECT COUNT(*) FROM listings l WHERE l.project_id=p.id AND l.status='published') AS listings FROM projects p LEFT JOIN areas a ON a.id=p.area_id WHERE p.name LIKE @q ORDER BY p.name LIMIT ${limit} OFFSET ${offset}`).all(p);
    return ok({ total: db.prepare('SELECT COUNT(*) n FROM projects WHERE name LIKE @q').get(p).n, rows: rows.map(r => ({ ...r, url: '/projects/' + r.slug })) });
  });
  tool('get_project', { title: 'Get project', description: 'Full project data incl. descriptions and SEO fields. Accepts id or slug.', inputSchema: { id: z.string() } }, ({ id }) => {
    const p = db.prepare('SELECT p.*, a.name_en AS area FROM projects p LEFT JOIN areas a ON a.id=p.area_id WHERE p.id=? OR p.slug=?').get(/^\d+$/.test(id) ? Number(id) : -1, id);
    return p ? ok({ ...p, facilities: JSON.parse(p.facilities || '[]'), url: '/projects/' + p.slug }) : fail('Project not found');
  });
  tool('update_project', { title: 'Update project texts & SEO', description: 'Update descriptions and SEO of a project. Pass only fields to change; "" clears. Changing slug adds 301 redirects.', inputSchema: {
    id: z.string(), description_en: z.string().optional(), description_ru: z.string().optional(),
    meta_title_en: z.string().optional(), meta_title_ru: z.string().optional(), meta_description_en: z.string().optional(), meta_description_ru: z.string().optional(),
    h1_en: z.string().optional(), h1_ru: z.string().optional(), canonical: z.string().optional(), og_image: z.string().optional(), schema_json: z.string().optional(), noindex: z.boolean().optional(), slug: z.string().optional(),
  } }, ({ id, ...fields }) => {
    const p = db.prepare('SELECT * FROM projects WHERE id=? OR slug=?').get(/^\d+$/.test(id) ? Number(id) : -1, id); if (!p) return fail('Project not found');
    const v = applyUpdate('projects', p, fields, PROJECT_EDITABLE, '/projects/');
    log('update_project', p.slug, v);
    return ok({ saved: true, changed: Object.keys(v), url: '/projects/' + (v.slug || p.slug) });
  }, true);

  // ---------- areas ----------
  tool('list_areas', { title: 'List areas', description: 'Pattaya districts with intro, SEO text and FAQ (used on /buy/<area>, /rent/<area> and type+area landings).' }, () =>
    ok(db.prepare('SELECT id, slug, name_en, name_ru, intro_en, intro_ru, seo_en, seo_ru, faq_en, faq_ru FROM areas ORDER BY sort, name_en').all().map(a => ({ ...a, faq_en: JSON.parse(a.faq_en || '[]'), faq_ru: JSON.parse(a.faq_ru || '[]') }))));
  tool('update_area', { title: 'Update area texts', description: 'Update intro (under H1), SEO text (HTML, below listings) and FAQ (shown on /buy/<area> with FAQPage schema) of an area. FAQ is a list of [question, answer].', inputSchema: {
    slug: z.string(), name_ru: z.string().optional(), intro_en: z.string().optional(), intro_ru: z.string().optional(), seo_en: z.string().optional(), seo_ru: z.string().optional(),
    faq_en: z.array(z.tuple([z.string(), z.string()])).optional(), faq_ru: z.array(z.tuple([z.string(), z.string()])).optional(),
  } }, ({ slug, ...fields }) => {
    const a = db.prepare('SELECT * FROM areas WHERE slug=?').get(slug); if (!a) return fail('Area not found');
    for (const k of ['faq_en', 'faq_ru']) if (fields[k]) fields[k] = JSON.stringify(fields[k]);
    const v = applyUpdate('areas', a, fields, AREA_EDITABLE, '');
    log('update_area', slug, Object.keys(v));
    return ok({ saved: true, changed: Object.keys(v) });
  }, true);

  // ---------- redirects ----------
  tool('list_redirects', { title: 'List redirects', description: 'Search 301/302 redirects by old or new URL.', inputSchema: { query: z.string().optional(), limit: z.number().int().min(1).max(500).default(50), offset: z.number().int().min(0).default(0) } }, ({ query, limit, offset }) => {
    const p = { q: `%${query || ''}%` };
    return ok({ total: db.prepare('SELECT COUNT(*) n FROM redirects WHERE from_path LIKE @q OR to_path LIKE @q').get(p).n, rows: db.prepare(`SELECT * FROM redirects WHERE from_path LIKE @q OR to_path LIKE @q ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`).all(p) });
  });
  tool('add_redirect', { title: 'Add redirect', description: 'Create or update a redirect from an old path to a new path or full URL. Existing old path is overwritten.', inputSchema: { from_path: z.string(), to_path: z.string(), code: z.union([z.literal(301), z.literal(302)]).default(301), note: z.string().optional() } }, (a) => {
    redirects.save({ ...a, note: a.note || 'MCP' }); log('add_redirect', a.from_path, a);
    return ok({ saved: true, ...redirects.resolve(SEO.normPath(a.from_path)) });
  }, true);
  tool('delete_redirect', { title: 'Delete redirect', description: 'Delete a redirect by id or old path.', inputSchema: { id: z.union([z.number().int(), z.string()]) } }, ({ id }) => {
    const r = db.prepare('SELECT * FROM redirects WHERE id=? OR from_path=?').get(Number(id) || -1, SEO.normPath(String(id)));
    if (!r) return fail('Redirect not found');
    redirects.remove(r.id); log('delete_redirect', r.from_path, r);
    return ok({ deleted: r });
  }, true);

  // ---------- settings ----------
  tool('get_seo_settings', { title: 'Get SEO settings', description: 'Meta templates (with available placeholders), title suffix, robots.txt, sitemap and indexing switches, verification codes.' }, () => {
    const s = getSettings();
    const templates = {};
    for (const [k, t] of Object.entries(SEO.TEMPLATES)) templates[k] = { en: SEO.template(k, 'en', s), ru: SEO.template(k, 'ru', s), placeholders: t.help };
    return ok({ templates, title_suffix: s.seo_title_suffix, robots_txt: s.robots_txt || '(default)', noindex_filtered_urls: s.seo_noindex_filters === '1', sitemap: { listings: s.seo_sitemap_listings !== '0', sold: s.seo_sitemap_sold === '1', landings: s.seo_sitemap_landings !== '0', images: s.seo_sitemap_images !== '0' }, verification: { google: s.google_site_verification, yandex: s.yandex_verification, bing: s.bing_verification }, og_default_image: s.og_default_image });
  });
  tool('update_seo_settings', { title: 'Update SEO settings', description: 'Change meta templates, title suffix, robots.txt, sitemap/indexing switches or verification codes. Template names: ' + Object.keys(SEO.TEMPLATES).join(', ') + '. Pass "" to reset a template or robots.txt to default.', inputSchema: {
    templates: z.array(z.object({ name: z.enum(Object.keys(SEO.TEMPLATES)), lang: langEnum, value: z.string() })).optional(),
    title_suffix: z.string().optional(), robots_txt: z.string().optional(), noindex_filtered_urls: z.boolean().optional(),
    sitemap_listings: z.boolean().optional(), sitemap_sold: z.boolean().optional(), sitemap_landings: z.boolean().optional(), sitemap_images: z.boolean().optional(),
    google_site_verification: z.string().optional(), yandex_verification: z.string().optional(), bing_verification: z.string().optional(), og_default_image: z.string().optional(),
  } }, (a) => {
    for (const t of a.templates || []) setSetting(`seo_tpl_${t.name}_${t.lang}`, t.value.trim());
    const map = { title_suffix: 'seo_title_suffix', robots_txt: 'robots_txt', google_site_verification: 'google_site_verification', yandex_verification: 'yandex_verification', bing_verification: 'bing_verification', og_default_image: 'og_default_image' };
    for (const [k, key] of Object.entries(map)) if (a[k] !== undefined) setSetting(key, a[k]);
    const bools = { noindex_filtered_urls: 'seo_noindex_filters', sitemap_listings: 'seo_sitemap_listings', sitemap_sold: 'seo_sitemap_sold', sitemap_landings: 'seo_sitemap_landings', sitemap_images: 'seo_sitemap_images' };
    for (const [k, key] of Object.entries(bools)) if (a[k] !== undefined) setSetting(key, a[k] ? '1' : '0');
    log('update_seo_settings', 'settings', a);
    return ok({ saved: true });
  }, true);

  tool('submit_sitemap_to_google', { title: 'Submit sitemap to Google', description: 'Submit /sitemap.xml to Google Search Console (needs Search Console connected in Admin → SEO → Google Search Console). Returns the sitemaps Google knows with their status.' }, async () => {
    const gsc = require('./lib/gsc');
    if (!gsc.connected()) return fail('Google Search Console is not connected. Ask the site admin to connect it in Admin → SEO → Google Search Console.');
    const r = await gsc.submitOwnSitemap(baseUrl);
    log('submit_sitemap_to_google', r.sitemap, r);
    return ok({ submitted: r, sitemaps: await gsc.listSitemaps(r.site).catch(() => []) });
  }, true);

  return server;
}

// Express handler for /mcp
async function handle(req, res) {
  if (!token()) return res.status(503).json({ jsonrpc: '2.0', error: { code: -32000, message: 'MCP is disabled: create a token in Admin → SEO → Claude & MCP' }, id: null });
  if (!authorized(req)) return res.status(401).set('WWW-Authenticate', 'Bearer').json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized' }, id: null });
  if (req.method !== 'POST') return res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  const server = buildServer(process.env.BASE_URL || `${req.protocol}://${req.get('host')}`);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error('MCP error', e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
  }
}

// In-process MCP client for the CMS assistant (Admin → AI bots): same tools as for claude.ai, no network.
async function localClient(baseUrl, opts = {}) {
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
  const server = buildServer(baseUrl, opts);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'goodwin-cms-assistant', version: PKG.version });
  await Promise.all([server.connect(a), client.connect(b)]);
  client.closeAll = () => Promise.allSettled([client.close(), server.close()]);
  return client;
}

module.exports = { handle, localClient };
