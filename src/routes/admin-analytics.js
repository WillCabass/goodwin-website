// Admin → Analytics: connect GA4 / Google Ads / GTM / Yandex Metrika / Meta Pixel and set up conversions.
// Mounted at /admin/analytics (admins only). Logic and API calls: src/lib/analytics.js
const express = require('express');
const { setSetting } = require('../db');
const an = require('../lib/analytics');

const router = express.Router();
const flash = (req, msg) => { req.session.flash = msg; };
const back = res => res.redirect('/admin/analytics');
const cache = req => (req.session.analyticsLists = req.session.analyticsLists || {});

// Loads the selectable accounts of one provider into the session; errors go to flash.
async function loadLists(req, provider) {
  const c = cache(req);
  try {
    if (provider === 'google') {
      const [ga4, gtm] = await Promise.allSettled([an.ga4Streams(), an.gtmContainers()]);
      c.ga4 = ga4.status === 'fulfilled' ? ga4.value : [];
      c.gtm = gtm.status === 'fulfilled' ? gtm.value : [];
      const errs = [ga4, gtm].filter(x => x.status === 'rejected').map(x => x.reason.message);
      if (errs.length) return 'Google: ' + errs.join('; ');
      return `Google connected: ${c.ga4.length} GA4 web stream(s), ${c.gtm.length} GTM container(s) found`;
    }
    if (provider === 'yandex') { c.ym = await an.ymCounters(); return `Yandex connected: ${c.ym.length} Metrika counter(s) found`; }
    if (provider === 'meta') { c.meta = await an.metaPixels(); return `Meta connected: ${c.meta.length} pixel(s) found`; }
  } catch (e) { return e.message; }
}

router.get('/', (req, res) => {
  const s = an.secrets();
  const has = Object.fromEntries(an.SECRET_KEYS.map(k => [k, !!s[k]]));
  res.render('admin/analytics', {
    title: 'Analytics',
    c: an.config(), has, s: { google_email: s.google_email, yandex_login: s.yandex_login, yandex_client_id: s.yandex_client_id, meta_app_id: s.meta_app_id, meta_user_name: s.meta_user_name, meta_test_code: s.meta_test_code },
    gclient: an.googleClient(), lists: cache(req), events: an.EVENTS, stats: an.eventStats(30),
    redirect: { google: an.redirectUri(req, 'google'), yandex: an.redirectUri(req, 'yandex'), meta: an.redirectUri(req, 'meta') },
    leadsTracked: require('../db').db.prepare(`SELECT COUNT(*) n, SUM(ga_client_id IS NOT NULL) ga, SUM(fbp IS NOT NULL OR fbc IS NOT NULL) fb, SUM(conversions LIKE '%capi:%' AND conversions NOT LIKE '%capi:error%') capi FROM leads WHERE created_at >= datetime('now','-30 days')`).get(),
  });
});

// IDs typed by hand + switches
router.post('/save', (req, res) => {
  const b = req.body;
  const { out, errors } = an.cleanIds(b);
  for (const k of ['ga4_on', 'mp_on', 'ads_on', 'gtm_on', 'ym_on', 'ym_webvisor', 'meta_on', 'capi_on', 'capi_stages']) out[k] = !!b[k];
  const v = String(b.lead_value || '').replace(/[^\d.]/g, '');
  out.lead_value = v;
  if (/^[A-Z]{3}$/.test(String(b.currency || '').toUpperCase())) out.currency = String(b.currency).toUpperCase();
  // a hand-typed ID that differs from the picked one drops the stale names
  const c = an.config();
  if ('ga4_id' in out && out.ga4_id !== c.ga4_id) Object.assign(out, { ga4_property: '', ga4_property_name: '', ga4_stream: '' });
  if ('gtm_id' in out && out.gtm_id !== c.gtm_id) out.gtm_container_name = '';
  if ('ym_id' in out && out.ym_id !== c.ym_id) out.ym_name = '';
  if ('meta_pixel_id' in out && out.meta_pixel_id !== c.meta_pixel_id) out.meta_pixel_name = '';
  an.saveConfig(out);
  flash(req, errors.length ? 'Saved, but not changed: ' + errors.join('; ') : 'Analytics settings saved');
  back(res);
});

// Pick an account from a list loaded via OAuth
router.post('/pick/:what', (req, res) => {
  const lists = cache(req), i = Number(req.body.i);
  const item = (lists[req.params.what] || [])[i];
  if (!item) { flash(req, 'List expired — reload it'); return back(res); }
  if (req.params.what === 'ga4') an.saveConfig({ ga4_id: item.measurementId, ga4_property: item.property, ga4_property_name: `${item.account} › ${item.propertyName} › ${item.streamName}`, ga4_stream: item.stream, ga4_on: true });
  if (req.params.what === 'gtm') an.saveConfig({ gtm_id: item.publicId, gtm_container_name: `${item.account} › ${item.name}`, gtm_on: true });
  if (req.params.what === 'ym') an.saveConfig({ ym_id: item.id, ym_name: `${item.name} (${item.site})`, ym_on: true });
  if (req.params.what === 'meta') an.saveConfig({ meta_pixel_id: item.id, meta_pixel_name: `${item.account} › ${item.name}`, meta_on: true });
  if (req.params.what === 'ga4' && an.secrets().ga4_api_secret) an.saveSecrets({ ga4_api_secret: '' }); // secret belongs to the old stream
  flash(req, 'Selected');
  back(res);
});

// ---------- Google ----------
router.post('/google/client', (req, res) => {
  if (an.googleClient().fromEnv) { flash(req, 'Google client is set by environment variables'); return back(res); }
  const id = String(req.body.google_client_id || '').trim(), secret = String(req.body.google_client_secret || '').trim();
  if (id) setSetting('google_client_id', id);
  if (secret) setSetting('google_client_secret', secret);
  flash(req, 'Google OAuth client saved');
  back(res);
});
router.get('/google/connect', (req, res) => {
  const c = an.googleClient();
  if (!c.id || !c.secret) { flash(req, 'Enter the Google OAuth client first'); return back(res); }
  const url = an.googleAuthUrl(req);
  req.session.save(() => res.redirect(url));
});
router.get('/google/callback', async (req, res) => {
  try { await an.googleCallback(req); flash(req, await loadLists(req, 'google')); }
  catch (e) { flash(req, 'Google: ' + e.message); }
  back(res);
});
router.post('/google/refresh', async (req, res) => { flash(req, await loadLists(req, 'google')); back(res); });
router.post('/google/setup', async (req, res) => {
  try {
    const r = await an.ga4Setup();
    flash(req, `GA4: key events ${r.done.join(', ') || '—'}${an.secrets().ga4_api_secret ? '; Measurement Protocol secret ready' : ''}${r.errors.length ? ' · Errors: ' + r.errors.join('; ') : ''}`);
  } catch (e) { flash(req, e.message); }
  back(res);
});
router.post('/google/disconnect', (req, res) => {
  an.saveSecrets({ google_refresh_token: '', google_access_token: '', google_token_exp: '', google_email: '' });
  delete cache(req).ga4; delete cache(req).gtm;
  flash(req, 'Google account disconnected (the tags stay on the site)');
  back(res);
});

// ---------- Yandex ----------
router.post('/yandex/app', (req, res) => {
  const patch = { yandex_client_id: String(req.body.yandex_client_id || '').trim() };
  if (req.body.yandex_client_secret) patch.yandex_client_secret = String(req.body.yandex_client_secret).trim();
  an.saveSecrets(patch);
  flash(req, 'Yandex app saved');
  back(res);
});
router.get('/yandex/connect', (req, res) => {
  const s = an.secrets();
  if (!s.yandex_client_id || !s.yandex_client_secret) { flash(req, 'Enter the Yandex OAuth app first'); return back(res); }
  const url = an.yandexAuthUrl(req);
  req.session.save(() => res.redirect(url));
});
router.get('/yandex/callback', async (req, res) => {
  try { await an.yandexCallback(req); flash(req, await loadLists(req, 'yandex')); }
  catch (e) { flash(req, 'Yandex: ' + e.message); }
  back(res);
});
router.post('/yandex/refresh', async (req, res) => { flash(req, await loadLists(req, 'yandex')); back(res); });
router.post('/yandex/goals', async (req, res) => {
  try {
    const r = await an.ymSetupGoals();
    flash(req, `Metrika goals: created ${r.created.length}, already existed ${r.skipped.length}${r.errors.length ? ' · Errors: ' + r.errors.join('; ') : ''}`);
  } catch (e) { flash(req, e.message); }
  back(res);
});
router.post('/yandex/disconnect', (req, res) => { an.saveSecrets({ yandex_token: '', yandex_login: '' }); delete cache(req).ym; flash(req, 'Yandex disconnected'); back(res); });

// ---------- Meta ----------
router.post('/meta/app', (req, res) => {
  const b = req.body, patch = { meta_app_id: String(b.meta_app_id || '').trim(), meta_test_code: String(b.meta_test_code || '').trim() };
  if (b.meta_app_secret) patch.meta_app_secret = String(b.meta_app_secret).trim();
  if (b.meta_capi_token) patch.meta_capi_token = String(b.meta_capi_token).trim();
  if (b.meta_capi_token_clear) patch.meta_capi_token = '';
  an.saveSecrets(patch);
  flash(req, 'Meta settings saved');
  back(res);
});
router.get('/meta/connect', (req, res) => {
  const s = an.secrets();
  if (!s.meta_app_id || !s.meta_app_secret) { flash(req, 'Enter the Meta app ID and secret first'); return back(res); }
  const url = an.metaAuthUrl(req);
  req.session.save(() => res.redirect(url));
});
router.get('/meta/callback', async (req, res) => {
  try { await an.metaCallback(req); flash(req, await loadLists(req, 'meta')); }
  catch (e) { flash(req, 'Meta: ' + e.message); }
  back(res);
});
router.post('/meta/refresh', async (req, res) => { flash(req, await loadLists(req, 'meta')); back(res); });
router.post('/meta/disconnect', (req, res) => { an.saveSecrets({ meta_user_token: '', meta_user_name: '' }); delete cache(req).meta; flash(req, 'Meta disconnected'); back(res); });

module.exports = router;
