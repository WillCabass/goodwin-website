// Admin → Dashboard extras (/admin/dashboard/*): widget layout, AI brief, ad spend, catalogue quality list.
// The dashboard page itself is GET /admin (routes/admin.js) and is built by src/lib/dashboard.js.
const express = require('express');
const { db, getSettings, setSetting } = require('../db');
const dash = require('../lib/dashboard');
const ad = require('../lib/adspend');
const { CHANNELS } = require('../lib/crm');

const router = express.Router();
const page = (res, name, data) => res.render('v2/admin/' + name, { ...data, view: 'admin/' + name, design: 'v2', section: 'dash' });
const flash = (req, msg) => { req.session.flash = msg; };
// ad spend is agency-wide money: people who see all leads and run analytics / marketing / settings
const canSpend = p => p.leads === 'all' && (p.analytics || p.marketing || p.settings);
const spendOnly = (req, res, next) => canSpend(req.perms) ? next() : require('../lib/perms').deny(req, res);

// widget order / hidden / brief language (per user)
router.post('/layout', (req, res) => {
  const b = req.body || {};
  const lay = dash.saveLayout(dash.scope(req), { order: b.order, hidden: b.hidden, lang: b.lang, reset: !!b.reset });
  res.json({ ok: true, layout: lay });
});

// AI brief: cached once a day per user and language; ?force=1 regenerates
router.post('/brief', async (req, res) => {
  const sc = dash.scope(req);
  const lang = ['ru', 'en'].includes(req.body.lang) ? req.body.lang : dash.layout(sc).lang;
  try {
    const cached = !req.body.force && dash.cachedBrief(sc, lang);
    const b = cached || await dash.makeBrief(sc, lang);
    const tasks = Object.fromEntries(dash.tasks(sc).map(t => [t.id, t]));
    res.json({ ok: true, brief: b, at: res.locals.fmtDate(b.at, 'time'), links: Object.fromEntries(b.focus.map(f => [f.id, tasks[f.id] ? tasks[f.id].link : ''])) });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

// catalogue problems → list with edit links
router.get('/catalog', (req, res) => {
  const sc = dash.scope(req);
  if (sc.listings === 'none') return require('../lib/perms').deny(req, res);
  const issue = dash.ISSUES[req.query.issue] ? req.query.issue : 'stale';
  page(res, 'dash-catalog', { title: 'Catalogue quality', issue, ISSUES: dash.ISSUES, rows: dash.catalogList(sc, issue), counts: dash.catalog(sc), aiOk: !!req.perms.ai });
});

// ---------- ad spend ----------
router.get('/spend', spendOnly, (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const rows = db.prepare(`SELECT channel, source, MIN(day) d1, MAX(day) d2, SUM(amount) amount, currency, SUM(amount_thb) thb, COUNT(*) days, MAX(note) note
    FROM ad_spend WHERE day > date('now', @d) GROUP BY channel, source, currency ORDER BY thb DESC`).all({ d: `-${days} days` });
  const s = getSettings();
  page(res, 'dash-spend', { title: 'Ad spend', days, rows, sp: dash.spend(days), st: ad.status(), conf: ad.config(), CHANNELS, commission: Number(s.dash_commission_pct) > 0 ? Number(s.dash_commission_pct) : 3,
  });
});
router.post('/spend/manual', spendOnly, (req, res) => {
  try {
    const b = req.body;
    const n = ad.addManual({ channel: CHANNELS[b.channel] ? b.channel : 'paid_other', from: b.from, to: b.to || b.from, amount: b.amount, currency: (b.currency || 'THB').toUpperCase(), note: String(b.note || '').slice(0, 200) });
    flash(req, `Saved: spread over ${n} ${n === 1 ? 'day' : 'days'}`);
  } catch (e) { flash(req, e.message); }
  res.redirect('/admin/dashboard/spend');
});
router.post('/spend/clear', spendOnly, (req, res) => {
  const n = ad.clearManual(req.body.channel, req.body.from, req.body.to);
  flash(req, `Deleted ${n} ${n === 1 ? 'day' : 'days'} of manual spend`);
  res.redirect('/admin/dashboard/spend');
});
router.post('/spend/settings', spendOnly, (req, res) => {
  const b = req.body, patch = {};
  if (b.meta_account_id !== undefined) {
    const [id, name, cur] = String(b.meta_account_id).split('|');
    Object.assign(patch, { meta_account_id: id || '', meta_account_name: name || '', meta_currency: cur || '' });
  }
  for (const k of ['gads_customer_id', 'gads_login_customer_id']) if (b[k] !== undefined) patch[k] = String(b[k]).trim();
  if (b.gads_dev_token) patch.gads_dev_token = String(b.gads_dev_token).trim();
  if (b.gads_dev_token_clear) patch.gads_dev_token = '';
  ad.saveConfig(patch);
  if (b.commission !== undefined) { const c = Number(String(b.commission).replace(',', '.')); if (c > 0 && c <= 100) setSetting('dash_commission_pct', String(c)); }
  flash(req, 'Saved');
  res.redirect('/admin/dashboard/spend');
});
router.get('/spend/meta-accounts', spendOnly, async (req, res) => {
  try { res.json({ ok: true, accounts: await ad.metaAccounts() }); } catch (e) { res.json({ ok: false, error: e.message }); }
});
router.post('/spend/sync', spendOnly, async (req, res) => {
  const r = await ad.sync();
  const errs = Object.entries(r).filter(([, v]) => v && v.error).map(([k, v]) => `${k === 'meta_ads' ? 'Meta' : 'Google Ads'}: ${v.error}`);
  const ok = Object.entries(r).filter(([, v]) => v && v.rows !== undefined).map(([k, v]) => `${k === 'meta_ads' ? 'Meta' : 'Google Ads'}: ${v.rows} days`);
  flash(req, [...ok, ...errs].join(' · ') || 'Nothing is connected yet');
  res.redirect('/admin/dashboard/spend');
});

module.exports = router;
