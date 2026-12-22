const express = require('express');
const { db } = require('../db');
const { T, d, tr, loc, LANGS } = require('../i18n');
const { search, BASE, COLS } = require('../lib/search');
const { forwardLead } = require('../lib/notify');
const { toInt } = require('../lib/util');
const analytics = require('../lib/analytics');
const crm = require('../lib/crm');
const { cardTitle } = require('../lib/names');

const router = express.Router();
const str = v => (v == null || v === '' || typeof v === 'object' ? null : String(v).slice(0, 500));

function setLang(req, res) {
  const lang = LANGS.includes(req.query.lang) ? req.query.lang : 'en';
  const prefix = lang === 'en' ? '' : '/' + lang;
  Object.assign(res.locals, { lang, uiLang: lang, t: T[lang], tr: (en, ru, th) => tr(lang, en, ru, th), d: (g, k, p) => d(g, k, lang, p), loc: (o, f) => loc(o, f, lang), u: (p = '/') => (prefix + p).replace(/\/+$/, '') || '/' });
}

// CRM data exchange API (tokens; see src/routes/crm-api.js)
router.use('/crm', require('./crm-api'));

// Lead capture from every form on the site. Simple honeypot + rate limit per IP.
const recent = new Map();
// favourites and messenger clicks from the site (dashboard: hot leads)
router.post('/track', require('../lib/insights').beacon);

// "Describe what you need" search box → URL with filters (src/lib/ai-search.js)
const aiHits = new Map();
router.post('/ai-search', async (req, res) => {
  const now = Date.now(), hits = (aiHits.get(req.ip) || []).filter(t => now - t < 10 * 60e3);
  const b = req.body || {}, lang = ['en', 'ru', 'th'].includes(b.lang) ? b.lang : 'en';
  const AS = require('../lib/ai-search');
  if (hits.length >= 20) { const f = { ...AS.base(b.base), ...AS.rules(b.q, AS.base(b.base)) }; return res.json({ ok: true, url: AS.toUrl(f, lang), how: 'rules' }); } // over the limit: no Claude call
  hits.push(now); aiHits.set(req.ip, hits);
  try { const r = await AS.parse(b.q, lang, AS.base(b.base)); res.json({ ok: true, ...r }); }
  catch (e) { res.status(500).json({ ok: false }); }
});

router.post('/leads', async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot field filled → bot
  const ip = req.ip;
  const now = Date.now();
  const hits = (recent.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  if (hits.length >= 5) return res.status(429).json({ ok: false, error: 'Too many requests' });
  hits.push(now); recent.set(ip, hits);

  const phone = String(b.phone || '').trim().slice(0, 40);
  const email = String(b.email || '').trim().slice(0, 120);
  if (!phone && !email) return res.status(400).json({ ok: false, error: 'Phone or email required' });

  const lead = {
    kind: ['enquiry', 'viewing', 'valuation', 'list_property', 'callback', 'request'].includes(b.kind) ? b.kind : 'enquiry',
    name: String(b.name || '').slice(0, 120), phone, email,
    messenger: String(b.messenger || '').slice(0, 40),
    message: String(b.message || '').slice(0, 3000),
    listing_id: toInt(b.listing_id),
    page_url: String(b.page_url || req.get('referer') || '').slice(0, 500),
    lang: String(b.lang || '').slice(0, 5),
    utm_source: str(b.utm_source), utm_medium: str(b.utm_medium), utm_campaign: str(b.utm_campaign),
    utm_term: str(b.utm_term), utm_content: str(b.utm_content),
    gclid: str(b.gclid), fbclid: str(b.fbclid), referrer: str(b.referrer),
    yclid: str(b.yclid), ttclid: str(b.ttclid), msclkid: str(b.msclkid),
    agent_ref: str(b.agent_ref),
    landing_url: b.landing_url ? String(b.landing_url).slice(0, 500) : null,
    ...analytics.leadIds(req, b), // event_id, GA / Metrika client ids, Meta _fbp/_fbc
  };
  const info = db.prepare(`INSERT INTO leads (kind,name,phone,email,messenger,message,listing_id,page_url,lang,utm_source,utm_medium,utm_campaign,utm_term,utm_content,gclid,fbclid,referrer,yclid,ttclid,msclkid,agent_ref,landing_url,event_id,ga_client_id,ym_client_id,fbp,fbc)
    VALUES (@kind,@name,@phone,@email,@messenger,@message,@listing_id,@page_url,@lang,@utm_source,@utm_medium,@utm_campaign,@utm_term,@utm_content,@gclid,@fbclid,@referrer,@yclid,@ttclid,@msclkid,@agent_ref,@landing_url,@event_id,@ga_client_id,@ym_client_id,@fbp,@fbc)`).run(lead);
  lead.id = info.lastInsertRowid;
  require('../lib/insights').linkLead(req, lead.id); // ties the lead to this browser's views/favourites (dashboard: hot leads)
  // Video viewing request (Admin → Integrations → International): the time the buyer picked, in UTC → agent's calendar
  const vAt = lead.kind === 'viewing' && b.viewing_iso ? new Date(String(b.viewing_iso)) : null;
  if (vAt && !isNaN(vAt) && vAt > Date.now() - 864e5 && vAt < Date.now() + 400 * 864e5) {
    db.prepare('UPDATE leads SET viewing_at=?, viewing_note=? WHERE id=?').run(vAt.toISOString().replace('T', ' ').slice(0, 19), String(b.viewing_note || '').slice(0, 300) || null, lead.id);
  }
  // CRM: source channel, timeline, webhooks and Kommo; then Telegram
  crm.onCreated(lead.id, 'website').catch(e => console.error('crm:', e.message)).then(() => forwardLead(lead)).catch(() => {});
  analytics.onLeadCreated(lead, req); // Meta Conversions API (server-side Lead)
  res.json({ ok: true, id: lead.id });
});

// Leads from chat bots (Chatfuel JSON API, ManyChat External Request, Botpress, Make/Zapier…) — Admin → AI → Chat bots.
// Token: header "Authorization: Bearer <t>", "x-api-key: <t>", ?token=<t> or "token" in the body. JSON, form or GET query.
const bots = require('../lib/bots');
const botHits = [];
router.all('/bot-lead', async (req, res) => {
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ ok: false, error: 'Use POST' });
  if (!bots.authorized(req)) return res.status(401).json({ ok: false, error: 'Wrong or missing token (Admin → AI → Chat bots)' });
  const now = Date.now();
  while (botHits.length && now - botHits[0] > 60000) botHits.shift();
  if (botHits.length >= 120) return res.status(429).json({ ok: false, error: 'Too many requests' });
  botHits.push(now);
  const b = { ...req.query, ...(req.body && typeof req.body === 'object' ? req.body : {}) };
  const lead = bots.toLead(b, db);
  if (!lead.phone && !lead.email && !lead.messenger && !lead.name) return res.status(400).json({ ok: false, error: 'Send at least one of: name, phone, email, messenger' });
  const info = db.prepare(`INSERT INTO leads (kind,name,phone,email,messenger,message,listing_id,page_url,lang,utm_source,utm_medium,utm_campaign)
    VALUES (@kind,@name,@phone,@email,@messenger,@message,@listing_id,@page_url,@lang,@utm_source,@utm_medium,@utm_campaign)`).run(lead);
  lead.id = Number(info.lastInsertRowid);
  crm.onCreated(lead.id, 'Chat bot').catch(e => console.error('crm:', e.message)).then(() => forwardLead(lead)).catch(() => {});
  res.json({ ok: true, lead_id: lead.id, message: 'Thank you! Our agent will contact you shortly.' });
});

// Built-in AI assistant for visitors (Admin → AI → AI bots). Streams the answer as Server-Sent Events.
router.post('/assistant', (req, res) => require('../lib/assistant').handleSite(req, res).catch(e => { console.error(e); if (!res.headersSent) res.status(500).json({ ok: false }); else res.end(); }));

// Site-side counters of tracked events (Admin → Analytics shows them to verify tracking)
const evHits = new Map();
router.post('/ev', (req, res) => {
  const now = Date.now(), ip = req.ip;
  const h = (evHits.get(ip) || []).filter(t => now - t < 60 * 1000);
  if (h.length < 60) { h.push(now); evHits.set(ip, h); { const e = String((req.body || {}).e || ''); if (analytics.BROWSER_EVENTS.includes(e)) analytics.countEvent(e); } }
  if (evHits.size > 5000) evHits.clear();
  res.status(204).end();
});

// Markers for the map view (same filters as the search page)
router.get('/map', (req, res) => {
  const r = search({ ...req.query, page: 1, per: 3000 }, { maxPer: 3000 }); // every result: the map groups them into clusters
  const lang = LANGS.includes(req.query.lang) ? req.query.lang : 'en';
  res.json(r.rows.filter(x => x.lat && x.lng).map(x => ({
    id: x.id, lat: x.lat, lng: x.lng, slug: x.slug, ref: x.ref,
    title: cardTitle(x, lang), price_sale: x.price_sale, price_rent: x.price_rent, deal: x.deal,
    beds: x.bedrooms, size: x.area_sqm, cover: x.cover, project: x.project_name,
  })));
});

// Buyer account: favourites follow the buyer between devices (src/lib/buyer-account.js)
router.post('/account/favs', (req, res) => {
  const BA = require('../lib/buyer-account');
  const b = BA.current(req);
  if (!b) return res.json({ ok: false, signed: false });
  const body = req.body || {};
  if (body.id) BA.setFav(b.id, toInt(body.id), !!body.on);
  const ids = Array.isArray(body.merge) ? BA.mergeFavs(b.id, body.merge) : BA.favIds(b.id);
  res.json({ ok: true, ids });
});

// Server-rendered cards for favorites / compare (ids stored in localStorage)
router.get('/cards', (req, res) => {
  setLang(req, res);
  const ids = String(req.query.ids || '').split(',').map(Number).filter(Boolean).slice(0, 50);
  if (!ids.length) return res.send('');
  const rows = db.prepare(`SELECT ${COLS} ${BASE} WHERE l.id IN (${ids.map(() => '?').join(',')}) AND l.status != 'draft'`).all(...ids);
  rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); // newest saved first
  if (req.query.mode === 'compare') return res.render('partials/compare-table', { rows });
  res.render('partials/cards', { rows });
});

module.exports = router;
