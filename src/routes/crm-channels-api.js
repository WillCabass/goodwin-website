// Webhooks for CRM channels (src/lib/crm-channels.js). Mounted before the JSON parser: Meta signs the raw body.
//   GET/POST /api/crm-channels/meta    — Facebook Messenger, Instagram Direct, WhatsApp Cloud API (one app, one URL)
//   POST     /api/crm-channels/tiktok?key=…  — TikTok lead forms (TikTok Leads Center / Zapier / Make)
const express = require('express');
const crypto = require('crypto');
const C = require('../lib/crm-channels');

const router = express.Router();
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && a.length > 0 && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Meta checks the URL once when you save it in the app dashboard
router.get('/meta', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && same(String(req.query['hub.verify_token'] || ''), C.conf().verify)) return res.type('text/plain').send(String(req.query['hub.challenge'] || ''));
  res.status(403).end();
});
router.post('/meta', express.raw({ type: '*/*', limit: '2mb' }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!C.signatureOk(raw, req.get('x-hub-signature-256'))) return res.status(401).end();
  res.sendStatus(200); // answer at once (Meta retries slow webhooks), work in the background
  let body = {};
  try { body = JSON.parse(raw.toString('utf8')); } catch { return; }
  C.onMeta(body).catch(e => console.warn('[crm-channels] meta: ' + e.message));
});

router.post('/tiktok', express.json({ limit: '200kb' }), express.urlencoded({ extended: true, limit: '200kb' }), (req, res) => {
  const key = String(req.query.key || req.get('x-crm-key') || '');
  if (!same(key, C.conf().tiktokKey)) return res.status(401).json({ ok: false, error: 'Wrong key' });
  const id = C.tiktokLead(req.body || {});
  if (!id) return res.status(400).json({ ok: false, error: 'No name, phone or e-mail in the lead' });
  res.json({ ok: true, id });
});

module.exports = router;
