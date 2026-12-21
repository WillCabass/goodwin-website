// CMS → Setup: one-time setup checklist with step-by-step guides (EN/RU) and automatic status checks.
const express = require('express');
const { getSettings, setSetting } = require('../db');
const GUIDE = require('../content/setup-guide');

const router = express.Router();

// true = done, false = not yet, null = can't be checked automatically (user marks it)
function status(s) {
  const ai = require('../lib/ai');
  let analytics = !!(s.gtm_id || s.meta_pixel_id);
  try { analytics = analytics || Object.values(JSON.parse(s.analytics_config || '{}')).some(Boolean); } catch {}
  return {
    basics: !!(s.company_name && s.phone && (s.whatsapp || s.line_id) && s.email),
    indexing: !process.env.NOINDEX && !!process.env.BASE_URL,
    gsc: !!(s.gsc_refresh_token && s.gsc_last_submit),
    yandex: !!s.yandex_verification,
    bing: null,
    analytics,
    ai: ai.enabled(),
    mcp: !!(s.mcp_token || process.env.MCP_TOKEN),
    routine: null,
  };
}
const manual = s => { try { return JSON.parse(s.setup_done || '{}'); } catch { return {}; } };

router.get('/', (req, res) => {
  const s = getSettings();
  const auto = status(s), man = manual(s);
  const items = GUIDE.map(g => ({ g, auto: auto[g.id], done: auto[g.id] === true || (auto[g.id] === null && !!man[g.id]) }));
  const required = items.filter(i => !i.g.optional);
  res.render('admin/setup', { title: 'Setup', items, doneCount: required.filter(i => i.done).length, total: required.length });
});
router.post('/mark', (req, res) => {
  if (req.session.user.role !== 'admin') return res.status(403).send('Admins only');
  const s = getSettings(), man = manual(s);
  const id = String(req.body.id || '');
  if (GUIDE.some(g => g.id === id)) { man[id] = req.body.done === '1'; setSetting('setup_done', JSON.stringify(man)); }
  res.redirect('/admin/setup#' + id);
});
module.exports = router;
