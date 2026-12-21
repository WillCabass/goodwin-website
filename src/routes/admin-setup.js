// CMS → Setup: one-time setup checklist with step-by-step guides (EN/RU) and automatic status checks.
const express = require('express');
const { getSettings, setSetting } = require('../db');
const GUIDE = require('../content/setup-guide');

const router = express.Router();

// true = done, false = not yet, null = can't be checked automatically (user marks it)
function status(s) {
  const ai = require('../lib/ai');
  let analytics = !!(s.gtm_id || s.meta_pixel_id);
  try { const a = JSON.parse(s.analytics_config || '{}'); analytics = analytics || ['ga4_id', 'gtm_id', 'ym_id', 'meta_pixel_id', 'ads_id'].some(k => a[k]); } catch {}
  return {
    basics: !!(s.company_name && s.phone && (s.whatsapp || s.line_id) && s.email),
    indexing: !process.env.NOINDEX && !!process.env.BASE_URL,
    gsc: !!(s.gsc_refresh_token && s.gsc_last_submit),
    yandex: !!(s.yw_last_submit || s.yandex_verification),
    domain: s.seo_main_host === '1' || null,
    bing: null,
    analytics,
    ai: ai.enabled(),
    mcp: !!(s.mcp_token || process.env.MCP_TOKEN),
    bots: require('../lib/bots').list().some(b => b.enabled) || null,
    autopost: (() => { const c = require('../lib/marketing').config(); return (c.autopost_on && require('../lib/marketing').CHANNELS.some(k => c.channels[k].on)) || null; })(),
    feeds: null,
    buyers: Object.values(require('../lib/alerts').channels(s)).some(Boolean) || null,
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
function progress() {
  const s = getSettings(), auto = status(s), man = manual(s);
  const req = GUIDE.filter(g => !g.optional);
  return { done: req.filter(g => auto[g.id] === true || (auto[g.id] === null && man[g.id])).length, total: req.length };
}
router.progress = progress;
module.exports = router;
