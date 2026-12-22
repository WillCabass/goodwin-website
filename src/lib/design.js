// Design switch. The redesigned templates in views/v2/ are the default since Dec 21 2026 (approved).
// The previous design stays available as a fallback:
//   ?design=old  → cookie, shows the old templates for this browser
//   ?design=new  → back to the new design
// DESIGN=v1 in the environment makes the old design the default again (emergency rollback).
const fs = require('fs');
const path = require('path');
const { icon } = require('./icons');

const VIEWS = path.join(__dirname, '..', '..', 'views');
const exists = new Map();
function hasV2(view) {
  if (!exists.has(view)) exists.set(view, fs.existsSync(path.join(VIEWS, 'v2', view + '.ejs')));
  return exists.get(view);
}

// Cover photo per property type for the category tiles (cached for 10 minutes).
let covers = { at: 0, map: {} };
function typeCover(type) {
  if (Date.now() - covers.at > 600000) {
    const { db } = require('../db');
    const rows = db.prepare(`SELECT l.type, (SELECT file FROM listing_photos p WHERE p.listing_id=l.id ORDER BY sort, id LIMIT 1) AS cover
      FROM listings l WHERE l.status='published' ORDER BY l.featured DESC, l.views DESC, l.id DESC`).all();
    const map = {};
    for (const r of rows) if (r.cover && !map[r.type]) map[r.type] = r.cover;
    covers = { at: Date.now(), map };
  }
  return covers.map[type] || null;
}

// Leads per day for the last n days (CMS dashboard chart).
function leadsByDay(n = 14) {
  const { db } = require('../db');
  const rows = db.prepare(`SELECT date(created_at) d, COUNT(*) n FROM leads WHERE created_at >= date('now', ?) GROUP BY d`).all(`-${n - 1} days`);
  const map = Object.fromEntries(rows.map(r => [r.d, r.n]));
  const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); out.push({ d, n: map[d] || 0 }); }
  return out;
}

const DEFAULT_V2 = process.env.DESIGN !== 'v1';
const YEAR = 365 * 24 * 3600 * 1000;

const ADMIN_HELP = require('./admin-help');
const ADMIN_NAV = require('./admin-nav');
const { fmtDate, FORMATS, TIMEZONES } = require('./datefmt');

function designSwitch(req, res, next) {
  const q = req.query.design;
  let v2 = DEFAULT_V2 ? req.cookies.design !== 'old' : req.cookies.design === 'v2';
  if (q === 'new' || q === 'v2') { res.cookie('design', 'v2', { maxAge: YEAR, sameSite: 'lax' }); v2 = true; }
  else if (q === 'old' || q === 'v1') { res.cookie('design', 'old', { maxAge: YEAR, sameSite: 'lax' }); v2 = false; }
  res.locals.design = v2 ? 'v2' : 'v1';
  res.locals.icon = icon;
  res.locals.typeCover = typeCover;
  res.locals.leadsByDay = leadsByDay;
  res.locals.adminHelp = ADMIN_HELP;
  res.locals.adminNav = ADMIN_NAV; // the CMS menu
  // dates in the CMS follow Settings → General (time zone, date and time format)
  res.locals.fmtDate = (ts, mode) => fmtDate(ts, mode, res.locals.settings || {});
  res.locals.TIMEZONES = TIMEZONES; res.locals.DATE_FORMATS = Object.keys(FORMATS);
  res.set('Vary', 'Cookie');
  res.locals.designDefault = DEFAULT_V2;
  if (v2) {
    const render = res.render.bind(res);
    res.render = (view, ...rest) => { res.locals.view = view; return render(hasV2(view) ? 'v2/' + view : view, ...rest); };
  }
  next();
}

module.exports = { designSwitch };
