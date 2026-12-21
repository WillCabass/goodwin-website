// CMS → Listings → Sync with realgoodwin.com: status, last runs, schedule, "Sync now".
const express = require('express');
const sync = require('../lib/rg-sync');

const router = express.Router();

// "How this page works" card (views/v2/admin/_help.ejs), registered here to keep the feature in one place
Object.assign(require('../lib/admin-help'), {
  'admin/sync': {
    title: 'How the sync with realgoodwin.com works',
    steps: [
      'Nothing to set up: once a day, at the hour you pick under Schedule, the CMS reads realgoodwin.com and updates the listings here.',
      'New listings there appear here as Published with all photos. Sold or rented there → Sold / Rented here. Removed there → hidden here (Draft).',
      'Want it right now? Press “Sync now”. It takes 3–5 minutes; you can leave the page, it keeps running.',
      'Your edits win: if you change a price, text or photos of a listing in the CMS, the sync never overwrites that field again.',
      'Open “Details” in History to see exactly which listings and fields were changed.',
    ],
    tips: [
      'Photos first load from the old website and are copied to our server in the background, so the counter “Photos still on the old site’s server” goes down by itself.',
      'If a run shows Error, nothing was changed. The next daily run tries again; press “Sync now” to retry at once.',
      'To stop syncing (for example after realgoodwin.com is switched off) choose Daily sync → Off.',
    ],
  },
});

router.get('/', (req, res) => {
  const st = sync.status();
  const run = req.query.run ? st.runs.find(r => String(r.id) === String(req.query.run)) : null;
  res.render('admin/sync', { title: 'Sync with realgoodwin.com', st, run });
});
router.get('/status.json', (req, res) => {
  const st = sync.status();
  res.json({ running: st.running, last: st.runs[0] ? { id: st.runs[0].id, status: st.runs[0].status } : null });
});
router.post('/run', (req, res) => {
  if (sync.status().running) req.session.flash = 'A sync is already running';
  else { sync.run({ trigger: 'manual' }); req.session.flash = 'Sync started. It takes about 3–5 minutes; this page updates by itself.'; }
  res.redirect('/admin/sync');
});
router.post('/settings', (req, res) => {
  sync.saveConfig({ mode: req.body.mode, hour: req.body.hour });
  req.session.flash = 'Saved';
  res.redirect('/admin/sync');
});

module.exports = router;
