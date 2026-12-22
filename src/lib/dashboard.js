// Smart dashboard (Admin → Dashboard): AI summary of the day, today's tasks, hot leads, anomalies,
// funnel, first-reply time and agent rating, ad spend / CPL / ROI, catalogue quality, system status.
//
// Every number respects the user's rights (src/lib/perms.js): an agent with leads = "own" sees only
// leads assigned to them and tasks for their own listings. Widgets a role may not see are never computed.
// Layout (order + hidden widgets) is saved per user in setting dash_layout_<userId>; defaults per role below.
const { db, getSettings, setSetting } = require('../db');
const crm = require('./crm');

db.exec(`CREATE TABLE IF NOT EXISTS dash_briefs (
  key TEXT PRIMARY KEY, data TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now'))
)`);

// ---------- scope ----------
function scope(req) {
  const p = req.perms, me = req.me;
  return {
    uid: me.id, role: me.role, name: (me.name || '').split(' ')[0],
    uiLang: req.res && req.res.locals.uiLang,        // the AI brief speaks the language of the interface
    leads: p.leads,                                   // all | own | none
    listingsAll: p.listings === 'all',
    listings: p.listings,
    can: k => !!p[k] && p[k] !== 'none',
    p,
  };
}
const leadWhere = (sc, a = 'ld') => sc.leads === 'all' ? '1' : sc.leads === 'own' ? `${a}.assigned_to=${Number(sc.uid)}` : '0';
// catalogue tasks: everything for "all", own listings for agents
const listingWhere = (sc, a = 'l') => sc.listingsAll ? '1' : (sc.listings === 'none' ? '0' : `${a}.agent_id=${Number(sc.uid)}`);

// ---------- widgets ----------
// size: full | half ; who: function(scope) → may see
const WIDGETS = [
  { key: 'brief', title: 'AI summary of the day', size: 'full', who: () => true },
  { key: 'kpis', title: 'Key numbers', size: 'full', who: () => true },
  { key: 'todo', title: 'What to do today', size: 'half', who: () => true },
  { key: 'hot', title: 'Hot leads', size: 'half', who: sc => sc.leads !== 'none' },
  { key: 'anomalies', title: 'Anomalies', size: 'half', who: sc => sc.leads === 'all' || sc.can('analytics') || sc.can('settings') },
  { key: 'funnel', title: 'Sales funnel', size: 'half', who: sc => sc.leads !== 'none' },
  { key: 'response', title: 'First reply time', size: 'half', who: sc => sc.leads !== 'none' },
  { key: 'agents', title: 'Agent rating', size: 'half', who: sc => sc.leads === 'all' },
  { key: 'spend', title: 'Ad spend, CPL and ROI', size: 'full', who: sc => sc.leads === 'all' && (sc.can('analytics') || sc.can('marketing') || sc.can('settings')) },
  { key: 'chart', title: 'Leads, last 14 days', size: 'half', who: sc => sc.leads !== 'none' },
  { key: 'catalog', title: 'Catalogue quality', size: 'half', who: sc => sc.listings !== 'none' },
  { key: 'viewed', title: 'Viewed, but nobody writes', size: 'half', who: sc => sc.listings !== 'none' },
  { key: 'latest', title: 'Latest leads', size: 'half', who: sc => sc.leads !== 'none' },
  { key: 'sources', title: 'Lead sources · 30 days', size: 'half', who: sc => sc.leads === 'all' },
  { key: 'system', title: 'System status', size: 'half', who: sc => sc.can('settings') },
];
const W = Object.fromEntries(WIDGETS.map(w => [w.key, w]));
const ROLE_DEFAULTS = {
  agent: { order: ['brief', 'todo', 'hot', 'kpis', 'response', 'funnel', 'latest', 'chart', 'catalog', 'viewed'], hidden: [] },
  marketer: { order: ['brief', 'anomalies', 'spend', 'kpis', 'funnel', 'sources', 'chart', 'catalog', 'viewed', 'todo', 'hot', 'response', 'agents', 'latest', 'system'], hidden: ['hot', 'agents', 'latest'] },
  manager: { order: ['brief', 'todo', 'hot', 'kpis', 'anomalies', 'funnel', 'response', 'agents', 'spend', 'chart', 'catalog', 'viewed', 'latest', 'sources', 'system'], hidden: [] },
};
const DEFAULT = { order: WIDGETS.map(w => w.key), hidden: [] };

function layout(sc) {
  let saved = null;
  try { saved = JSON.parse(getSettings()['dash_layout_' + sc.uid] || 'null'); } catch {}
  const base = ROLE_DEFAULTS[sc.role] || DEFAULT;
  const allowed = WIDGETS.filter(w => w.who(sc)).map(w => w.key);
  const src = saved && Array.isArray(saved.order) ? saved : base;
  const order = [...src.order.filter(k => allowed.includes(k)), ...allowed.filter(k => !src.order.includes(k))];
  const hidden = (src.hidden || []).filter(k => allowed.includes(k));
  return { order, hidden, lang: saved && saved.lang || (!sc.uiLang || sc.uiLang === 'ru' ? 'ru' : 'en'), custom: !!saved };
}
function saveLayout(sc, { order, hidden, lang, reset }) {
  const key = 'dash_layout_' + sc.uid;
  if (reset) { setSetting(key, ''); return layout(sc); }
  const cur = layout(sc);
  const ok = k => !!W[k] && W[k].who(sc);
  const next = {
    order: Array.isArray(order) ? order.filter(ok) : cur.order,
    hidden: Array.isArray(hidden) ? hidden.filter(ok) : cur.hidden,
    lang: ['ru', 'en'].includes(lang) ? lang : cur.lang,
  };
  setSetting(key, JSON.stringify(next));
  return layout(sc);
}

// ---------- helpers ----------
const one = (sql, p = {}) => db.prepare(sql).get(p);
const all = (sql, p = {}) => db.prepare(sql).all(p);
const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : null);
const OPEN = `('new','in_progress','qualified','viewing')`;
// site time zone (Settings → General) → UTC bounds of "yesterday" and "today"
function dayBounds(tz) {
  const now = new Date();
  const local = new Date(now.toLocaleString('en-US', { timeZone: tz || 'Asia/Bangkok' }));
  const offset = local - now; // ms the zone is ahead of UTC (approx., good enough for day bounds)
  const startLocal = new Date(local); startLocal.setHours(0, 0, 0, 0);
  const todayUtc = new Date(startLocal - offset);
  const f = d => d.toISOString().slice(0, 19).replace('T', ' ');
  return { today: f(todayUtc), yesterday: f(new Date(todayUtc - 864e5)), dayKey: startLocal.toISOString().slice(0, 10) };
}


// ---------- period (7 / 30 / 90 days or custom dates "from … to" in the site time zone) ----------
// → { since, until: UTC 'YYYY-MM-DD HH:MM:SS' bounds (until exclusive), fromDay, toDay: local dates, days, custom, label }
const sqlTs = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
function localMidnightUtc(day, tz) {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const at = new Date(guess), z = tz || 'Asia/Bangkok';
  let off = 0;
  try { off = new Date(at.toLocaleString('en-US', { timeZone: z })) - new Date(at.toLocaleString('en-US', { timeZone: 'UTC' })); } catch {}
  return guess - off;
}
const isDay = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v));
function localToday(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Asia/Bangkok' }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); }
}
function period(q = {}) {
  const tz = getSettings().timezone;
  let from = q.from, to = q.to;
  if (isDay(from) || isDay(to)) {
    if (!isDay(from)) from = to; if (!isDay(to)) to = localToday(tz);
    if (from > to) [from, to] = [to, from];
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    if (days <= 3660) {
      const next = new Date(Date.parse(to) + 864e5).toISOString().slice(0, 10);
      return { since: sqlTs(localMidnightUtc(from, tz)), until: sqlTs(localMidnightUtc(next, tz)), fromDay: from, toDay: to, days, custom: true };
    }
  }
  const days = [7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 30;
  const today = localToday(tz);
  return { since: sqlTs(Date.now() - days * 864e5), until: sqlTs(Date.now() + 60e3), fromDay: new Date(Date.parse(today) - (days - 1) * 864e5).toISOString().slice(0, 10), toDay: today, days, custom: false };
}
const asPeriod = p => (p && p.since ? p : period({ days: p }));
const IN = `created_at >= @since AND created_at < @until`;
const pp = P => ({ since: P.since, until: P.until });

// ---------- KPIs ----------
function kpis(sc) {
  const lw = leadWhere(sc), lsw = listingWhere(sc);
  const s = getSettings(), b = dayBounds(s.timezone);
  const r = one(`SELECT COUNT(*) n, SUM(status='new') fresh,
      SUM(created_at >= @y AND created_at < @t) yesterday, SUM(created_at >= @t) today,
      SUM(created_at >= datetime('now','-7 days')) d7,
      SUM(status='new' AND first_reply_at IS NULL AND created_at < datetime('now','-1 hour')) late
    FROM leads ld WHERE ${lw}`, { y: b.yesterday, t: b.today });
  const l = one(`SELECT SUM(status='published') published, SUM(status='draft') drafts, SUM(status IN ('sold','rented')) sold FROM listings l WHERE ${lsw}`);
  const won30 = one(`SELECT COUNT(*) n, SUM(deal_value) v FROM leads ld WHERE ${lw} AND status='won' AND COALESCE(status_at, updated_at, created_at) >= datetime('now','-30 days')`);
  return { ...r, ...l, won30: won30.n || 0, wonValue30: won30.v || 0, ownListings: !sc.listingsAll };
}

// ---------- funnel ----------
const REACHED = {
  contacted: `(ld.status NOT IN ('new','spam') OR ld.first_reply_at IS NOT NULL)`,
  qualified: `(ld.status IN ('qualified','viewing','won') OR EXISTS (SELECT 1 FROM lead_events e WHERE e.lead_id=ld.id AND e.type='status' AND (e.text LIKE '%→ Qualified%' OR e.text LIKE '%→ Viewing%' OR e.text LIKE '%→ Won%')))`,
  viewing: `(ld.status IN ('viewing','won') OR EXISTS (SELECT 1 FROM lead_events e WHERE e.lead_id=ld.id AND e.type='status' AND (e.text LIKE '%→ Viewing%' OR e.text LIKE '%→ Won%')))`,
  won: `ld.status='won'`,
};
function funnel(sc, P = 30) {
  P = asPeriod(P);
  const r = one(`SELECT COUNT(*) leads, SUM(${REACHED.contacted}) contacted, SUM(${REACHED.qualified}) qualified, SUM(${REACHED.viewing}) viewing, SUM(${REACHED.won}) won,
      SUM(CASE WHEN ld.status='won' THEN ld.deal_value END) value, SUM(ld.status='lost') lost
    FROM leads ld WHERE ${leadWhere(sc)} AND ld.status!='spam' AND COALESCE(ld.quality,'')!='spam' AND ld.${IN}`, pp(P));
  const steps = [
    ['leads', 'Leads', 'All requests except spam'], ['contacted', 'Contacted', 'Someone answered'], ['qualified', 'Qualified', 'Real buyer or tenant'],
    ['viewing', 'Viewings', 'Viewing booked or done'], ['won', 'Deals', 'Sold or rented'],
  ].map(([k, label, hint], i, a) => ({ k, label, hint, n: r[k] || 0, conv: i ? pct(r[k] || 0, r[a[i - 1][0]] || 0) : null }));
  return { steps, total: pct(r.won || 0, r.leads || 0), value: r.value || 0, lost: r.lost || 0, days: P.days, P };
}

// ---------- first reply ----------
function response(sc, P = 30) {
  P = asPeriod(P);
  const rows = all(`SELECT (julianday(first_reply_at)-julianday(created_at))*1440 m FROM leads ld
    WHERE ${leadWhere(sc)} AND first_reply_at IS NOT NULL AND status!='spam' AND ${IN}`, pp(P)).map(r => r.m).sort((a, b) => a - b);
  const med = rows.length ? rows[Math.floor(rows.length / 2)] : null;
  const avg = rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : null;
  const fast = rows.filter(m => m <= 60).length;
  const waiting = all(`SELECT ld.id, ld.name, ld.phone, ld.created_at, (julianday('now')-julianday(ld.created_at))*1440 m FROM leads ld
    WHERE ${leadWhere(sc)} AND ld.status='new' AND ld.first_reply_at IS NULL ORDER BY ld.created_at LIMIT 5`);
  const team = sc.leads === 'own' ? one(`SELECT AVG((julianday(first_reply_at)-julianday(created_at))*1440) m FROM leads WHERE first_reply_at IS NOT NULL AND status!='spam' AND ${IN}`, pp(P)).m : null;
  return { n: rows.length, median: med, avg, within1h: pct(fast, rows.length), waiting, team, days: P.days, P };
}
const human = m => m == null ? '—' : m < 1 ? '<1 min' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${(m / 60).toFixed(m < 600 ? 1 : 0)} h` : `${(m / 1440).toFixed(1)} d`;

// ---------- agents ----------
function agents(P = 30) {
  P = asPeriod(P);
  const rows = all(`SELECT u.id, u.name, COUNT(ld.id) n,
      AVG(CASE WHEN ld.first_reply_at IS NOT NULL THEN (julianday(ld.first_reply_at)-julianday(ld.created_at))*1440 END) reply,
      SUM(ld.first_reply_at IS NOT NULL AND (julianday(ld.first_reply_at)-julianday(ld.created_at))*1440 <= 60) fast,
      SUM(ld.first_reply_at IS NOT NULL) replied,
      SUM(ld.status='new') fresh, SUM(${REACHED.qualified}) qualified, SUM(ld.status='won') won, SUM(CASE WHEN ld.status='won' THEN ld.deal_value END) value
    FROM users u JOIN leads ld ON ld.assigned_to=u.id AND ld.status!='spam' AND ld.created_at >= @since AND ld.created_at < @until
    GROUP BY u.id`, pp(P));
  for (const r of rows) {
    r.conv = pct(r.won, r.n); r.qconv = pct(r.qualified, r.n); r.fastPct = pct(r.fast, r.replied);
    // rating: deals weigh most, then qualification, then speed of the first reply
    r.score = Math.round((r.won || 0) * 30 + (r.qconv || 0) * 0.5 + (r.fastPct || 0) * 0.3 - Math.min(30, (r.reply || 0) / 10) - (r.fresh || 0) * 2);
  }
  rows.sort((a, b) => b.score - a.score);
  const unassigned = one(`SELECT COUNT(*) n FROM leads WHERE assigned_to IS NULL AND status IN ${OPEN}`).n;
  return { rows, unassigned, days: P.days, P };
}

// ---------- ad spend ----------
function spend(P = 30) {
  P = asPeriod(P);
  const ad = require('./adspend');
  const s = getSettings();
  const commission = Number(s.dash_commission_pct) > 0 ? Number(s.dash_commission_pct) : 3;
  const cost = Object.fromEntries(ad.byRange(P.fromDay, P.toDay).map(r => [r.channel, r]));
  const leads = Object.fromEntries(all(`SELECT channel k, COUNT(*) n, SUM(${REACHED.qualified}) q, SUM(ld.status='won') won, SUM(CASE WHEN ld.status='won' THEN ld.deal_value END) value
    FROM leads ld WHERE ld.status!='spam' AND ld.${IN} GROUP BY channel`, pp(P)).map(r => [r.k || 'direct', r]));
  const keys = [...new Set([...Object.keys(cost), ...Object.keys(leads).filter(k => /_ads$|paid_other/.test(k))])];
  const rows = keys.map(k => {
    const c = cost[k] ? cost[k].thb : 0, l = leads[k] || { n: 0, q: 0, won: 0, value: 0 };
    const revenue = (l.value || 0) * commission / 100;
    return { k, label: crm.CHANNELS[k] || k, spend: c, clicks: cost[k] ? cost[k].clicks : null, leads: l.n, q: l.q || 0, won: l.won || 0, value: l.value || 0,
      cpl: c && l.n ? c / l.n : null, cpq: c && l.q ? c / l.q : null, revenue, roi: c ? Math.round((revenue - c) / c * 100) : null };
  }).sort((a, b) => b.spend - a.spend || b.leads - a.leads);
  const tot = rows.reduce((t, r) => ({ spend: t.spend + r.spend, leads: t.leads + r.leads, q: t.q + r.q, won: t.won + r.won, revenue: t.revenue + r.revenue }), { spend: 0, leads: 0, q: 0, won: 0, revenue: 0 });
  tot.cpl = tot.spend && tot.leads ? tot.spend / tot.leads : null;
  tot.roi = tot.spend ? Math.round((tot.revenue - tot.spend) / tot.spend * 100) : null;
  const best = rows.filter(r => r.cpl && r.leads >= 2).sort((a, b) => a.cpl - b.cpl)[0] || null;
  return { rows, tot, best, commission, days: P.days, P, status: ad.status() };
}

// ---------- catalogue quality ----------
const ISSUES = {
  photos: { label: 'No photos', sql: `NOT EXISTS (SELECT 1 FROM listing_photos p WHERE p.listing_id=l.id)`, task: 'Add photos' },
  fewphotos: { label: 'Less than 5 photos', sql: `(SELECT COUNT(*) FROM listing_photos p WHERE p.listing_id=l.id) BETWEEN 1 AND 4`, task: 'Add more photos' },
  text: { label: 'No description (EN or RU)', sql: `(COALESCE(TRIM(l.description_en),'')='' OR COALESCE(TRIM(l.description_ru),'')='')`, task: 'Write the description' },
  price: { label: 'No price', sql: `((l.deal IN ('sale','both') AND COALESCE(l.price_sale,0)=0) OR (l.deal IN ('rent','both') AND COALESCE(l.price_rent,0)=0))`, task: 'Enter the price' },
  conflict: { label: 'Text contradicts the card', sql: require('./listing-conflicts').SQL, task: 'Compare and fix' }, // another price or ownership in the description
  stale: { label: 'Not updated for 90+ days', sql: `COALESCE(l.updated_at, l.created_at) < datetime('now','-90 days')`, task: 'Check the price and status' },
  seo: { label: 'No SEO title', sql: `(COALESCE(TRIM(l.meta_title),'')='' OR COALESCE(TRIM(l.meta_title_ru),'')='')`, task: 'Fill SEO title and description' },
};
function catalog(sc) {
  const w = `l.status IN ('published','reserved') AND ${listingWhere(sc)}`;
  const total = one(`SELECT COUNT(*) n FROM listings l WHERE ${w}`).n;
  const out = {};
  for (const [k, i] of Object.entries(ISSUES)) out[k] = one(`SELECT COUNT(*) n FROM listings l WHERE ${w} AND ${i.sql}`).n;
  const clean = one(`SELECT COUNT(*) n FROM listings l WHERE ${w} AND NOT (${Object.values(ISSUES).map(i => i.sql).join(' OR ')})`).n;
  return { total, issues: out, clean, score: pct(clean, total), own: !sc.listingsAll };
}
function catalogList(sc, issue, limit = 200) {
  const i = ISSUES[issue]; if (!i) return [];
  const rows = all(`SELECT l.id, l.ref, l.title_en, l.status, l.deal, l.ownership, ${issue === 'conflict' ? 'l.description_en, l.description_ru,' : ''} l.price_sale, l.price_rent, l.views, COALESCE(l.updated_at, l.created_at) updated_at,
      (SELECT COUNT(*) FROM listing_photos p WHERE p.listing_id=l.id) photos, (SELECT name FROM users WHERE id=l.agent_id) agent
    FROM listings l WHERE l.status IN ('published','reserved') AND ${listingWhere(sc)} AND ${i.sql} ORDER BY l.views DESC LIMIT ${Number(limit)}`);
  if (issue === 'conflict') for (const r of rows) r.conflicts = require('./listing-conflicts').conflicts(r);
  return rows;
}

// ---------- viewed but nobody writes ----------
function viewed(sc, days = 14) {
  const rows = all(`SELECT e.listing_id id, COUNT(*) views, COUNT(DISTINCT e.vid) people, SUM(e.type='fav') favs, SUM(e.type='contact') contacts
    FROM visit_events e JOIN listings l ON l.id=e.listing_id
    WHERE e.created_at >= datetime('now', @d) AND e.type IN ('view','fav','contact') AND l.status='published' AND ${listingWhere(sc)}
    GROUP BY e.listing_id HAVING people >= 8 ORDER BY people DESC LIMIT 60`, { d: `-${days} days` });
  const out = [];
  for (const r of rows) {
    const leads = one(`SELECT COUNT(*) n FROM leads WHERE listing_id=? AND created_at >= datetime('now','-30 days')`, r.id).n;
    if (leads) continue;
    const l = one(`SELECT l.id, l.ref, l.title_en, l.price_sale, l.price_rent, l.deal, (SELECT COUNT(*) FROM listing_photos p WHERE p.listing_id=l.id) photos,
      COALESCE(TRIM(l.description_en),'')='' notext FROM listings l WHERE id=?`, r.id);
    const tip = l.photos < 8 ? `Only ${l.photos} photos: add more and put the best one first` : l.notext ? 'No description: write one (AI button in the listing)' : r.favs ? 'People save it but don’t write: check the price, add a video or a price note' : 'Check the price against similar listings and refresh the main photo';
    out.push({ ...r, ...l, tip });
    if (out.length >= 6) break;
  }
  return { rows: out, days, tracking: !!one(`SELECT 1 x FROM visit_events LIMIT 1`) };
}

// ---------- hot leads ----------
function hot(sc, limit = 8) {
  const rows = all(`SELECT ld.id, ld.name, ld.phone, ld.email, ld.status, ld.kind, ld.message, ld.created_at, ld.listing_id, ld.assigned_to, ld.visitor_id,
      (SELECT ref FROM listings WHERE id=ld.listing_id) ref, (SELECT name FROM users WHERE id=ld.assigned_to) agent,
      v.visits, v.last_at,
      (SELECT COUNT(*) FROM visit_events e WHERE e.vid=ld.visitor_id AND e.type='view') views,
      (SELECT COUNT(DISTINCT e.listing_id) FROM visit_events e WHERE e.vid=ld.visitor_id AND e.type='view') listings,
      (SELECT COUNT(*) FROM visit_events e WHERE e.vid=ld.visitor_id AND e.type='fav') favs,
      (SELECT COUNT(*) FROM visit_events e WHERE e.vid=ld.visitor_id AND e.type='contact') contacts,
      (SELECT COUNT(*) FROM visit_events e WHERE e.vid=ld.visitor_id AND e.created_at > ld.created_at AND e.type IN ('view','fav','contact')) after,
      (SELECT COUNT(*) FROM leads x WHERE x.id!=ld.id AND ((x.phone!='' AND x.phone=ld.phone) OR (x.email!='' AND x.email=ld.email))) repeats
    FROM leads ld LEFT JOIN visitors v ON v.vid=ld.visitor_id
    WHERE ${leadWhere(sc)} AND ld.status IN ${OPEN} AND ld.created_at >= datetime('now','-60 days')
    ORDER BY ld.id DESC LIMIT 400`);
  const now = Date.now();
  for (const r of rows) {
    const why = [];
    let s = 8;
    const add = (pts, text) => { if (pts > 0) { s += pts; if (text) why.push(text); } };
    add(Math.min(18, (r.views || 0) * 1.5), r.views ? `${r.views} listing views` : '');
    add(Math.min(12, Math.max(0, (r.listings || 0) - 1) * 3), r.listings > 1 ? `${r.listings} different objects` : '');
    add(Math.min(18, (r.favs || 0) * 6), r.favs ? `${r.favs} in favourites` : '');
    add(Math.min(12, (r.contacts || 0) * 6), r.contacts ? 'clicked WhatsApp / phone' : '');
    add(Math.min(15, Math.max(0, (r.visits || 1) - 1) * 5), r.visits > 1 ? `${r.visits} visits` : '');
    add(Math.min(14, (r.after || 0) * 2), r.after ? 'came back after the request' : '');
    const last = r.last_at ? now - Date.parse(r.last_at.replace(' ', 'T') + 'Z') : Infinity;
    add(last < 48 * 3600e3 ? 8 : 0, last < 48 * 3600e3 ? 'active in the last 2 days' : '');
    add(r.repeats ? 10 : 0, r.repeats ? 'wrote more than once' : '');
    add({ qualified: 12, viewing: 22 }[r.status] || 0, r.status === 'viewing' ? 'viewing booked' : r.status === 'qualified' ? 'qualified' : '');
    add(r.kind === 'viewing' ? 8 : 0, r.kind === 'viewing' ? 'asked for a viewing' : '');
    add(r.phone ? 3 : 0); add(String(r.message || '').length > 60 ? 4 : 0, String(r.message || '').length > 60 ? 'detailed message' : '');
    const age = (now - Date.parse(r.created_at.replace(' ', 'T') + 'Z')) / 864e5;
    if (age > 21 && last > 7 * 864e5) s -= 10;
    r.score = Math.max(1, Math.min(97, Math.round(s)));
    r.why = why.slice(0, 4);
    r.tracked = !!r.visitor_id;
  }
  return rows.filter(r => r.score >= 25).sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---------- leads chart / latest / sources ----------
function chart(sc, days = 14) {
  const map = Object.fromEntries(all(`SELECT date(created_at) d, COUNT(*) n FROM leads ld WHERE ${leadWhere(sc)} AND created_at >= date('now', @s) GROUP BY d`, { s: `-${days - 1} days` }).map(r => [r.d, r.n]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); out.push({ d, n: map[d] || 0 }); }
  return out;
}
const latest = sc => all(`SELECT ld.*, l.ref FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id WHERE ${leadWhere(sc)} ORDER BY ld.id DESC LIMIT 6`);
const sources = () => all(`SELECT COALESCE(channel,'direct') ch, COUNT(*) n FROM leads WHERE created_at >= datetime('now','-30 days') GROUP BY ch ORDER BY n DESC`).map(r => ({ src: crm.CHANNELS[r.ch] || r.ch, n: r.n }));

// ---------- anomalies ----------
function anomalies(sc) {
  const out = [];
  const lw = leadWhere(sc);
  if (sc.leads !== 'none') {
    // per channel, this week vs last week
    const ch = all(`SELECT COALESCE(channel,'direct') k, SUM(created_at >= datetime('now','-7 days')) cur, SUM(created_at < datetime('now','-7 days')) prev
      FROM leads ld WHERE ${lw} AND status!='spam' AND created_at >= datetime('now','-14 days') GROUP BY k`);
    for (const r of ch) {
      const name = crm.CHANNELS[r.k] || r.k;
      if (r.prev >= 4 && r.cur <= r.prev * 0.5) out.push({ level: 'bad', key: 'drop_' + r.k, text: `Leads from ${name} fell ${Math.round((1 - r.cur / r.prev) * 100)}% vs last week (${r.cur} vs ${r.prev})`, link: `/admin/crm/report?days=14&channel=${r.k}` });
      else if (r.cur >= 6 && r.cur >= r.prev * 2) out.push({ level: 'good', key: 'rise_' + r.k, text: `Leads from ${name} grew ${r.prev ? Math.round((r.cur / r.prev - 1) * 100) + '%' : 'from zero'} vs last week (${r.cur} vs ${r.prev})`, link: `/admin/crm/report?days=14&channel=${r.k}` });
    }
    const quiet = one(`SELECT SUM(created_at >= datetime('now','-3 days')) cur, SUM(created_at < datetime('now','-3 days')) prev FROM leads ld WHERE ${lw} AND created_at >= datetime('now','-10 days')`);
    if (sc.leads === 'all' && !quiet.cur && quiet.prev >= 3) out.push({ level: 'bad', key: 'quiet', text: 'No leads for 3 days, though there were some before. Send a test request from the site to check the forms.', link: '/' });
    const late = one(`SELECT COUNT(*) n FROM leads ld WHERE ${lw} AND status='new' AND first_reply_at IS NULL AND created_at < datetime('now','-1 hour')`).n;
    if (late) out.push({ level: 'bad', key: 'late', text: `${late} ${late === 1 ? 'lead waits' : 'leads wait'} for an answer more than an hour`, link: '/admin/leads?status=new' });
    const spam = one(`SELECT SUM(status='spam' OR quality='spam') s, COUNT(*) n FROM leads ld WHERE ${lw} AND created_at >= datetime('now','-7 days')`);
    if (sc.leads === 'all' && spam.n >= 6 && spam.s / spam.n > 0.3) out.push({ level: 'warn', key: 'spam', text: `${Math.round(spam.s / spam.n * 100)}% of this week's leads are spam. Check which form or campaign sends them.`, link: '/admin/crm/report?days=7&group=form' });
  }
  if (sc.leads === 'all' || sc.can('analytics')) {
    const v = one(`SELECT SUM(created_at >= datetime('now','-7 days')) cur, SUM(created_at < datetime('now','-7 days')) prev FROM visit_events WHERE type='visit' AND created_at >= datetime('now','-14 days')`);
    if (v.prev >= 50 && v.cur <= v.prev * 0.6) out.push({ level: 'bad', key: 'traffic', text: `Site visits fell ${Math.round((1 - v.cur / v.prev) * 100)}% vs last week (${v.cur} vs ${v.prev})`, link: '/admin/analytics' });
    // ad spend without leads, CPL jump
    try {
      const ad = require('./adspend');
      const cur = Object.fromEntries(ad.byChannel(7).map(r => [r.channel, r.thb])), prev = Object.fromEntries(ad.byChannel(7, 7).map(r => [r.channel, r.thb]));
      const lc = Object.fromEntries(all(`SELECT channel k, SUM(created_at >= datetime('now','-7 days')) cur, SUM(created_at < datetime('now','-7 days')) prev FROM leads WHERE status!='spam' AND created_at >= datetime('now','-14 days') GROUP BY channel`).map(r => [r.k, r]));
      for (const [k, thb] of Object.entries(cur)) {
        const name = crm.CHANNELS[k] || k, l = lc[k] || { cur: 0, prev: 0 };
        if (thb > 500 && !l.cur) out.push({ level: 'bad', key: 'nolead_' + k, text: `${name}: ${Math.round(thb).toLocaleString('en')} ฿ spent in 7 days and not a single lead`, link: '/admin/dashboard/spend' });
        else if (l.cur && l.prev && prev[k]) {
          const c1 = thb / l.cur, c0 = prev[k] / l.prev;
          if (c1 > c0 * 1.5 && l.cur >= 2) out.push({ level: 'warn', key: 'cpl_' + k, text: `${name}: cost per lead grew ${Math.round((c1 / c0 - 1) * 100)}% (${Math.round(c1).toLocaleString('en')} ฿ vs ${Math.round(c0).toLocaleString('en')} ฿)`, link: '/admin/dashboard/spend' });
        }
      }
    } catch (e) { console.error('dashboard anomalies:', e.message); }
  }
  if (sc.can('settings') || sc.leads === 'all') {
    const p = one(`SELECT SUM(n) n, SUM(ms) ms, SUM(slow) slow, SUM(err) err FROM perf_hourly WHERE hour >= datetime('now','-24 hours')`);
    const p0 = one(`SELECT SUM(n) n, SUM(ms) ms FROM perf_hourly WHERE hour < datetime('now','-24 hours') AND hour >= datetime('now','-8 days')`);
    if (p.n >= 30) {
      const avg = p.ms / p.n, base = p0.n ? p0.ms / p0.n : null;
      if (avg > 1500 || (base && avg > base * 2 && avg > 600)) out.push({ level: 'bad', key: 'slow', text: `The site answered slowly in the last 24 hours: ${Math.round(avg)} ms on average${base ? ` (usually ${Math.round(base)} ms)` : ''}`, link: '/admin/dashboard#system' });
      else if (p.slow / p.n > 0.1) out.push({ level: 'warn', key: 'slow2', text: `${Math.round(p.slow / p.n * 100)}% of pages took longer than 2 seconds in the last 24 hours`, link: '/admin/dashboard#system' });
      if (p.err >= 5) out.push({ level: 'bad', key: 'err', text: `${p.err} server errors (500) in the last 24 hours`, link: '/admin/dashboard#system' });
    }
    const fails = one(`SELECT COUNT(*) n FROM crm_deliveries WHERE ok=0 AND created_at >= datetime('now','-24 hours')`).n;
    if (fails) out.push({ level: 'warn', key: 'deliv', text: `${fails} failed lead deliveries to Kommo / webhooks in 24 hours`, link: '/admin/crm/integrations' });
  }
  const order = { bad: 0, warn: 1, good: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// ---------- tasks for today ----------
function tasks(sc) {
  const out = [], lw = leadWhere(sc), lsw = listingWhere(sc);
  const t = (o) => { if (o.n) out.push(o); };
  if (sc.leads !== 'none') {
    const late = all(`SELECT ld.id, ld.name, ld.phone, (julianday('now')-julianday(ld.created_at))*1440 m FROM leads ld WHERE ${lw} AND ld.status='new' AND ld.first_reply_at IS NULL ORDER BY ld.created_at LIMIT 50`);
    t({ id: 'reply', prio: 1, icon: 'inbox', n: late.length, title: `Answer ${late.length} new ${late.length === 1 ? 'lead' : 'leads'}`,
      why: late[0] ? `The oldest one waits ${human(late[0].m)}. After an hour the chance of a deal drops several times.` : '', link: '/admin/leads?status=new',
      items: late.slice(0, 3).map(l => ({ text: `${l.name || l.phone || 'Lead #' + l.id} · ${human(l.m)}`, link: `/admin/leads/${l.id}` })) });
    const due = all(`SELECT t.id, t.title, t.lead_id, ld.name FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id WHERE ${lw} AND t.kind='task' AND t.done_at IS NULL AND t.due_at <= datetime('now','+12 hours') ORDER BY t.due_at LIMIT 50`);
    t({ id: 'crmtasks', prio: 1.5, icon: 'check', n: due.length, title: `Do ${due.length} CRM ${due.length === 1 ? 'task' : 'tasks'} due now`,
      why: 'Next steps you or the follow-up plans set for clients.', link: '/admin/crm/tasks',
      items: due.slice(0, 3).map(x => ({ text: `${x.title} · ${x.name || 'Lead #' + x.lead_id}`, link: `/admin/leads/${x.lead_id}#tasks` })) });
    const stuck = all(`SELECT ld.id, ld.name, ld.status FROM leads ld WHERE ${lw} AND ld.status IN ('in_progress','qualified') AND COALESCE(ld.status_at, ld.created_at) < datetime('now','-3 days') ORDER BY ld.status_at LIMIT 50`);
    t({ id: 'follow', prio: 2, icon: 'chat', n: stuck.length, title: `Follow up ${stuck.length} ${stuck.length === 1 ? 'client' : 'clients'} with no progress for 3+ days`,
      why: 'Send new options or ask about a viewing date.', link: '/admin/leads', items: stuck.slice(0, 3).map(l => ({ text: `${l.name || 'Lead #' + l.id} · ${crm.statusLabel(l.status)}`, link: `/admin/leads/${l.id}` })) });
    const views = one(`SELECT COUNT(*) n FROM leads ld WHERE ${lw} AND ld.status='viewing' AND COALESCE(ld.status_at, ld.created_at) < datetime('now','-5 days')`).n;
    t({ id: 'viewing', prio: 3, icon: 'eye', n: views, title: `Mark the result of ${views} ${views === 1 ? 'viewing' : 'viewings'}`, why: 'Won, lost or one more viewing: the funnel and ad reports depend on it.', link: '/admin/leads?status=viewing' });
  }
  if (sc.listings !== 'none') {
    const w = `l.status IN ('published','reserved') AND ${lsw}`;
    const c = k => one(`SELECT COUNT(*) n FROM listings l WHERE ${w} AND ${ISSUES[k].sql}`).n;
    const stale = c('stale');
    t({ id: 'stale', prio: 4, icon: 'calendar', n: stale, title: `Update prices of ${stale} ${stale === 1 ? 'listing' : 'listings'} older than 90 days`, why: 'Old prices and sold objects on the site cost trust and leads.', link: '/admin/dashboard/catalog?issue=stale' });
    const ph = c('photos') + c('fewphotos');
    t({ id: 'photos', prio: 5, icon: 'image', n: ph, title: `Add photos to ${ph} ${ph === 1 ? 'listing' : 'listings'}`, why: 'Listings with fewer than 5 photos get far fewer requests.', link: '/admin/dashboard/catalog?issue=fewphotos' });
    const tx = c('text');
    t({ id: 'text', prio: 6, icon: 'edit', n: tx, title: `Fill empty descriptions of ${tx} ${tx === 1 ? 'listing' : 'listings'}`, why: sc.can('ai') ? 'AI can write the missing EN/RU texts in one go: AI → Bulk texts.' : 'Use the ✨ AI button in the listing form.', link: sc.can('ai') ? '/admin/ai/bulk' : '/admin/dashboard/catalog?issue=text' });
    if (sc.can('seo') || sc.listingsAll) {
      const seo = c('seo');
      t({ id: 'seo', prio: 7, icon: 'search', n: seo, title: `Fill SEO titles of ${seo} ${seo === 1 ? 'listing' : 'listings'}`, why: 'Without them Google shows an automatic title. AI → Bulk texts fills them too.', link: '/admin/dashboard/catalog?issue=seo' });
    }
    const cf = c('conflict');
    if (cf) t({ id: 'conflict', prio: 3, icon: 'shield', n: cf, title: `Fix ${cf} ${cf === 1 ? 'listing' : 'listings'} where the text contradicts the card`, why: 'The description names another price or ownership type. Buyers notice it first.', link: '/admin/dashboard/catalog?issue=conflict' });
    const pr = c('price');
    t({ id: 'price', prio: 4, icon: 'trend', n: pr, title: `Enter the price of ${pr} ${pr === 1 ? 'listing' : 'listings'}`, why: 'Listings without a price drop out of price filters.', link: '/admin/dashboard/catalog?issue=price' });
    for (const v of viewed(sc).rows.slice(0, 2)) out.push({ id: 'viewed_' + v.id, prio: 5, icon: 'eye', n: 1, title: `${v.ref}: ${v.people} people looked, nobody wrote`, why: v.tip, link: `/admin/listings/${v.id}` });
    if (sc.p.publish) {
      const dr = one(`SELECT COUNT(*) n FROM listings l WHERE status='draft' AND ${lsw}`).n;
      t({ id: 'drafts', prio: 8, icon: 'board', n: dr, title: `Check and publish ${dr} ${dr === 1 ? 'draft' : 'drafts'}`, why: 'Drafts are not visible on the site.', link: '/admin/listings?status=draft' });
    }
  }
  return out.sort((a, b) => a.prio - b.prio);
}

// ---------- system status ----------
let sslCache = { at: 0, host: '', data: null, busy: false };
function sslStatus() {
  const s = getSettings();
  const domain = require('./domain');
  let host = '';
  try { host = domain.mainHost() || ''; } catch {}
  if (!host) { try { host = new URL(process.env.BASE_URL || s.site_url || s.public_base_url || '').hostname; } catch {} }
  if (!host || /^(localhost|127\.|0\.0\.0\.0)/.test(host)) return { host: '', data: null };
  if (!sslCache.busy && (sslCache.host !== host || Date.now() - sslCache.at > 6 * 3600e3)) {
    sslCache.busy = true;
    domain.cert(host).then(d => { sslCache = { at: Date.now(), host, data: d, busy: false }; }).catch(() => { sslCache.busy = false; });
  }
  return { host, data: sslCache.host === host ? sslCache.data : null };
}
function system() {
  const items = [];
  const s = getSettings();
  const add = (key, label, state, text, link) => items.push({ key, label, state, text, link });
  // realgoodwin sync (src/lib/rg-sync.js, when installed)
  let rg = null; try { rg = require('./rg-sync').status(); } catch {}
  if (rg) {
    const last = rg.runs && rg.runs[0];
    if (rg.running) add('sync', 'Sync with realgoodwin', 'ok', `Running now (${rg.running.seconds}s)`, '/admin/sync');
    else if (last && last.status === 'error') add('sync', 'Sync with realgoodwin', 'err', `Last run failed: ${String(last.error || '').slice(0, 120)}`, '/admin/sync');
    else if (rg.lastOk) add('sync', 'Sync with realgoodwin', (Date.now() - Date.parse(String(rg.lastOk).replace(' ', 'T') + 'Z')) > 2 * 864e5 ? 'warn' : 'ok', `Last successful: {{${rg.lastOk}}}`, '/admin/sync');
    else add('sync', 'Sync with realgoodwin', 'off', 'Not run yet', '/admin/sync');
  } else add('sync', 'Sync with realgoodwin', 'off', 'Daily sync is not installed on this site yet', '');
  const remote = one(`SELECT COUNT(*) n FROM listing_photos WHERE file LIKE 'http%'`).n;
  if (remote) add('photos', 'Photos on own disk', 'warn', `${remote.toLocaleString('en')} photos still load from the old CDN (copying in background)`, '');
  // autoposting
  try {
    const mk = require('./marketing').config();
    const on = Object.values(mk.channels).filter(c => c.on).length;
    const p = one(`SELECT SUM(status='sent' AND sent_at >= datetime('now','-7 days')) sent, SUM(status='error' AND created_at >= datetime('now','-3 days')) err, SUM(status='draft') drafts FROM social_posts`);
    if (!mk.autopost_on || !on) add('autopost', 'Autoposting', 'off', 'Switched off', '/admin/marketing');
    else if (p.err) add('autopost', 'Autoposting', 'err', `${p.err} posts failed in 3 days`, '/admin/marketing');
    else add('autopost', 'Autoposting', 'ok', `${on} ${on === 1 ? 'channel' : 'channels'}, ${p.sent || 0} posts in 7 days${p.drafts ? `, ${p.drafts} waiting for approval` : ''}`, '/admin/marketing');
  } catch {}
  // Telegram notifications
  try {
    const tg = require('./tg-notify').conf();
    const chats = tg.chats.filter(c => c.on);
    const bad = chats.filter(c => c.last_error && (!c.last_ok || c.error_at > c.last_ok));
    if (!s.telegram_bot_token) add('telegram', 'Telegram notifications', 'off', 'No bot connected', '/admin/crm/notifications');
    else if (!chats.length) add('telegram', 'Telegram notifications', 'warn', 'Bot connected, but no chats receive leads', '/admin/crm/notifications');
    else if (bad.length) add('telegram', 'Telegram notifications', 'err', `${bad.length} of ${chats.length} chats fail: ${String(bad[0].last_error).slice(0, 80)}`, '/admin/crm/notifications');
    else add('telegram', 'Telegram notifications', 'ok', `${chats.length} ${chats.length === 1 ? 'chat' : 'chats'} receive leads`, '/admin/crm/notifications');
  } catch {}
  // Kommo / webhooks
  const d = one(`SELECT SUM(ok=1) ok, SUM(ok=0) bad FROM crm_deliveries WHERE created_at >= datetime('now','-24 hours')`);
  const hooks = one(`SELECT COUNT(*) n FROM crm_hooks WHERE active=1`).n + (s.crm_kommo_token ? 1 : 0);
  if (!hooks) add('crm', 'Kommo / webhooks', 'off', 'Leads stay only in this CMS', '/admin/crm/integrations');
  else add('crm', 'Kommo / webhooks', d.bad ? 'err' : 'ok', d.bad ? `${d.bad} failed deliveries in 24 h` : `${d.ok || 0} deliveries in 24 h, no errors`, '/admin/crm/integrations');
  // SSL
  const ssl = sslStatus();
  if (!ssl.host) add('ssl', 'SSL certificate', 'off', 'Set the main domain in SEO → Domain & SSL', '/admin/seo/domain');
  else if (!ssl.data) add('ssl', 'SSL certificate', 'off', `Checking ${ssl.host}…`, '/admin/seo/domain');
  else if (!ssl.data.ok) add('ssl', 'SSL certificate', 'err', `${ssl.host}: ${ssl.data.error || 'not valid'}`, '/admin/seo/domain');
  else add('ssl', 'SSL certificate', ssl.data.daysLeft < 14 ? 'warn' : 'ok', `${ssl.host}: valid, ${ssl.data.daysLeft} days left (${ssl.data.issuer})`, '/admin/seo/domain');
  // speed
  const p = one(`SELECT SUM(n) n, SUM(ms) ms, SUM(slow) slow, SUM(err) err FROM perf_hourly WHERE hour >= datetime('now','-24 hours')`);
  if (p.n) { const avg = Math.round(p.ms / p.n); add('speed', 'Site speed (server)', avg > 1500 || p.err >= 5 ? 'err' : avg > 700 ? 'warn' : 'ok', `${avg} ms on average, ${p.n.toLocaleString('en')} pages in 24 h${p.err ? `, ${p.err} errors` : ''}`, ''); }
  else add('speed', 'Site speed (server)', 'off', 'Collecting… numbers appear after the first visits', '');
  // AI + ad spend
  add('ai', 'Claude AI', require('./ai').enabled ? (require('./ai').enabled() ? 'ok' : 'off') : 'off', require('./ai').enabled && require('./ai').enabled() ? 'Key added: AI summary and buttons work' : 'No key: summary is built without AI', '/admin/ai');
  try {
    const st = require('./adspend').status();
    const errs = st.last && st.last.result ? Object.values(st.last.result).filter(r => r && r.error) : [];
    if (!st.meta.ready && !st.google.ready) add('spend', 'Ad spend import', 'off', 'Not connected: enter spend by hand or connect Meta / Google Ads', '/admin/dashboard/spend');
    else add('spend', 'Ad spend import', errs.length ? 'err' : 'ok', errs.length ? errs[0].error.slice(0, 120) : `Updated {{${st.last.at || ''}}}`, '/admin/dashboard/spend');
  } catch {}
  return items;
}

// ---------- the brief ----------
function facts(sc) {
  const s = getSettings(), b = dayBounds(s.timezone), k = kpis(sc);
  const f = { role: sc.role, user: sc.name, scope: sc.leads === 'own' ? 'only this agent’s leads and listings' : 'whole agency',
    leads_yesterday: k.yesterday || 0, leads_today: k.today || 0, leads_7d: k.d7 || 0, new_unanswered: k.fresh || 0, waiting_over_1h: k.late || 0,
    deals_30d: k.won30, deal_value_30d_thb: k.wonValue30 };
  if (sc.leads !== 'none') {
    const fn = funnel(sc, 30); f.funnel_30d = Object.fromEntries(fn.steps.map(x => [x.k, x.n]));
    const r = response(sc, 30); f.first_reply_median_min = r.median == null ? null : Math.round(r.median); f.replied_within_1h_pct = r.within1h;
    f.hot_leads = hot(sc, 3).map(h => ({ name: h.name || h.phone, score: h.score, why: h.why }));
    const y = all(`SELECT COALESCE(channel,'direct') ch, COUNT(*) n FROM leads ld WHERE ${leadWhere(sc)} AND created_at >= @y AND created_at < @t GROUP BY ch`, { y: b.yesterday, t: b.today });
    f.yesterday_by_channel = Object.fromEntries(y.map(r => [crm.CHANNELS[r.ch] || r.ch, r.n]));
  }
  if (WIDGETS.find(w => w.key === 'spend').who(sc)) {
    const sp = spend(7);
    f.ads_7d = sp.rows.filter(r => r.spend || r.leads).map(r => ({ channel: r.label, spend_thb: Math.round(r.spend), leads: r.leads, cpl_thb: r.cpl ? Math.round(r.cpl) : null }));
    f.best_cpl_channel_7d = sp.best ? sp.best.label : null;
  }
  if (sc.listings !== 'none') f.viewed_no_leads = viewed(sc).rows.slice(0, 3).map(v => ({ ref: v.ref, title: v.title_en, people: v.people, favs: v.favs, photos: v.photos, tip: v.tip }));
  f.anomalies = (WIDGETS.find(w => w.key === 'anomalies').who(sc) ? anomalies(sc) : []).map(a => a.text);
  f.tasks = tasks(sc).map(t => ({ id: t.id, task: t.title, why: t.why }));
  return f;
}
function ruleBrief(f, lang) {
  const ru = lang === 'ru';
  const parts = [];
  parts.push(ru ? `Вчера ${f.leads_yesterday} ${plural(f.leads_yesterday, 'заявка', 'заявки', 'заявок')}, за 7 дней ${f.leads_7d}.` : `Yesterday: ${f.leads_yesterday} ${f.leads_yesterday === 1 ? 'lead' : 'leads'}, ${f.leads_7d} in 7 days.`);
  if (f.waiting_over_1h) parts.push(ru ? `${f.waiting_over_1h} без ответа больше часа: начните с них.` : `${f.waiting_over_1h} waiting over an hour: start with them.`);
  if (f.best_cpl_channel_7d) parts.push(ru ? `Лучший CPL за неделю: ${f.best_cpl_channel_7d}.` : `Best CPL this week: ${f.best_cpl_channel_7d}.`);
  if (f.viewed_no_leads && f.viewed_no_leads[0]) { const v = f.viewed_no_leads[0]; parts.push(ru ? `${v.ref} смотрят (${v.people} чел.), но не пишут: ${v.photos < 8 ? 'добавьте фото' : 'проверьте цену'}.` : `${v.ref} gets views (${v.people} people) but no requests: ${v.photos < 8 ? 'add photos' : 'check the price'}.`); }
  const say = x => require('./ui-i18n').text(x, lang); // task and anomaly texts are written in English
  if (f.anomalies && f.anomalies[0]) parts.push((ru ? 'Обратите внимание: ' : 'Watch: ') + say(f.anomalies[0]));
  return { summary: parts.join(' '), focus: (f.tasks || []).slice(0, 3).map(t => ({ id: t.id, text: say(t.task) })), ai: false };
}
function plural(n, a, b, c) { n = Math.abs(n) % 100; const n1 = n % 10; return n > 10 && n < 20 ? c : n1 > 1 && n1 < 5 ? b : n1 === 1 ? a : c; }

const BRIEF_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'focus'],
  properties: {
    summary: { type: 'string' },
    focus: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'text'], properties: { id: { type: 'string' }, text: { type: 'string' } } } },
  },
};
const briefKey = (sc, lang) => `${sc.uid}|${lang}|${dayBounds(getSettings().timezone).dayKey}`;
function cachedBrief(sc, lang) {
  const r = one(`SELECT data, created_at FROM dash_briefs WHERE key=?`, briefKey(sc, lang));
  if (!r) return null;
  try { return { ...JSON.parse(r.data), at: r.created_at }; } catch { return null; }
}
async function makeBrief(sc, lang = 'ru') {
  const f = facts(sc);
  const ai = require('./ai');
  let out;
  if (ai.enabled()) {
    const prompt = `You write the morning brief on the CMS dashboard of a real estate agency in Pattaya (Goodwin Properties) for ${f.user || 'the user'} (role: ${f.role}; data: ${f.scope}).
Language: ${lang === 'ru' ? 'Russian (natural, business-like, "вы")' : 'English'}.
1) summary: 2–4 short sentences, the most useful first. Mention concrete numbers and names/refs from the data: yesterday's leads, how many wait for a reply over an hour, which ad channel gave the best CPL, which listing gets views but no requests and what to do with it, any anomaly. Skip what is zero or unknown. No greetings, no generic advice, no markdown.
2) focus: pick the 3 most important tasks for today from "tasks" (use their exact id), in order of importance, each rephrased as one short imperative line (max 90 chars) with the number.
Use ONLY the data below, never invent numbers.

DATA (JSON):
${JSON.stringify(f, null, 1)}`;
    try {
      const r = await ai.ask(prompt, BRIEF_SCHEMA, { maxTokens: 1500 });
      const ids = new Set(f.tasks.map(t => t.id));
      out = { summary: String(r.summary || '').slice(0, 1200), focus: (r.focus || []).filter(x => ids.has(x.id)).slice(0, 3), ai: true };
    } catch (e) {
      out = { ...ruleBrief(f, lang), error: e.message };
    }
  } else out = ruleBrief(f, lang);
  db.prepare(`INSERT INTO dash_briefs (key, data, created_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET data=excluded.data, created_at=excluded.created_at`).run(briefKey(sc, lang), JSON.stringify(out));
  db.prepare(`DELETE FROM dash_briefs WHERE created_at < datetime('now','-14 days')`).run();
  return { ...out, at: new Date().toISOString().slice(0, 19).replace('T', ' ') };
}

// everything the dashboard view needs, only for visible widgets
function build(req, P = 30) {
  P = asPeriod(P);
  const sc = scope(req);
  const lay = layout(sc);
  const show = new Set(lay.order.filter(k => !lay.hidden.includes(k)));
  const d = { ISSUES, sc, layout: lay, widgets: WIDGETS.filter(w => w.who(sc)), days: P.days, P, human, fmtMoney: v => v == null ? '—' : Math.round(v).toLocaleString('en') + ' ฿' };
  const want = k => show.has(k);
  if (want('kpis') || want('brief')) d.kpis = kpis(sc);
  if (want('brief')) d.brief = cachedBrief(sc, lay.lang);
  if (want('todo') || want('brief')) d.tasks = tasks(sc);
  if (want('hot')) d.hot = hot(sc);
  if (want('anomalies')) d.anomalies = anomalies(sc);
  if (want('funnel')) d.funnel = funnel(sc, P);
  if (want('response')) d.response = response(sc, P);
  if (want('agents')) d.agents = agents(P);
  if (want('spend')) d.spend = spend(P);
  if (want('chart')) d.chart = chart(sc);
  if (want('catalog')) d.catalog = catalog(sc);
  if (want('viewed')) d.viewed = viewed(sc);
  if (want('latest')) d.latest = latest(sc);
  if (want('sources')) d.sources = sources();
  if (want('system')) d.system = system();
  return d;
}

module.exports = { WIDGETS, ISSUES, catalog, period, scope, layout, saveLayout, build, makeBrief, cachedBrief, facts, catalogList, human, tasks, hot, anomalies, funnel, spend, system };
