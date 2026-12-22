// Admin → Integrations: catalogue of all connected services + pages for Canva, viewings calendar,
// team chat alerts and Google Sheets. Mounted at /admin/integrations (after login) in src/routes/admin.js.
// Public endpoints (.ics calendar, CSV feed) are in src/routes/integrations-public.js.
const express = require('express');
const { db, getSettings, setSetting } = require('../db');
const I = require('../lib/integrations');

const router = express.Router();
const P = require('../lib/perms');
// Rights (Admin → Users → Roles & rights): site-wide settings need "settings", lead alerts and the leads feed need
// "CRM integrations"; the viewings calendar and Canva are for everyone, limited to the leads/listings they can see.
const adminOnly = P.need('settings');
const crmOnly = P.need('crm');
const isManager = req => !!(req.perms && (req.perms.settings || req.perms.crm));
const allLeads = req => !req.perms || req.perms.leads === 'all';
const flash = (req, msg) => { req.session.flash = msg; };
const origin = req => (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
const me = req => req.session.user;
function page(res, name, data) { res.render('v2/admin/' + name, { ...data, view: 'admin/' + name, design: 'v2', section: 'integrations', title: data.title || 'Integrations' }); }
const back = (req, fallback) => { const r = req.get('referer') || ''; return /\/admin\//.test(r) ? r : fallback; };

// ---------- Catalogue ----------
router.get('/', (req, res) => {
  const all = I.catalogue(me(req));
  const visible = isManager(req) ? all : all.filter(x => ['calendar', 'canva'].includes(x.id));
  const q = String(req.query.q || '').trim().toLowerCase();
  const items = q ? visible.filter(x => (x.name + ' ' + x.d).toLowerCase().includes(q)) : visible;
  page(res, 'integrations', { items, q, mgr: isManager(req), cats: I.CATEGORIES, counts: { on: visible.filter(x => x.state === 'on').length, total: visible.filter(x => x.state !== 'soon').length } });
});

// ---------- Viewings calendar ----------
router.get('/calendar', (req, res) => {
  const o = origin(req), u = me(req);
  const myToken = I.userCalToken(u.id);
  const mgr = isManager(req) && allLeads(req);
  const team = mgr ? db.prepare('SELECT id, name, email, cal_token FROM users WHERE active=1 ORDER BY name').all() : [];
  const upcoming = I.upcomingViewings(allLeads(req) ? null : u.id, 12).map(l => ({ ...l, gcal: I.googleCalendarLink(l) }));
  page(res, 'integ-calendar', { title: 'Calendar', o, myUrl: `${o}/cal/${myToken}.ics`, mgr, teamUrl: mgr && getSettings().cal_team_token ? `${o}/cal/${getSettings().cal_team_token}.ics` : '',
    team, upcoming, minutes: Number(getSettings().viewing_minutes) || 60 });
});
router.post('/calendar', (req, res) => {
  const u = me(req), b = req.body;
  if (b.action === 'rotate') { I.userCalToken(u.id, true); flash(req, 'New link created. The old link stopped working: add the new one to your calendar.'); }
  if (isManager(req) && allLeads(req)) {
    if (b.action === 'team') { I.teamCalToken(true); flash(req, 'Team calendar link created'); }
    if (b.action === 'team_off') { setSetting('cal_team_token', ''); flash(req, 'Team calendar link switched off'); }
    if (b.action === 'save') { const m = Math.max(15, Math.min(240, Number(b.viewing_minutes) || 60)); setSetting('viewing_minutes', String(m)); flash(req, 'Saved'); }
    if (b.action === 'user' && b.user_id) { I.userCalToken(Number(b.user_id)); flash(req, 'Link created'); }
  }
  res.redirect('/admin/integrations/calendar');
});
// Book / change / cancel a viewing from the lead card.
router.post('/viewing/:id', (req, res) => {
  const ld = db.prepare('SELECT id, assigned_to FROM leads WHERE id=?').get(Number(req.params.id));
  if (!ld) return res.status(404).send('Lead not found');
  if (req.perms && !P.canSeeLead(req.perms, req.me || me(req), ld)) return P.deny(req, res);
  const l = I.setViewing(Number(req.params.id), req.body.cancel ? '' : req.body.viewing_at, req.body.viewing_note, me(req).name || 'CMS');
  if (!l) return res.status(404).send('Lead not found');
  flash(req, req.body.cancel ? 'Viewing cancelled' : l.viewing_at ? 'Viewing saved. It is in the agent’s calendar now.' : 'Enter the date and time of the viewing');
  res.redirect(`/admin/leads/${l.id}#viewing`);
});

// ---------- Team chat alerts ----------
// shown in CRM → Notifications together with Telegram
router.get('/chat', (req, res) => res.redirect(301, '/admin/crm/notifications'));
router.post('/chat', crmOnly, (req, res) => {
  const b = req.body, bad = [];
  for (const [k, c] of Object.entries(I.CHATS)) {
    if (!(c.key in b)) continue;
    const v = String(b[c.key] || '').trim();
    if (v && !c.re.test(v)) { bad.push(c.name); continue; }
    setSetting(c.key, v);
  }
  flash(req, bad.length ? `This does not look like a ${bad.join(' / ')} webhook address. Copy it again from step 3.` : 'Saved');
  res.redirect('/admin/crm/notifications' + (I.CHATS[b.kind] ? '#' + b.kind : ''));
});
router.post('/chat/test', crmOnly, async (req, res) => {
  const k = String(req.body.kind || '');
  if (!I.CHATS[k]) return res.redirect('/admin/crm/notifications');
  try {
    const st = await I.postChat(k, `✅ Test from ${getSettings().company_name || 'your website'}: new leads will appear here.\n👉 ${origin(req)}/admin/leads`);
    flash(req, st == null ? 'Paste the webhook address first and press Save.' : st < 300 ? `✅ Sent. Check ${I.CHATS[k].name}.` : `${I.CHATS[k].name} answered with error ${st}. Copy the address again.`);
  } catch (e) { flash(req, 'Could not send: ' + e.message); }
  res.redirect('/admin/crm/notifications#' + k);
});

// ---------- Buyers from abroad: cookie consent, video viewings, WeChat / Baidu ----------
router.get('/international', adminOnly, (req, res) => page(res, 'integ-international', { title: 'Buyers from abroad', c: I.intlConfig(), CH: I.VIDEO_CHANNELS, o: origin(req) }));
router.post('/international', adminOnly, (req, res) => {
  const b = req.body, sec = String(b.section || '');
  if (sec === 'consent') {
    setSetting('intl_consent', ['off', 'eu', 'all'].includes(b.intl_consent) ? b.intl_consent : 'eu');
    for (const k of ['intl_consent_text_en', 'intl_consent_text_ru']) setSetting(k, String(b[k] || '').trim().slice(0, 600));
  }
  if (sec === 'video') {
    setSetting('intl_video', b.intl_video ? '1' : '0');
    const ch = [].concat(b.ch || []).filter(x => I.VIDEO_CHANNELS.includes(x));
    setSetting('intl_video_channels', ch.join(','));
    const cal = String(b.intl_calendly || '').trim();
    if (cal && !/^https:\/\/(www\.)?calendly\.com\//.test(cal)) { flash(req, 'The Calendly link must start with https://calendly.com/'); return res.redirect('/admin/integrations/international#video'); }
    setSetting('intl_calendly', cal);
  }
  if (sec === 'china') {
    setSetting('intl_wechat_share', b.intl_wechat_share ? '1' : '0');
    setSetting('intl_wechat_id', String(b.intl_wechat_id || '').trim().slice(0, 60));
    const tj = String(b.intl_baidu_tongji || '').trim().replace(/^.*hm\.js\?/, '').replace(/["'].*$/, '');
    if (tj && !/^[a-f0-9]{32}$/i.test(tj)) { flash(req, 'Baidu Tongji ID is 32 letters and digits, like 1a2b3c… Copy it from the code Baidu gives (after hm.js?).'); return res.redirect('/admin/integrations/international#china'); }
    setSetting('intl_baidu_tongji', tj);
    setSetting('intl_baidu_verification', String(b.intl_baidu_verification || '').trim().replace(/^.*content=["']?([^"'>\s]+).*$/, '$1').slice(0, 100));
  }
  flash(req, 'Saved');
  res.redirect('/admin/integrations/international#' + sec);
});

// ---------- Google Sheets ----------
router.get('/sheets', crmOnly, P.needScope('leads', 'all'), (req, res) => {
  const s = getSettings(), o = origin(req);
  page(res, 'integ-sheets', { title: 'Google Sheets', s, url: s.sheets_token ? `${o}/feeds/leads.csv?token=${s.sheets_token}` : '' });
});
router.post('/sheets', crmOnly, P.needScope('leads', 'all'), (req, res) => {
  const b = req.body;
  if (b.action === 'create' || b.action === 'rotate') { I.sheetsToken(true); flash(req, b.action === 'rotate' ? 'New link created. Update the formula in your table.' : 'Link created. Now do step 2.'); }
  if (b.action === 'off') { setSetting('sheets_token', ''); flash(req, 'Feed switched off. The table stops updating.'); }
  if (b.action === 'save') { setSetting('sheets_hide_contacts', b.sheets_hide_contacts ? '1' : '0'); setSetting('sheets_days', String(Math.max(7, Math.min(3650, Number(b.sheets_days) || 365)))); flash(req, 'Saved'); }
  res.redirect('/admin/integrations/sheets');
});

// ---------- Canva ----------
router.get('/canva', (req, res) => {
  const app = I.canvaApp(), t = I.userToken(me(req).id, 'canva');
  const recent = db.prepare(`SELECT l.id, l.ref, l.title_en, (SELECT file FROM listing_photos p WHERE p.listing_id=l.id ORDER BY sort, id LIMIT 1) AS cover FROM listings l WHERE l.status='published' ORDER BY COALESCE(l.updated_at, l.created_at) DESC LIMIT 6`).all();
  page(res, 'integ-canva', { title: 'Canva', app: { id: app.id, hasSecret: !!app.secret, env: !!process.env.CANVA_CLIENT_ID }, conn: t, redirect: I.canvaRedirect(origin(req)), recent, FORMATS: I.CANVA_FORMATS });
});
router.post('/canva', adminOnly, (req, res) => {
  const b = req.body;
  if (b.action === 'clear') { setSetting('canva_client_id', ''); setSetting('canva_client_secret', ''); flash(req, 'Canva app keys removed'); }
  else {
    if (b.canva_client_id !== undefined) setSetting('canva_client_id', String(b.canva_client_id).trim());
    if (String(b.canva_client_secret || '').trim() && !/^•+$/.test(b.canva_client_secret)) setSetting('canva_client_secret', String(b.canva_client_secret).trim());
    flash(req, 'Saved. Now press “Connect my Canva”.');
  }
  res.redirect('/admin/integrations/canva');
});
router.get('/canva/connect', (req, res) => {
  if (!I.canvaApp().id) { flash(req, 'An admin needs to add the Canva app keys first (step 1).'); return res.redirect('/admin/integrations/canva'); }
  res.redirect(I.canvaAuthUrl(req, origin(req)));
});
router.get('/canva/callback', async (req, res) => {
  try { const to = await I.canvaCallback(req, origin(req)); flash(req, '✅ Canva connected'); res.redirect(to); }
  catch (e) { flash(req, 'Canva: ' + e.message); res.redirect('/admin/integrations/canva'); }
});
router.post('/canva/disconnect', (req, res) => { I.saveUserToken(me(req).id, 'canva', null); flash(req, 'Canva disconnected'); res.redirect('/admin/integrations/canva'); });

function listingData(id, o) {
  const l = db.prepare(`SELECT l.*, a.name_en AS area, a.name_ru AS area_ru FROM listings l LEFT JOIN areas a ON a.id=l.area_id WHERE l.id=?`).get(id);
  if (!l) return null;
  const { src } = require('../lib/images');
  const abs = u => /^https?:/.test(u) ? u : o + u;
  const photos = db.prepare('SELECT file FROM listing_photos WHERE listing_id=? ORDER BY sort, id').all(id).map(p => ({ sm: src(p.file, 'sm'), lg: abs(src(p.file, 'lg')) }));
  return { l, photos };
}
// No-setup kit: photos to drag into Canva, ready captions, buttons to start a design. With a connected Canva account
// the same page uploads the photos and opens a new design directly.
router.get('/canva/listing/:id', (req, res) => {
  const o = origin(req), d = listingData(Number(req.params.id), o);
  if (!d) return res.status(404).send('Listing not found');
  if (req.perms && !P.canSeeListing(req.perms, req.me || me(req), d.l)) return P.deny(req, res);
  page(res, 'integ-canva-listing', { title: 'Canva · ' + d.l.ref, ...d, FORMATS: I.CANVA_FORMATS, conn: I.userToken(me(req).id, 'canva'), appOn: !!I.canvaApp().id,
    captions: { en: I.listingCaption(d.l, 'en', o), ru: I.listingCaption(d.l, 'ru', o) }, localHost: /localhost|127\.0\.0\.1/.test(o) });
});
router.post('/canva/listing/:id', async (req, res) => {
  const o = origin(req), d = listingData(Number(req.params.id), o);
  if (!d) return res.status(404).send('Listing not found');
  if (req.perms && !P.canSeeListing(req.perms, req.me || me(req), d.l)) return P.deny(req, res);
  if (!d.photos.length) { flash(req, 'This listing has no photos yet. Add photos first.'); return res.redirect(back(req, '/admin/listings/' + d.l.id)); }
  try {
    const r = await I.canvaListingDesign(me(req).id, d.l, d.photos.map(p => p.lg), String(req.body.format || 'post'), Number(req.body.count) || 6);
    db.prepare('INSERT INTO change_log (source, action, target, detail) VALUES (?,?,?,?)').run('Canva', 'design', d.l.ref, `${me(req).name}: ${req.body.format || 'post'}, ${r.uploaded} photo(s)`);
    if (r.edit) return res.redirect(r.edit);
    flash(req, 'Design created in Canva. Open Canva → Projects.');
  } catch (e) {
    if (e.code === 'not_connected') { flash(req, e.message); return res.redirect(`/admin/integrations/canva/connect?back=/admin/integrations/canva/listing/${d.l.id}`); }
    flash(req, 'Canva: ' + e.message);
  }
  res.redirect('/admin/integrations/canva/listing/' + d.l.id);
});

module.exports = router;
