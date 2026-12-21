// Saved-search API. Mounted at /api/alerts BEFORE the global body parsers (LINE needs the raw body to check its signature).
//   POST /api/alerts           — create a saved search from the site (JSON)
//   POST /api/alerts/telegram  — Telegram bot webhook (set by Admin → Buyer tools → Connect bot)
//   POST /api/alerts/line      — LINE Messaging API webhook
const express = require('express');
const crypto = require('crypto');
const alerts = require('../lib/alerts');
const { getSettings } = require('../db');
const { CURRENCIES } = require('../i18n');

const router = express.Router();
const hits = new Map();

router.post('/', express.json({ limit: '20kb' }), (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true }); // honeypot
  const now = Date.now();
  const h = (hits.get(req.ip) || []).filter(t => now - t < 10 * 60 * 1000);
  if (h.length >= 8) return res.status(429).json({ ok: false, error: 'Too many requests' });
  h.push(now); hits.set(req.ip, h);
  if (hits.size > 5000) hits.clear();
  try {
    const filters = alerts.filtersFromUrl(b.path, b.search);
    const out = alerts.create({
      filters, channel: String(b.channel || ''), email: b.email, name: b.name, lang: b.lang,
      cur: CURRENCIES[b.cur] ? b.cur : 'THB', frequency: b.frequency,
      baseUrl: process.env.BASE_URL || `${req.protocol}://${req.get('host')}`,
    });
    res.json(out);
  } catch (e) { res.status(e.status || 500).json({ ok: false, error: e.message }); }
});

// Preview for the subscribe dialog: what will be saved and how many listings match now
router.get('/preview', (req, res) => {
  const f = alerts.filtersFromUrl(req.query.path, req.query.search);
  const lang = req.query.lang === 'ru' ? 'ru' : 'en';
  res.json({ label: alerts.label(f, lang, CURRENCIES[req.query.cur] ? req.query.cur : 'THB'), count: f.watch ? null : alerts.countMatches(f), watch: !!f.watch, channels: alerts.channels() });
});

router.post('/telegram', express.json({ limit: '1mb' }), (req, res) => {
  const s = getSettings();
  const got = String(req.get('x-telegram-bot-api-secret-token') || '');
  if (!s.alerts_tg_secret || got.length !== s.alerts_tg_secret.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(s.alerts_tg_secret))) return res.status(401).end();
  res.json({ ok: true }); // answer Telegram at once, work in the background
  alerts.onTelegramUpdate(req.body || {}).catch(e => console.warn('[alerts] telegram: ' + e.message));
});

router.post('/line', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!alerts.lineSignatureOk(raw, req.get('x-line-signature'))) return res.status(401).end();
  res.json({ ok: true });
  let body = {};
  try { body = JSON.parse(raw.toString('utf8')); } catch {}
  alerts.onLineEvents(body.events).catch(e => console.warn('[alerts] line: ' + e.message));
});

module.exports = router;
