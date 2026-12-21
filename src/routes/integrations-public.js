// Public endpoints of Admin → Integrations, protected by long random tokens:
//   /cal/<token>.ics        viewings calendar (per agent or whole team) for Google / Apple / Outlook calendars
//   /feeds/leads.csv?token= live leads table for Google Sheets =IMPORTDATA()
//   /qr.svg?u=/path         QR code of a page of this site (WeChat share)
const express = require('express');
const { getSettings } = require('../db');
const I = require('../lib/integrations');

const router = express.Router();
router.get('/cal/:token.ics', (req, res) => {
  const c = I.calendarFor(String(req.params.token));
  if (!c) return res.status(404).type('text/plain').send('Calendar not found. Copy the link again in Admin → Integrations → Calendar.');
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  res.send(I.ics(c.leads, c.name));
});
router.get('/feeds/leads.csv', (req, res) => {
  const t = getSettings().sheets_token;
  if (!t || !I.safeEq(String(req.query.token || ''), t)) return res.status(403).type('text/plain').send('Wrong or old link. Copy it again in Admin → Integrations → Google Sheets.');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
  res.send(I.leadsCsv());
});
// QR code (SVG) for a page of this site, e.g. the WeChat share dialog: /qr.svg?u=/property/slug
router.get('/qr.svg', async (req, res) => {
  const p = String(req.query.u || '/');
  if (!p.startsWith('/') || p.startsWith('//') || p.length > 600) return res.status(400).send('Bad link');
  const base = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const svg = await require('qrcode').toString(base + p, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0F1D24', light: '#FFFFFF' } });
  res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': 'noindex' }).send(svg);
});
module.exports = router;
