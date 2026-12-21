// CMS → Buyers: saved searches (alerts), channel settings (email / Telegram / LINE), PDF brochure branding,
// calculator defaults and currency rates.
const express = require('express');
const { db, getSettings, setSetting } = require('../db');
const alerts = require('../lib/alerts');
const fx = require('../lib/fx');

const router = express.Router();
const adminOnly = (req, res, next) => req.session.user.role === 'admin' ? next() : res.status(403).send('Admins only');
const flash = (req, msg) => { req.session.flash = msg; };
const GUIDE = require('../content/setup-guide');

router.get('/', (req, res) => {
  const tab = ['alerts', 'channels', 'pdf'].includes(req.query.tab) ? req.query.tab : 'alerts';
  if (tab !== 'alerts' && req.session.user.role !== 'admin') return res.status(403).send('Admins only');
  const s = getSettings();
  const status = ['active', 'pending', 'paused', 'unsubscribed'].includes(req.query.status) ? req.query.status : '';
  const rows = db.prepare(`SELECT * FROM saved_searches ${status ? 'WHERE status=?' : ''} ORDER BY id DESC LIMIT 300`).all(...(status ? [status] : []));
  const stats = db.prepare(`SELECT status, channel, COUNT(*) n, SUM(sent_count) sent FROM saved_searches GROUP BY status, channel`).all();
  let lastRun = null; try { lastRun = JSON.parse(s.alerts_last_run || 'null'); } catch {}
  const agents = db.prepare('SELECT id, name FROM users WHERE active=1 ORDER BY name').all();
  const sample = db.prepare(`SELECT ref, slug FROM listings WHERE status='published' ORDER BY featured DESC, views DESC LIMIT 1`).get();
  res.render('admin/buyers', {
    title: 'Buyers', tab, s, rows, stats, status, lastRun, ch: alerts.channels(s), rates: fx.rates(s), CUR_ALL: fx.ALL,
    agents, sample, tgFromLeads: !s.alerts_tg_token && !!s.telegram_bot_token, g: GUIDE.find(x => x.id === 'buyers'),
  });
});

// ---------- Saved searches ----------
router.post('/alerts/:id/:action', (req, res) => {
  const id = Number(req.params.id);
  const a = req.params.action;
  if (a === 'delete') db.prepare('DELETE FROM saved_searches WHERE id=?').run(id);
  else if (a === 'pause') db.prepare(`UPDATE saved_searches SET status='paused' WHERE id=? AND status='active'`).run(id);
  else if (a === 'resume') db.prepare(`UPDATE saved_searches SET status='active' WHERE id=? AND status='paused'`).run(id);
  res.redirect('/admin/buyers' + (/^\?[\w=&]*$/.test(req.body.back || '') ? req.body.back : ''));
});
router.post('/run', async (req, res) => {
  try {
    const r = await alerts.runOnce({ force: true });
    flash(req, r.skipped ? 'A check is already running, try again in a minute' : `Checked ${r.checked} alerts, sent ${r.sent} messages with ${r.listings} listings${r.errors ? `, ${r.errors} errors (see server log)` : ''}`);
  } catch (e) { flash(req, 'Error: ' + e.message); }
  res.redirect('/admin/buyers');
});

// ---------- Channels ----------
router.post('/channels', adminOnly, (req, res) => {
  const b = req.body;
  for (const k of ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_from', 'alerts_line_id']) if (k in b) setSetting(k, String(b[k] || '').trim());
  for (const k of ['smtp_pass', 'alerts_tg_token', 'alerts_line_token', 'alerts_line_secret']) if (String(b[k] || '').trim()) setSetting(k, String(b[k]).trim());
  for (const k of ['smtp_pass', 'alerts_tg_token', 'alerts_line_token', 'alerts_line_secret']) if (b[k + '_clear']) setSetting(k, '');
  if (b.alerts_tg_token || b.alerts_tg_token_clear) setSetting('alerts_tg_ready', '0'); // new bot → connect again
  flash(req, 'Saved');
  res.redirect('/admin/buyers?tab=channels' + (b.anchor ? '#' + b.anchor : ''));
});
router.post('/test-email', adminOnly, async (req, res) => {
  try { await alerts.testEmail(String(req.body.to || req.session.user.email)); flash(req, '✅ Test email sent to ' + (req.body.to || req.session.user.email) + '. Check the inbox (and the spam folder).'); }
  catch (e) { flash(req, 'Email error: ' + e.message); }
  res.redirect('/admin/buyers?tab=channels#email');
});
router.post('/telegram/connect', adminOnly, async (req, res) => {
  try { const u = await alerts.connectTelegram(res.locals.baseUrl); flash(req, `✅ Telegram bot @${u} connected. Buyers can now subscribe in Telegram.`); }
  catch (e) { flash(req, 'Telegram error: ' + e.message); }
  res.redirect('/admin/buyers?tab=channels#telegram');
});
router.post('/telegram/disconnect', adminOnly, (req, res) => {
  setSetting('alerts_tg_ready', '0');
  flash(req, 'Telegram alerts switched off');
  res.redirect('/admin/buyers?tab=channels#telegram');
});

// ---------- PDF, calculators, currency ----------
router.post('/pdf', adminOnly, (req, res) => {
  const b = req.body;
  for (const k of ['pdf_color', 'pdf_logo', 'pdf_footer_en', 'pdf_footer_ru', 'pdf_second_currency', 'calc_rate', 'calc_down', 'calc_years']) if (k in b) setSetting(k, String(b[k] || '').trim());
  setSetting('fx_auto', b.fx_auto ? '1' : '0');
  flash(req, 'Saved');
  res.redirect('/admin/buyers?tab=pdf');
});
router.post('/fx-refresh', adminOnly, async (req, res) => {
  try { await fx.refresh(); flash(req, '✅ Currency rates updated'); } catch (e) { flash(req, 'Rates error: ' + e.message); }
  res.redirect('/admin/buyers?tab=pdf#fx');
});
router.get('/pdf-preview', (req, res) => {
  const l = db.prepare('SELECT slug FROM listings WHERE ref=? OR slug=?').get(String(req.query.ref || '').trim().toUpperCase(), String(req.query.ref || '').trim());
  if (!l) { flash(req, 'Listing not found: ' + (req.query.ref || '')); return res.redirect('/admin/buyers?tab=pdf'); }
  const q = new URLSearchParams();
  if (req.query.agent) q.set('agent', req.query.agent);
  res.redirect((req.query.lang === 'ru' ? '/ru' : '') + '/property/' + l.slug + '/pdf' + (q.toString() ? '?' + q : ''));
});

module.exports = router;
