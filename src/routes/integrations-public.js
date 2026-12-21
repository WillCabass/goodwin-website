// Public endpoints of Admin → Integrations, protected by long random tokens:
//   /cal/<token>.ics        viewings calendar (per agent or whole team) for Google / Apple / Outlook calendars
//   /feeds/leads.csv?token= live leads table for Google Sheets =IMPORTDATA()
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
module.exports = router;
