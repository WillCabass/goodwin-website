// CRM data exchange API (Admin → CRM → Integrations explains every endpoint to the client).
//   Bearer token (settings crm_api_token):
//     GET  /api/crm/leads?since=2026-01-01&status=won&limit=100   list leads (newest first)
//     GET  /api/crm/leads/:id                                     one lead
//     POST /api/crm/leads                                         create a lead from another system
//     POST /api/crm/leads/:id                                     update status / quality / value / note
//     POST /api/crm/status                                        update by external_id | kommo_id | phone | lead_id
//   Secret in the URL:
//     POST /api/crm/kommo?token=…            Kommo webhook "lead status changed" → our status
//     GET  /api/crm/google-ads.csv?token=…   Google Ads offline conversions (scheduled upload)
const express = require('express');
const { db, getSettings } = require('../db');
const crm = require('../lib/crm');

const router = express.Router();

const hits = new Map();
router.use((req, res, next) => {
  const now = Date.now(), k = req.ip;
  const h = (hits.get(k) || []).filter(t => now - t < 60000);
  if (h.length >= 120) return res.status(429).json({ ok: false, error: 'Too many requests (120 per minute)' });
  h.push(now); hits.set(k, h);
  if (hits.size > 5000) hits.clear();
  next();
});

function bearer(req, res, next) {
  const t = getSettings().crm_api_token;
  const got = (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim() || String(req.query.token || '');
  if (!t || !crm.safeEq(got, t)) return res.status(401).json({ ok: false, error: 'Wrong or missing API token. Copy it from Admin → CRM → Integrations → API.' });
  next();
}

function publicLead(id) { const l = crm.getLead(id); return l ? crm.payload(l, 'lead').lead : null; }

router.get('/leads', bearer, (req, res) => {
  const where = [], p = {};
  if (req.query.since) { where.push('created_at >= @since'); p.since = String(req.query.since).replace('T', ' ').slice(0, 19); }
  if (req.query.updated_since) { where.push('COALESCE(updated_at, created_at) >= @us'); p.us = String(req.query.updated_since).replace('T', ' ').slice(0, 19); }
  if (req.query.status) { where.push('status=@status'); p.status = String(req.query.status); }
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
  const ids = db.prepare(`SELECT id FROM leads ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${limit}`).all(p);
  res.json({ ok: true, count: ids.length, leads: ids.map(r => publicLead(r.id)) });
});
router.get('/leads/:id', bearer, (req, res) => {
  const l = publicLead(Number(req.params.id));
  return l ? res.json({ ok: true, lead: l }) : res.status(404).json({ ok: false, error: 'Lead not found' });
});
router.post('/leads', bearer, async (req, res) => {
  const b = req.body || {};
  if (!b.phone && !b.email) return res.status(400).json({ ok: false, error: 'phone or email is required' });
  if (b.external_id) {
    const dup = db.prepare('SELECT id FROM leads WHERE external_id=?').get(String(b.external_id));
    if (dup) return res.json({ ok: true, id: dup.id, duplicate: true, lead: publicLead(dup.id) });
  }
  const id = crm.create(b, 'API', b.source ? String(b.source).slice(0, 40) : 'api');
  await crm.onCreated(id, 'API').catch(() => {});
  const st = crm.normStatus(b.status);
  if (st && st !== 'new') crm.update(id, { status: st }, 'API', { silent: true });
  res.status(201).json({ ok: true, id, lead: publicLead(id) });
});
function applyUpdate(id, b, res) {
  if (!id) return res.status(404).json({ ok: false, error: 'Lead not found' });
  const patch = {};
  if (b.status != null) { const st = crm.normStatus(b.status); if (!st) return res.status(400).json({ ok: false, error: `Unknown status “${b.status}”. Use: ${crm.STATUS_KEYS.join(', ')}` }); patch.status = st; }
  for (const k of ['quality', 'lost_reason', 'deal_value', 'note']) if (b[k] !== undefined) patch[k] = b[k];
  if (b.external_id) db.prepare('UPDATE leads SET external_id=COALESCE(external_id, ?) WHERE id=?').run(String(b.external_id).slice(0, 200), id);
  const l = crm.update(id, patch, b.actor ? String(b.actor).slice(0, 40) : 'API');
  res.json({ ok: true, lead: crm.payload(l, 'lead').lead });
}
router.post('/leads/:id', bearer, (req, res) => applyUpdate(crm.findLead({ id: req.params.id }), req.body || {}, res));
router.patch('/leads/:id', bearer, (req, res) => applyUpdate(crm.findLead({ id: req.params.id }), req.body || {}, res));
router.post('/status', bearer, (req, res) => applyUpdate(crm.findLead(req.body || {}), req.body || {}, res));

// Kommo → site: Settings → Integrations → Web hooks in Kommo, event "Lead status changed".
// Body is form-encoded: leads[status][0][id], [status_id], [pipeline_id], [old_status_id].
router.post('/kommo', (req, res) => {
  const conf = crm.kommoConf();
  if (!conf.hookToken || !crm.safeEq(String(req.query.token || ''), conf.hookToken)) return res.status(401).send('bad token');
  const b = req.body || {};
  const list = [...(b.leads?.status || []), ...(b.leads?.update || [])];
  let n = 0;
  for (const x of Array.isArray(list) ? list : Object.values(list)) {
    const id = crm.findLead({ kommo_id: x.id });
    if (!id) continue;
    const st = crm.mapKommoStatus(x.status_id, conf);
    const patch = {};
    if (st) patch.status = st;
    if (x.price != null && Number(x.price) > 0 && (st === 'won' || !st)) patch.deal_value = x.price;
    if (Object.keys(patch).length) { crm.update(id, patch, 'Kommo'); n++; }
  }
  db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('crm_kommo_last_hook', ?)").run(new Date().toISOString() + ` · ${n} updated`);
  res.send('ok');
});

// Google Ads → Tools → Conversions → Uploads → Schedules → HTTPS (username any, password = token) or ?token=
router.get('/google-ads.csv', (req, res) => {
  const t = getSettings().crm_gads_token;
  let got = String(req.query.token || '');
  const auth = req.get('authorization') || '';
  if (!got && /^Basic /i.test(auth)) got = Buffer.from(auth.slice(6), 'base64').toString().split(':').slice(1).join(':');
  if (!t || !crm.safeEq(got, t)) return res.status(401).set('WWW-Authenticate', 'Basic realm="conversions"').send('Unauthorized');
  res.type('text/csv').set('Cache-Control', 'no-store').send(crm.googleAdsCsv());
});

module.exports = router;
