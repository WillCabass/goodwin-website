// CMS → Marketing: autoposting (Telegram, Facebook, Instagram, LINE), ad feeds (Meta, Google), portal feeds, share previews.
const express = require('express');
const crypto = require('crypto');
const { db, getSettings } = require('../db');
const M = require('../lib/marketing');
const AP = require('../lib/autopost');
const FEEDS = require('../lib/feeds');
const GUIDE = require('../content/marketing-guide');
const HELP = require('../content/marketing-help');

const router = express.Router();
const flash = (req, msg) => { req.session.flash = msg; };
const GRAPH = 'https://graph.facebook.com/v26.0';

router.use((req, res, next) => {
  const base = M.publicBase(req);
  Object.assign(res.locals, {
    mk: M, GUIDE, base,
    gv: { ...res.locals.gv, fbRedirect: base + '/admin/marketing/meta/callback', privacy: base + '/privacy' },
  });
  next();
});
const help = (res, key) => Object.assign(res.locals, { help: HELP[key] || null, helpKey: key });

// ---------- Autoposting ----------
router.get('/', (req, res) => {
  help(res, 'marketing-autopost');
  const c = M.config(), s = M.secrets(), S = getSettings();
  const status = req.query.status || '';
  const posts = db.prepare(`SELECT p.*, l.ref, l.title_en, l.slug FROM social_posts p LEFT JOIN listings l ON l.id=p.listing_id
    ${status ? 'WHERE p.status=?' : ''} ORDER BY p.id DESC LIMIT 100`).all(...(status ? [status] : []));
  const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM social_posts GROUP BY status').all().map(r => [r.status, r.n]));
  const an = require('../lib/analytics').secrets();
  res.render('admin/marketing-autopost', {
    title: 'Auto posting', tab: 'autopost', c, posts, counts, status,
    sec: { telegram: !!s.telegram_token, telegramLeadBot: !s.telegram_token && !!S.telegram_bot_token, fb: !!s.fb_page_token, line: !!s.line_token, tgMask: M.masked(s.telegram_token), lineMask: M.masked(s.line_token) },
    metaApp: !!(an.meta_app_id && an.meta_app_secret), pages: req.session.mkPages || null,
    aiOn: require('../lib/ai').enabled(), https: /^https:\/\//.test(res.locals.base),
  });
});

router.post('/settings', (req, res) => {
  const b = req.body, c = M.config();
  const turningOn = !!b.autopost_on && !c.autopost_on;
  const patch = {
    autopost_on: !!b.autopost_on, mode: b.mode === 'auto' ? 'auto' : 'approve',
    on_new: !!b.on_new, on_price_drop: !!b.on_price_drop, use_ai: !!b.use_ai,
    min_drop_pct: Math.max(0, Math.min(50, Number(b.min_drop_pct) || 0)),
    max_photos: Math.max(1, Math.min(10, Number(b.max_photos) || 8)), hashtags: String(b.hashtags || '').slice(0, 500),
  };
  if (turningOn) { patch.since = new Date().toISOString(); AP.snapshotAll(); } // don't post the whole existing catalogue
  M.saveConfig(patch);
  flash(req, patch.autopost_on ? (turningOn ? 'Autoposting is on. Listings published from now on and new price drops will be posted.' : 'Saved') : 'Saved. Autoposting is off.');
  res.redirect('/admin/marketing');
});

router.post('/channel/:ch', (req, res) => {
  const ch = req.params.ch, b = req.body;
  if (!M.CHANNELS.includes(ch)) return res.redirect('/admin/marketing');
  const lang = b.lang === 'ru' ? 'ru' : 'en';
  if (ch === 'telegram') {
    if (String(b.token || '').trim()) M.saveSecrets({ telegram_token: String(b.token).trim() });
    if (b.token_clear) M.saveSecrets({ telegram_token: '' });
    let chat = String(b.chat_id || '').trim().replace(/^(https?:\/\/)?t\.me\//, '@');
    if (chat && !/^@|^-?\d+$/.test(chat)) chat = '@' + chat;
    M.saveConfig({ channels: { telegram: { on: !!b.on, chat_id: chat, lang } } });
  } else if (ch === 'line') {
    if (String(b.token || '').trim()) M.saveSecrets({ line_token: String(b.token).trim() });
    if (b.token_clear) M.saveSecrets({ line_token: '' });
    M.saveConfig({ channels: { line: { on: !!b.on, lang } } });
  } else {
    M.saveConfig({ channels: { [ch]: { on: !!b.on, lang } } });
  }
  flash(req, `${M.CHANNEL_NAME[ch]}: saved`);
  res.redirect('/admin/marketing#ch-' + ch);
});

router.post('/channel/:ch/test', async (req, res) => {
  try { flash(req, await AP.test(req.params.ch)); } catch (e) { flash(req, '⚠️ ' + e.message); }
  res.redirect('/admin/marketing#ch-' + (req.params.ch === 'instagram' ? 'facebook' : req.params.ch));
});

// Facebook / Instagram: OAuth with the Meta app from Analytics, then pick a page
router.get('/meta/connect', (req, res) => {
  const an = require('../lib/analytics').secrets();
  if (!an.meta_app_id || !an.meta_app_secret) { flash(req, 'First add the Meta app ID and secret in Analytics → Meta (see the steps on this page).'); return res.redirect('/admin/marketing#ch-facebook'); }
  const state = crypto.randomBytes(18).toString('base64url');
  req.session.mkMeta = { state, at: Date.now() };
  const url = 'https://www.facebook.com/v26.0/dialog/oauth?' + new URLSearchParams({
    client_id: an.meta_app_id, redirect_uri: res.locals.gv.fbRedirect, state, response_type: 'code',
    scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,business_management',
  });
  req.session.save(() => res.redirect(url));
});
router.get('/meta/callback', async (req, res) => {
  const saved = req.session.mkMeta; delete req.session.mkMeta;
  try {
    if (req.query.error) throw new Error(req.query.error_description || req.query.error);
    if (!saved || saved.state !== req.query.state || Date.now() - saved.at > 15 * 60000) throw new Error('Authorization expired, please try again');
    const an = require('../lib/analytics').secrets();
    const j = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); const x = await r.json(); if (!r.ok) throw new Error(x.error?.message || r.statusText); return x; };
    const short = await j(`${GRAPH}/oauth/access_token?` + new URLSearchParams({ client_id: an.meta_app_id, client_secret: an.meta_app_secret, redirect_uri: res.locals.gv.fbRedirect, code: String(req.query.code || '') }));
    const long = await j(`${GRAPH}/oauth/access_token?` + new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: an.meta_app_id, client_secret: an.meta_app_secret, fb_exchange_token: short.access_token })).catch(() => short);
    M.saveSecrets({ fb_user_token: long.access_token });
    const pages = await AP.metaPages(long.access_token);
    req.session.mkPages = pages.map(p => ({ id: p.id, name: p.name, ig: p.ig }));
    flash(req, pages.length ? `Found ${pages.length} page(s). Pick the page below.` : 'No pages found. Make sure you chose your pages when Facebook asked.');
  } catch (e) { flash(req, '⚠️ Facebook: ' + e.message); }
  res.redirect('/admin/marketing#ch-facebook');
});
router.post('/meta/page', async (req, res) => {
  try {
    const s = M.secrets();
    let page;
    if (req.body.manual_token) {
      // manual: page access token pasted from Graph API Explorer
      const t = String(req.body.manual_token).trim();
      const r = await fetch(`${GRAPH}/me?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(t)}`);
      const p = await r.json();
      if (!r.ok) throw new Error(p.error?.message || 'token check failed');
      page = { id: p.id, name: p.name, token: t, ig: p.instagram_business_account || null };
    } else {
      if (!s.fb_user_token) throw new Error('Connect with Facebook first');
      page = (await AP.metaPages(s.fb_user_token)).find(p => p.id === req.body.page_id);
      if (!page) throw new Error('Page not found');
    }
    M.saveSecrets({ fb_page_token: page.token });
    M.saveConfig({ channels: { facebook: { page_id: page.id, page_name: page.name }, instagram: { ig_user_id: page.ig?.id || '', ig_username: page.ig?.username || '' } } });
    delete req.session.mkPages;
    flash(req, `Page “${page.name}” connected${page.ig ? ` with Instagram @${page.ig.username}` : ' (no Instagram business account is linked to it)'}. Now tick On and press Save.`);
  } catch (e) { flash(req, '⚠️ ' + e.message); }
  res.redirect('/admin/marketing#ch-facebook');
});
router.post('/meta/disconnect', (req, res) => {
  M.saveSecrets({ fb_page_token: '', fb_user_token: '' });
  M.saveConfig({ channels: { facebook: { on: false, page_id: '', page_name: '' }, instagram: { on: false, ig_user_id: '', ig_username: '' } } });
  flash(req, 'Facebook and Instagram disconnected');
  res.redirect('/admin/marketing#ch-facebook');
});

// posts: manual, edit, send, skip, delete
router.post('/posts/new', async (req, res) => {
  const ref = String(req.body.ref || '').trim();
  const l = db.prepare('SELECT id FROM listings WHERE ref=? OR id=?').get(ref, Number(ref) || -1);
  const only = [].concat(req.body.channels || []).filter(ch => M.CHANNELS.includes(ch));
  if (!l) flash(req, `Listing “${ref}” not found`);
  else if (!only.length) flash(req, 'Choose at least one channel');
  else {
    try { const ids = await AP.createPosts(l.id, 'manual', {}, { only, forceDraft: true }); flash(req, `${ids.length} draft(s) created. Check the text and press Send.`); }
    catch (e) { flash(req, '⚠️ ' + e.message); }
  }
  res.redirect('/admin/marketing#queue');
});
router.post('/posts/:id', async (req, res) => {
  const id = Number(req.params.id), a = req.body.action;
  const p = db.prepare('SELECT * FROM social_posts WHERE id=?').get(id);
  if (!p) return res.redirect('/admin/marketing#queue');
  if (typeof req.body.text === 'string' && ['draft', 'error'].includes(p.status)) db.prepare('UPDATE social_posts SET text=? WHERE id=?').run(req.body.text.slice(0, 5000), id);
  if (a === 'send') {
    const r = await AP.sendPost(id);
    flash(req, r.status === 'sent' ? `✅ Posted to ${M.CHANNEL_NAME[r.channel]}` : `⚠️ ${M.CHANNEL_NAME[r.channel]}: ${r.error}`);
  } else if (a === 'skip') { db.prepare(`UPDATE social_posts SET status='skipped' WHERE id=?`).run(id); flash(req, 'Skipped'); }
  else if (a === 'delete') { db.prepare('DELETE FROM social_posts WHERE id=?').run(id); flash(req, 'Deleted from the list (if it was posted, it stays in the channel)'); }
  else flash(req, 'Text saved');
  res.redirect('/admin/marketing' + (req.query.status ? '?status=' + req.query.status : '') + '#queue');
});
router.post('/posts-approve-all', async (req, res) => {
  const n = db.prepare(`UPDATE social_posts SET status='queued' WHERE status='draft'`).run().changes;
  flash(req, `${n} post(s) queued — they go out within a few minutes`);
  res.redirect('/admin/marketing#queue');
});

// ---------- Ad feeds ----------
router.get('/feeds', (req, res) => {
  help(res, 'marketing-feeds');
  res.render('admin/marketing-feeds', { title: 'Auto posting', tab: 'feeds', key: M.feedKey(), n: FEEDS.counts(), c: M.config() });
});
router.post('/feeds', (req, res) => {
  if (req.body.action === 'newkey') { M.newFeedKey(); flash(req, 'New feed links created. Update them in Meta, Google and portals — the old links stop working now.'); }
  else { M.saveConfig({ feeds_include_reserved: !!req.body.feeds_include_reserved, utm: !!req.body.utm }); flash(req, 'Saved'); }
  res.redirect('/admin/marketing/' + (req.body.back === 'portals' ? 'portals' : 'feeds'));
});

// ---------- Portals ----------
router.get('/portals', (req, res) => {
  help(res, 'marketing-portals');
  res.render('admin/marketing-portals', { title: 'Auto posting', tab: 'portals', key: M.feedKey(), n: FEEDS.counts(), c: M.config() });
});
router.post('/portals/:name', (req, res) => {
  const n = req.params.name, b = req.body;
  if (M.PORTALS[n]) M.saveConfig({ portals: { [n]: { on: !!b.on, scope: ['all', 'exclusive', 'featured'].includes(b.scope) ? b.scope : 'all', agent_id: String(b.agent_id || '').trim().slice(0, 80) } } });
  flash(req, `${M.PORTALS[n]?.name || n}: saved`);
  res.redirect('/admin/marketing/portals#p-' + n);
});

// ---------- Share & previews ----------
router.get('/share', (req, res) => {
  help(res, 'marketing-share');
  const sample = db.prepare(`SELECT id, ref, slug, title_en FROM listings WHERE status='published' ORDER BY featured DESC, id DESC LIMIT 1`).get();
  const project = db.prepare(`SELECT id, slug, name FROM projects ORDER BY featured DESC, id DESC LIMIT 1`).get();
  res.render('admin/marketing-share', { title: 'Auto posting', tab: 'share', sample, project });
});

module.exports = router;
