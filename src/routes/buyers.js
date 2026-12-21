// Buyer tools on the public site (EN at /, RU at /ru/):
//   /tools                       mortgage, rental-yield and currency calculators
//   /property/:slug/pdf          one-click PDF presentation (?agent=<id> puts that agent's contacts on it)
//   /alerts/confirm/:token       confirm an email alert
//   /alerts/unsubscribe/:token   stop an alert (one click, also used by the List-Unsubscribe header)
const express = require('express');
const { db, getSettings } = require('../db');
const fx = require('../lib/fx');
const alerts = require('../lib/alerts');

const router = express.Router();

router.get('/tools', (req, res) => {
  const R = res.locals.lang === 'ru';
  const S = res.locals.settings;
  const price = Math.max(0, parseInt(req.query.price, 10) || 0);
  const l = req.query.ref ? db.prepare(`SELECT ref, slug, title_en, title_ru, price_sale, price_rent, area_sqm FROM listings WHERE ref=? AND status != 'draft'`).get(String(req.query.ref)) : null;
  res.render('v2/tools', {
    title: R ? 'Калькуляторы: ипотека, доходность аренды, конвертер валют' : 'Property calculators: mortgage, rental yield, currency converter',
    metaDescription: R ? 'Рассчитайте ежемесячный платёж по ипотеке или рассрочке, доходность сдачи в аренду и цену объекта в рублях, долларах, евро и других валютах.' : 'Work out the monthly mortgage or instalment payment, the rental yield of a Pattaya property and its price in USD, EUR, GBP and other currencies.',
    rates: fx.rates(S), CUR_ALL: fx.ALL, fxUpdated: S.fx_updated_at,
    defaults: {
      price: price || (l && l.price_sale) || 5000000, rent: (l && l.price_rent) || 0, size: (l && l.area_sqm) || 35,
      rate: Number(S.calc_rate) || 6.5, down: Number(S.calc_down) || 30, years: Number(S.calc_years) || 10,
    },
    listing: l,
  });
});

router.get('/property/:slug/pdf', async (req, res, next) => {
  const l = db.prepare('SELECT id, status FROM listings WHERE slug=?').get(req.params.slug);
  if (!l || (l.status === 'draft' && !req.session.user)) return next();
  try {
    const r = await require('../lib/pdf').listingPdf(req.params.slug, {
      lang: res.locals.lang, baseUrl: res.locals.baseUrl, agentId: req.query.agent, cur: res.locals.cur,
    });
    res.set('X-Robots-Tag', 'noindex');
    res.set('Cache-Control', 'private, max-age=600');
    const name = `${r.l.ref}-${res.locals.settings.company_name || 'property'}.pdf`.replace(/[^\w.-]+/g, '-');
    res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${name}"`);
    res.type('application/pdf').sendFile(r.file);
  } catch (e) { next(e); }
});

function page(res, row, kind) {
  const R = res.locals.lang === 'ru';
  res.render('v2/alert-status', { title: R ? 'Подписка на новые объекты' : 'Property alert', robots: 'noindex, nofollow', row, kind });
}
router.get('/alerts/confirm/:token', async (req, res) => {
  const row = alerts.byToken(req.params.token);
  if (!row) return page(res, null, 'missing');
  if (row.status === 'pending' || row.status === 'paused') await alerts.activate(row).catch(e => console.warn('[alerts] ' + e.message));
  page(res, alerts.byToken(req.params.token), 'confirmed');
});
router.all('/alerts/unsubscribe/:token', (req, res) => {
  const row = alerts.byToken(req.params.token);
  if (!row) return page(res, null, 'missing');
  alerts.unsubscribe(row);
  if (req.method === 'POST') return res.status(200).send('ok'); // RFC 8058 one-click
  page(res, row, 'unsubscribed');
});

module.exports = router;
