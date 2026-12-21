// Builds the final SEO block (res.locals.seo) for every public page.
// Routes pass what they know (title, metaDescription, h1, ogImage, ld, entitySeo, robots);
// this merges it with the per-URL override from Admin → SEO → Pages.
const { getSettings } = require('../db');
const { getOverride, hasFilterParams, ldScript, plain } = require('./seo');

const NOINDEX_ENV = () => /^(1|true|yes)$/i.test(process.env.NOINDEX || '');
const abs = (baseUrl, p) => (!p ? '' : /^https?:\/\//i.test(p) ? p : baseUrl + (p.startsWith('/') ? '' : '/') + p);
const nz = v => (v == null || String(v).trim() === '' ? null : String(v).trim());

function buildSeo(req, res, view, opts) {
  const L = res.locals;
  const settings = L.settings || getSettings();
  const lang = L.lang || 'en';
  const path = req.seoPath || req.path || '/';
  const ov = getOverride(path, lang) || {};
  const ent = opts.entitySeo || {};
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const pageSuffix = page > 1 ? ({ ru: ` — страница ${page}`, th: ` — หน้า ${page}` }[lang] || ` — page ${page}`) : '';
  const suffix = settings.seo_title_suffix ?? '';

  // Title: manual values are used exactly as typed; automatic ones get the site suffix
  let title;
  const manualTitle = nz(ov.title) || nz(ent.title);
  if (manualTitle) title = manualTitle + pageSuffix;
  else if (opts.title) title = opts.title + pageSuffix + suffix;
  else title = `${settings.company_name} — ${settings['tagline_' + lang] || (lang === 'th' && L.t && L.t.hero_title) || settings.tagline_en}`;

  const description = plain(nz(ov.description) || nz(ent.description) || opts.metaDescription || (L.t && L.t.hero_sub) || '', 300);
  const h1 = nz(ov.h1) || nz(ent.h1) || null;

  // Canonical: clean URL of this page (keeps ?page=N), unless set manually
  const own = L.baseUrl + (L.u ? L.u(path) : path) + (page > 1 ? `?page=${page}` : '');
  const canonical = abs(L.baseUrl, nz(ov.canonical) || nz(ent.canonical)) || own;

  let robots = opts.robots || 'index, follow';
  if (settings.seo_noindex_filters === '1' && hasFilterParams(req.query)) robots = 'noindex, follow';
  if (ent.noindex) robots = 'noindex, follow';
  if (nz(ov.robots)) robots = ov.robots;
  if (NOINDEX_ENV()) robots = 'noindex, nofollow';

  const ogImage = abs(L.baseUrl, nz(ov.og_image) || nz(ent.og_image) || opts.ogImage || nz(settings.og_default_image) || '/img/og-default.jpg');

  const ld = [...(opts.ld || []), ent.schema_json, ov.schema_json].map(ldScript).join('\n');

  return {
    title, description, h1, canonical, robots, ogImage,
    ogTitle: nz(ov.og_title) || title,
    ogDescription: nz(ov.og_description) || description,
    ogType: opts.ogType || 'website',
    intro: nz(ov.intro), text: nz(ov.text_html),
    ld, path, page, override: ov.id ? ov : null,
  };
}

// Wrap res.render so every view gets `seo`
function attachSeo(req, res) {
  if (res._seoWrapped) return;
  res._seoWrapped = true;
  const render = res.render.bind(res);
  res.render = (view, opts = {}, cb) => {
    const seo = buildSeo(req, res, view, opts);
    // search pages show the intro under H1 and the text under the listings
    if (view === 'search') {
      if (seo.intro) opts.intro = seo.intro;
      if (seo.text) opts.seoText = seo.text;
      seo.intro = seo.text = null;
    }
    opts.seo = seo;
    return render(view, opts, cb);
  };
}

module.exports = { buildSeo, attachSeo };
