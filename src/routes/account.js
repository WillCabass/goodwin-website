// Public pages for buyers and the team (EN at /, RU at /ru/):
//   /account                 buyer account: favourites, alerts, recently viewed (sign in with Google or an email link)
//   /account/login/:token    one-time email link
//   /agents, /agents/:code   public agent profiles with their listings; requests go straight to that agent
const express = require('express');
const { db } = require('../db');
const BA = require('../lib/buyer-account');
const { search, BASE, COLS } = require('../lib/search');
const SEO = require('../lib/seo');
const { tr } = require('../i18n');
const { pageMeta } = require('../content/page-meta');

const router = express.Router();
const back = v => (v && /^\/[a-z0-9/_-]*$/i.test(v) ? v : '/account');

router.get('/account', (req, res, next) => {
  if (!BA.enabled(res.locals.settings)) return next();
  const R = res.locals.lang === 'ru';
  const b = BA.current(req);
  const cards = ids => ids.length ? db.prepare(`SELECT ${COLS} ${BASE} WHERE l.id IN (${ids.map(() => '?').join(',')}) AND l.status != 'draft'`).all(...ids).sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id)) : [];
  let data = null;
  if (b) { const o = BA.overview(b); data = { favs: cards(o.favs), viewed: cards(o.viewed.filter(id => !o.favs.includes(id))).slice(0, 8), alerts: o.alerts }; }
  res.render('v2/account', {
    title: tr(res.locals.lang, 'My account', 'Личный кабинет', 'บัญชีของฉัน'), robots: 'noindex, follow',
    b, data, methods: BA.methods(res.locals.settings), error: req.query.error || null, sent: req.query.sent || null,
  });
});
router.get('/account/google', (req, res) => {
  const url = require('../lib/oauth').startUrl(req, 'google', { purpose: 'buyer', back: back(req.query.back), lang: res.locals.lang });
  if (!url) return res.redirect(res.locals.u('/account'));
  req.session.save(() => res.redirect(url));
});
router.post('/account/email', async (req, res) => {
  const lang = res.locals.lang;
  try {
    if (req.body.website) return res.redirect(res.locals.u('/account') + '?sent=1'); // honeypot
    await BA.sendLink(req.body.email, lang, res.locals.baseUrl, back(req.body.back));
    res.redirect(res.locals.u('/account') + '?sent=1');
  } catch (e) {
    console.warn('[account] email link: ' + e.message);
    res.redirect(res.locals.u('/account') + '?error=' + encodeURIComponent(e.status ? e.message : (lang === 'ru' ? 'Не удалось отправить письмо' : 'Could not send the email')));
  }
});
router.get('/account/login/:token', (req, res) => {
  const r = BA.useLink(req.params.token);
  if (!r) return res.redirect(res.locals.u('/account') + '?error=' + encodeURIComponent(res.locals.lang === 'ru' ? 'Ссылка устарела, запросите новую' : 'The link has expired, ask for a new one'));
  const b = BA.upsert({ email: r.email, provider: 'email', lang: r.lang }, req);
  BA.setCookie(res, b.id);
  res.redirect(res.locals.u(back(r.back)) + '?signed=1');
});
router.post('/account/profile', (req, res) => {
  const b = BA.current(req);
  if (b) db.prepare('UPDATE buyers SET name=?, phone=? WHERE id=?').run(String(req.body.name || '').slice(0, 120) || null, String(req.body.phone || '').slice(0, 40) || null, b.id);
  res.redirect(res.locals.u('/account') + '#profile');
});
router.post('/account/logout', (req, res) => { BA.logout(res); res.redirect(res.locals.u('/')); });

// ---------- agents ----------
const AGENT_COLS = 'id, name, phone, whatsapp, line_id, languages, photo, ref_code, bio_en, bio_ru, title_en, title_ru';
function agentsList() {
  return db.prepare(`SELECT ${AGENT_COLS},
      (SELECT COUNT(*) FROM listings l WHERE l.agent_id=u.id AND l.status IN ('published','reserved')) AS n,
      (SELECT COUNT(*) FROM listings l WHERE l.agent_id=u.id AND l.status IN ('sold','rented')) AS done
    FROM users u WHERE active=1 AND COALESCE(public_profile,1)=1 AND role <> 'admin' AND ref_code IS NOT NULL ORDER BY n DESC, name`).all();
}
router.get('/agents', (req, res) => {
  const R = res.locals.lang === 'ru';
  res.render('v2/agents', { title: tr(res.locals.lang, 'Our agents', 'Наши агенты', 'เอเจนต์ของเรา'), metaDescription: pageMeta(res, 'agents'), agents: agentsList() });
});
router.get('/agents/:code', (req, res, next) => {
  const a = db.prepare(`SELECT ${AGENT_COLS} FROM users u WHERE ref_code=? AND active=1 AND COALESCE(public_profile,1)=1 AND role<>'admin'`).get(String(req.params.code).toLowerCase());
  if (!a) return next();
  const R = res.locals.lang === 'ru';
  const listings = search({ agent: a.id, per: 24, featuredFirst: true });
  const done = db.prepare(`SELECT COUNT(*) n FROM listings WHERE agent_id=? AND status IN ('sold','rented')`).get(a.id).n;
  const { baseUrl, u, t } = res.locals;
  const ld = [SEO.breadcrumbs([[t.home, u('/')], [tr(res.locals.lang, 'Agents', 'Агенты', 'เอเจนต์'), u('/agents')], [a.name]], baseUrl), {
    '@context': 'https://schema.org', '@type': 'RealEstateAgent', name: a.name, url: baseUrl + u('/agents/' + a.ref_code),
    image: a.photo ? (s => /^https?:/.test(s) ? s : baseUrl + s)(res.locals.img(a.photo)) : undefined, telephone: a.phone || undefined,
    knowsLanguage: a.languages ? a.languages.split(/[\s·,/]+/).filter(Boolean) : undefined,
    worksFor: { '@id': baseUrl + '/#org' },
  }];
  res.render('v2/agent', {
    title: tr(res.locals.lang, `${a.name}, real estate agent in Pattaya`, `${a.name}, агент по недвижимости в Паттайе`, `${a.name} เอเจนต์อสังหาริมทรัพย์ในพัทยา`),
    metaDescription: ((a['bio_' + res.locals.lang] || a.bio_en)) ? SEO.plain((a['bio_' + res.locals.lang] || a.bio_en), 155) : tr(res.locals.lang, `${a.name}: listings, languages and contacts. Message the agent directly on WhatsApp or LINE.`, `${a.name}: объекты, языки и контакты. Напишите агенту напрямую в WhatsApp или LINE.`, `${a.name}: รายการทรัพย์สิน ภาษา และช่องทางติดต่อ ทักเอเจนต์ได้โดยตรงผ่าน WhatsApp หรือ LINE`),
    a, listings, done, ld,
  });
});

module.exports = router;
