// Standalone CRM (/crm): a Kommo-style workspace for real-estate agents on top of the same data as
// Admin → CRM (leads, lead_events, lead_tasks, inbox_messages). Nothing here duplicates leads: the CRM app
// is a different face of the same tables, so the site admin, Telegram, Kommo sync and reports keep working.
//
// Added for the CRM app:
//   leads.want / prop_type / beds / area_pref / timeframe — what the client is looking for (real-estate profile)
//   lead_listings — several listings linked to one lead ("objects": shortlisted, sent, viewed, offered)
// Kept out on purpose (Kommo features for other businesses): companies, products & invoices, salesbot builder,
// custom pipelines per product, e-mail campaigns. Real estate needs one pipeline, people, objects, tasks, chats.
const { db, getSettings } = require('../db');
const Tags = require('./crm-tags');
const crm = require('./crm');

// ---------- schema ----------
{
  const have = db.prepare('PRAGMA table_info(leads)').all().map(c => c.name);
  for (const [c, t] of Object.entries({ want: 'TEXT', prop_type: 'TEXT', beds: 'INTEGER', area_pref: 'TEXT', timeframe: 'TEXT' })) {
    if (!have.includes(c)) db.exec(`ALTER TABLE leads ADD COLUMN ${c} ${t}`);
  }
}
db.exec(`
CREATE TABLE IF NOT EXISTS lead_listings (
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'shortlist',   -- shortlist | sent | viewed | offer | rejected
  added_by TEXT, created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (lead_id, listing_id)
);
CREATE INDEX IF NOT EXISTS ix_lead_listings_listing ON lead_listings(listing_id);
CREATE INDEX IF NOT EXISTS ix_leads_status ON leads(status);
`);

// ---------- dictionaries (English; the interface translator turns them into RU / TH) ----------
const WANT = [
  { key: 'buy', label: 'Buy' }, { key: 'rent', label: 'Rent' },
  { key: 'sell', label: 'Sell (owner)' }, { key: 'let', label: 'Let out (owner)' },
];
const PROP_TYPES = [
  { key: 'condo', label: 'Condo' }, { key: 'house', label: 'House' }, { key: 'villa', label: 'Villa' },
  { key: 'townhouse', label: 'Townhouse' }, { key: 'land', label: 'Land' }, { key: 'commercial', label: 'Commercial' },
];
const TIMEFRAMES = [
  { key: 'now', label: 'Right now' }, { key: '1m', label: 'Within a month' }, { key: '3m', label: 'In 1–3 months' },
  { key: '6m', label: 'In 3–6 months' }, { key: 'later', label: 'Later / not sure' },
];
const OBJ_STATES = [
  { key: 'shortlist', label: 'Shortlist' }, { key: 'sent', label: 'Sent to client' }, { key: 'viewed', label: 'Viewed' },
  { key: 'offer', label: 'Offer made' }, { key: 'rejected', label: 'Not interested' },
];
// The open pipeline shown as columns; won / lost / spam are the closing drop-zones at the bottom (like Kommo)
const OPEN = ['new', 'in_progress', 'qualified', 'viewing'];
const STAGE_COLOR = { new: '#99ccfd', in_progress: '#fffd7f', qualified: '#ffcc66', viewing: '#ccc8f9', won: '#87f2c0', lost: '#d5d8db', spam: '#f3beb8' };
const labelOf = (list, k) => (list.find(x => x.key === k) || {}).label || '';

const nowSql = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

// "own" = user id when the person sees only own leads (Roles & rights → leads: own)
function scope(own, alias = 'ld') { return own ? { sql: ` AND ${alias}.assigned_to=@own`, p: { own } } : { sql: '', p: {} }; }

// ---------- pipeline ----------
function board({ own, agent, q, channel, days, tag } = {}) {
  const s = scope(own), p = { ...s.p };
  let where = `ld.status IN (${OPEN.map(k => `'${k}'`).join(',')})` + s.sql;
  if (agent === 'none') where += ' AND ld.assigned_to IS NULL';
  else if (agent) { where += ' AND ld.assigned_to=@agent'; p.agent = Number(agent); }
  if (channel) { where += ' AND ld.channel=@channel'; p.channel = channel; }
  if (Number(days) > 0) { where += ` AND ld.created_at >= datetime('now', @since)`; p.since = `-${Number(days)} days`; }
  if (tag) { where += TAG_SQL; p.tag = Number(tag); }
  if (q) { where += Q_SQL; p.q = `%${q}%`; }
  const rows = db.prepare(`SELECT ld.id, ld.name, ld.phone, ld.email, ld.status, ld.kind, ld.channel, ld.source_label, ld.deal_value, ld.want, ld.prop_type, ld.beds,
      ld.created_at, ld.updated_at, ld.status_at, ld.assigned_to, l.ref, l.title_en, u.name AS agent,
      (SELECT MIN(t.due_at) FROM lead_tasks t WHERE t.lead_id=ld.id AND t.done_at IS NULL) AS next_task,
      (SELECT COUNT(*) FROM inbox_messages m WHERE m.lead_id=ld.id AND m.dir='in' AND m.read_at IS NULL) AS unread
    FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN users u ON u.id=ld.assigned_to
    WHERE ${where} ORDER BY COALESCE(ld.updated_at, ld.created_at) DESC LIMIT 1200`).all(p);
  const now = nowSql();
  for (const r of rows) r.task = !r.next_task ? 'none' : r.next_task < now ? 'late' : 'ok';
  withTags(rows);
  const cols = OPEN.map(k => {
    const st = crm.STATUSES.find(x => x.key === k);
    const items = rows.filter(r => r.status === k);
    return { key: k, label: st.label, hint: st.hint, color: STAGE_COLOR[k], items, sum: items.reduce((n, r) => n + (r.deal_value || 0), 0) };
  });
  const closed = db.prepare(`SELECT status, COUNT(*) n, SUM(COALESCE(deal_value,0)) v FROM leads ld WHERE status IN ('won','lost','spam')
    AND COALESCE(status_at, updated_at, created_at) >= datetime('now','-30 days')${s.sql} GROUP BY status`).all(s.p);
  return { cols, closed: Object.fromEntries(closed.map(c => [c.status, c])), total: rows.length };
}

// all leads as a table (list view) — same filters, every stage
function list({ own, agent, q, status, channel, tag } = {}) {
  const s = scope(own), p = { ...s.p };
  let where = '1' + s.sql;
  if (status) { where += ' AND ld.status=@status'; p.status = status; }
  if (agent === 'none') where += ' AND ld.assigned_to IS NULL';
  else if (agent) { where += ' AND ld.assigned_to=@agent'; p.agent = Number(agent); }
  if (channel) { where += ' AND ld.channel=@channel'; p.channel = channel; }
  if (tag) { where += TAG_SQL; p.tag = Number(tag); }
  if (q) { where += Q_SQL; p.q = `%${q}%`; }
  return withTags(db.prepare(`SELECT ld.*, l.ref, u.name AS agent,
      (SELECT MIN(t.due_at) FROM lead_tasks t WHERE t.lead_id=ld.id AND t.done_at IS NULL) AS next_task
    FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN users u ON u.id=ld.assigned_to
    WHERE ${where} ORDER BY ld.id DESC LIMIT 500`).all(p));
}
// tags: filter, search by tag name, chips on cards
const TAG_SQL = ' AND ld.id IN (SELECT lead_id FROM lead_tags WHERE tag_id=@tag)';
const Q_SQL = ' AND (ld.name LIKE @q OR ld.phone LIKE @q OR ld.email LIKE @q OR ld.message LIKE @q OR l.ref LIKE @q OR ld.id IN (SELECT lt.lead_id FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE t.name LIKE @q))';
function withTags(rows) {
  const m = Tags.forLeads(rows.map(r => r.id));
  for (const r of rows) r.tags = m[r.id] || [];
  return rows;
}

// ---------- real-estate profile ----------
function saveProfile(leadId, b, actor) {
  const before = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!before) return null;
  const v = {};
  if (b.want !== undefined) v.want = WANT.some(x => x.key === b.want) ? b.want : null;
  if (b.prop_type !== undefined) v.prop_type = PROP_TYPES.some(x => x.key === b.prop_type) ? b.prop_type : null;
  if (b.beds !== undefined) { const n = parseInt(b.beds, 10); v.beds = n >= 0 && n < 20 ? n : null; }
  if (b.area_pref !== undefined) v.area_pref = String(b.area_pref || '').trim().slice(0, 200) || null;
  if (b.timeframe !== undefined) v.timeframe = TIMEFRAMES.some(x => x.key === b.timeframe) ? b.timeframe : null;
  if (b.name !== undefined) v.name = String(b.name || '').trim().slice(0, 200) || before.name;
  if (b.phone !== undefined) v.phone = String(b.phone || '').trim().slice(0, 60) || null;
  if (b.email !== undefined) v.email = String(b.email || '').trim().slice(0, 200) || null;
  if (b.messenger !== undefined) v.messenger = String(b.messenger || '').trim().slice(0, 200) || null;
  const keys = Object.keys(v).filter(k => v[k] !== before[k] && !(v[k] == null && before[k] == null));
  if (keys.length) {
    db.prepare(`UPDATE leads SET ${keys.map(k => `${k}=@${k}`).join(',')}, updated_at=datetime('now') WHERE id=@id`).run({ ...Object.fromEntries(keys.map(k => [k, v[k]])), id: leadId });
    const parts = keys.map(k => {
      const val = v[k];
      if (k === 'want') return `Looking to: ${labelOf(WANT, val) || '—'}`;
      if (k === 'prop_type') return `Type: ${labelOf(PROP_TYPES, val) || '—'}`;
      if (k === 'timeframe') return `When: ${labelOf(TIMEFRAMES, val) || '—'}`;
      if (k === 'beds') return `Bedrooms: ${val ?? '—'}`;
      if (k === 'area_pref') return `Area: ${val || '—'}`;
      return `${k[0].toUpperCase() + k.slice(1)}: ${val || '—'}`;
    });
    crm.logEvent(leadId, 'profile', parts.join(' · '), actor);
  }
  // budget = deal value (goes through crm.update: timeline, conversions, webhooks)
  const patch = {};
  if (b.deal_value !== undefined) patch.deal_value = b.deal_value;
  if (b.assigned_to !== undefined) patch.assigned_to = b.assigned_to;
  if (Object.keys(patch).length) crm.update(leadId, patch, actor);
  return db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
}

// ---------- linked listings ("objects") ----------
function objects(leadId) {
  const rows = db.prepare(`SELECT ll.state, ll.created_at AS linked_at, l.id, l.ref, l.slug, l.title_en, l.deal, l.type, l.status, l.price_sale, l.price_rent, l.bedrooms, l.area_sqm,
      a.name_en AS area, (SELECT file FROM listing_photos p WHERE p.listing_id=l.id ORDER BY sort, id LIMIT 1) AS cover
    FROM lead_listings ll JOIN listings l ON l.id=ll.listing_id LEFT JOIN areas a ON a.id=l.area_id
    WHERE ll.lead_id=? ORDER BY ll.created_at DESC`).all(leadId);
  // the listing the enquiry came from is always shown first
  const src = db.prepare(`SELECT l.id, l.ref, l.slug, l.title_en, l.deal, l.type, l.status, l.price_sale, l.price_rent, l.bedrooms, l.area_sqm, a.name_en AS area,
      (SELECT file FROM listing_photos p WHERE p.listing_id=l.id ORDER BY sort, id LIMIT 1) AS cover
    FROM leads ld JOIN listings l ON l.id=ld.listing_id LEFT JOIN areas a ON a.id=l.area_id WHERE ld.id=?`).get(leadId);
  if (src && !rows.some(r => r.id === src.id)) rows.push({ ...src, state: 'enquiry' });
  return rows;
}
function findListing(term) {
  const t = String(term || '').trim();
  if (!t) return null;
  return db.prepare(`SELECT id, ref, title_en FROM listings WHERE ref=? COLLATE NOCASE OR id=? OR slug=?`).get(t, Number(t) || -1, t)
    || db.prepare(`SELECT id, ref, title_en FROM listings WHERE title_en LIKE ? ORDER BY status='published' DESC, id DESC LIMIT 1`).get(`%${t}%`);
}
function link(leadId, listingId, actor) {
  const l = db.prepare('SELECT id, ref FROM listings WHERE id=?').get(listingId);
  if (!l) return false;
  const r = db.prepare('INSERT OR IGNORE INTO lead_listings (lead_id, listing_id, added_by) VALUES (?,?,?)').run(leadId, listingId, actor);
  if (r.changes) { crm.logEvent(leadId, 'object', `Listing ${l.ref} added`, actor); db.prepare(`UPDATE leads SET updated_at=datetime('now') WHERE id=?`).run(leadId); Tags.syncListing(leadId); }
  return true;
}
function setObjectState(leadId, listingId, state, actor) {
  if (!OBJ_STATES.some(s => s.key === state)) return false;
  const l = db.prepare('SELECT ref FROM listings WHERE id=?').get(listingId);
  const r = db.prepare('UPDATE lead_listings SET state=? WHERE lead_id=? AND listing_id=?').run(state, leadId, listingId);
  if (!r.changes) { // the enquiry listing has no row yet
    if (!link(leadId, listingId, actor)) return false;
    db.prepare('UPDATE lead_listings SET state=? WHERE lead_id=? AND listing_id=?').run(state, leadId, listingId);
  }
  crm.logEvent(leadId, 'object', `${l ? l.ref : 'Listing'}: ${labelOf(OBJ_STATES, state)}`, actor);
  Tags.syncListing(leadId);
  return true;
}
function unlink(leadId, listingId, actor) {
  const l = db.prepare('SELECT ref FROM listings WHERE id=?').get(listingId);
  const r = db.prepare('DELETE FROM lead_listings WHERE lead_id=? AND listing_id=?').run(leadId, listingId);
  if (r.changes) crm.logEvent(leadId, 'object', `Listing ${l ? l.ref : listingId} removed`, actor);
  Tags.syncListing(leadId);
}

// Listings that fit what the client wants (published, not yet linked): deal, type, bedrooms, budget +10 %, area words
function matches(lead, limit = 6) {
  const deal = lead.want === 'rent' ? 'rent' : lead.want === 'buy' ? 'sale' : null;
  if (!deal && !lead.prop_type && !lead.beds && !lead.deal_value && !lead.area_pref) return [];
  const where = [`l.status='published'`, 'l.id NOT IN (SELECT listing_id FROM lead_listings WHERE lead_id=@id)', 'l.id IS NOT @src'], p = { id: lead.id, src: lead.listing_id || null };
  if (deal) { where.push(`l.deal IN (@deal,'both')`); p.deal = deal; }
  if (lead.prop_type) { where.push('l.type=@type'); p.type = lead.prop_type; }
  if (lead.beds) { where.push('l.bedrooms>=@beds'); p.beds = lead.beds; }
  if (lead.deal_value) {
    p.max = Math.round(lead.deal_value * 1.1);
    where.push(deal === 'rent' ? 'COALESCE(l.price_rent, 0) BETWEEN 1 AND @max' : 'COALESCE(l.price_sale, 0) BETWEEN 1 AND @max');
  }
  if (lead.area_pref) {
    const words = String(lead.area_pref).split(/[,;/]+/).map(w => w.trim()).filter(w => w.length > 2).slice(0, 4);
    if (words.length) { where.push('(' + words.map((w, i) => { p['a' + i] = `%${w}%`; return `(a.name_en LIKE @a${i} OR a.name_ru LIKE @a${i} OR l.title_en LIKE @a${i})`; }).join(' OR ') + ')'); }
  }
  return db.prepare(`SELECT l.id, l.ref, l.slug, l.title_en, l.deal, l.type, l.price_sale, l.price_rent, l.bedrooms, l.area_sqm, a.name_en AS area,
      (SELECT file FROM listing_photos ph WHERE ph.listing_id=l.id ORDER BY sort, id LIMIT 1) AS cover
    FROM listings l LEFT JOIN areas a ON a.id=l.area_id WHERE ${where.join(' AND ')}
    ORDER BY l.featured DESC, l.views DESC LIMIT ${Number(limit) || 6}`).all(p);
}

// ---------- feed: one stream of events, tasks and chat messages (newest at the bottom, like Kommo) ----------
function feed(leadId) {
  const ev = db.prepare('SELECT id, type, text, actor, created_at FROM lead_events WHERE lead_id=? ORDER BY id DESC LIMIT 300').all(leadId).reverse()
    .map(e => ({ kind: e.type === 'note' ? 'note' : 'event', type: e.type, text: e.text, who: e.actor, at: e.created_at }));
  // the client's own request opens the feed
  const l = db.prepare('SELECT name, message, created_at FROM leads WHERE id=?').get(leadId);
  if (l && l.message) ev.unshift({ kind: 'request', text: l.message, who: l.name || 'Client', at: l.created_at });
  let msgs = [];
  try {
    msgs = db.prepare(`SELECT m.channel, m.peer, m.dir, m.text, m.error, m.created_at, m.peer_name, u.name AS author FROM inbox_messages m
      LEFT JOIN users u ON u.id=m.user_id WHERE m.lead_id=? ORDER BY m.id DESC LIMIT 200`).all(leadId)
      .reverse().map(m => ({ kind: 'msg', dir: m.dir, channel: m.channel, text: m.text, error: m.error, who: m.dir === 'in' ? (m.peer_name || 'Client') : (m.author || 'Agent'), at: m.created_at }));
  } catch { /* inbox not installed */ }
  return [...ev, ...msgs].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(-400); // stable sort: same-second items keep their order
}
// the chat this lead can be answered in (last Telegram / LINE conversation)
function chatOf(leadId) {
  try { return db.prepare(`SELECT channel, peer FROM inbox_messages WHERE lead_id=? ORDER BY id DESC LIMIT 1`).get(leadId) || null; } catch { return null; }
}

// ---------- contacts: people behind the leads (one person = same phone or e-mail) ----------
function contactKey(l) {
  const d = String(l.phone || '').replace(/\D/g, '');
  if (d.length > 6) return 'p' + d.slice(-9);
  if (l.email) return 'e' + String(l.email).toLowerCase().trim();
  return 'l' + l.id;
}
function contacts({ own, q } = {}) {
  const s = scope(own), p = { ...s.p };
  let where = `ld.status != 'spam'` + s.sql;
  if (q) { where += ' AND (ld.name LIKE @q OR ld.phone LIKE @q OR ld.email LIKE @q OR ld.messenger LIKE @q)'; p.q = `%${q}%`; }
  const rows = db.prepare(`SELECT ld.id, ld.name, ld.phone, ld.email, ld.messenger, ld.status, ld.deal_value, ld.want, ld.created_at, ld.updated_at, u.name AS agent
    FROM leads ld LEFT JOIN users u ON u.id=ld.assigned_to WHERE ${where} ORDER BY ld.id DESC LIMIT 3000`).all(p);
  const map = new Map();
  for (const r of rows) {
    const k = contactKey(r);
    let c = map.get(k);
    if (!c) { c = { key: k, name: r.name, phone: r.phone, email: r.email, messenger: r.messenger, agent: r.agent, leads: [], last: r.updated_at || r.created_at, latest: r.id, open: 0, won: 0 }; map.set(k, c); }
    c.leads.push(r);
    c.name = c.name || r.name; c.phone = c.phone || r.phone; c.email = c.email || r.email; c.messenger = c.messenger || r.messenger;
    const at = r.updated_at || r.created_at; if (at > c.last) c.last = at;
    if (OPEN.includes(r.status)) c.open++;
    if (r.status === 'won') c.won++;
  }
  return [...map.values()].sort((a, b) => (a.last < b.last ? 1 : -1)).slice(0, 1000);
}
// other leads of the same person (shown in the lead card)
function sameContact(l) {
  const d = String(l.phone || '').replace(/\D/g, '');
  if (d.length <= 6 && !l.email) return [];
  return db.prepare(`SELECT id, name, status, created_at, deal_value FROM leads WHERE id != @id AND ((length(@d) > 6 AND replace(replace(replace(replace(phone,' ',''),'-',''),'+',''),'(','') LIKE '%' || substr(@d, -9)) OR (@e != '' AND lower(email)=lower(@e))) ORDER BY id DESC LIMIT 10`)
    .all({ id: l.id, d, e: l.email || '' });
}

// ---------- stats (simple Kommo-style analytics: funnel, sources, agents) ----------
function stats({ own, days = 30 } = {}) {
  const s = scope(own), p = { ...s.p, since: `-${Number(days) || 30} days` };
  const base = `FROM leads ld WHERE ld.created_at >= datetime('now', @since)${s.sql}`;
  const total = db.prepare(`SELECT COUNT(*) n, SUM(status='spam') spam, SUM(status='won') won, SUM(status='lost') lost,
    SUM(CASE WHEN status='won' THEN COALESCE(deal_value,0) END) won_value,
    AVG(CASE WHEN first_reply_at IS NOT NULL THEN (julianday(first_reply_at) - julianday(created_at)) * 1440 END) reply_min ${base}`).get(p);
  // funnel: how many leads got at least to a stage (by current stage order)
  const order = ['new', 'in_progress', 'qualified', 'viewing', 'won'];
  const byStatus = Object.fromEntries(db.prepare(`SELECT status, COUNT(*) n ${base} GROUP BY status`).all(p).map(r => [r.status, r.n]));
  const notSpam = (total.n || 0) - (byStatus.spam || 0);
  const funnel = order.map((k, i) => {
    const reached = i === 0 ? notSpam : order.slice(i).reduce((n, x) => n + (byStatus[x] || 0), 0);
    return { key: k, label: crm.statusLabel(k), n: reached, pct: notSpam ? Math.round(reached / notSpam * 100) : 0, color: STAGE_COLOR[k] };
  });
  const sources = db.prepare(`SELECT COALESCE(channel,'direct') ch, COUNT(*) n, SUM(status='won') won, SUM(quality='good') good ${base} GROUP BY ch ORDER BY n DESC`).all(p)
    .map(r => ({ ...r, label: crm.CHANNELS[r.ch] || r.ch }));
  const agents = db.prepare(`SELECT COALESCE(u.name, '—') name, COUNT(*) n, SUM(ld.status IN ('new')) fresh, SUM(ld.status='won') won,
      SUM(CASE WHEN ld.status='won' THEN COALESCE(ld.deal_value,0) END) value,
      (SELECT COUNT(*) FROM lead_tasks t WHERE t.assigned_to=ld.assigned_to AND t.done_at IS NULL AND t.due_at < datetime('now')) late
    FROM leads ld LEFT JOIN users u ON u.id=ld.assigned_to WHERE ld.created_at >= datetime('now', @since)${s.sql} GROUP BY ld.assigned_to ORDER BY n DESC`).all(p);
  const lost = db.prepare(`SELECT lost_reason k, COUNT(*) n ${base} AND status='lost' GROUP BY lost_reason ORDER BY n DESC`).all(p)
    .map(r => ({ ...r, label: crm.reasonLabel(r.k) || 'No reason' }));
  return { total, funnel, sources, agents, lost, days: Number(days) || 30 };
}

// counters for the side menu
function counters(own) {
  const s = scope(own);
  const n = (sql, p = s.p) => db.prepare(sql).get(p).n;
  let unread = 0;
  try { unread = require('./inbox').unreadCount(own || null); } catch {}
  return {
    fresh: n(`SELECT COUNT(*) n FROM leads ld WHERE status='new'${s.sql}`),
    late: n(`SELECT COUNT(*) n FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id WHERE t.done_at IS NULL AND t.due_at < datetime('now')${own ? ' AND (ld.assigned_to=@own OR t.assigned_to=@own)' : ''}`),
    unread,
  };
}

// ---------- listings ↔ buyers (the CRM side of the site's catalogue) ----------
// Does a listing fit what an (open) lead wants? Same rules as matches(), in JS, for many leads at once.
function fits(ld, l) {
  if (!['buy', 'rent'].includes(ld.want)) return false;
  const deal = ld.want === 'rent' ? 'rent' : 'sale';
  if (l.deal !== deal && l.deal !== 'both') return false;
  if (ld.prop_type && l.type !== ld.prop_type) return false;
  if (ld.beds && (l.bedrooms || 0) < ld.beds) return false;
  const price = deal === 'rent' ? l.price_rent : l.price_sale;
  if (ld.deal_value && (!price || price > ld.deal_value * 1.1)) return false;
  if (ld.area_pref) {
    const words = String(ld.area_pref).toLowerCase().split(/[,;/]+/).map(w => w.trim()).filter(w => w.length > 2);
    const hay = `${l.area || ''} ${l.area_ru || ''} ${l.title_en || ''}`.toLowerCase();
    if (words.length && !words.some(w => hay.includes(w))) return false;
  }
  return true;
}
// open leads that have a buyer / tenant profile (the people listings can be offered to)
function buyers(own) {
  const s = scope(own);
  return db.prepare(`SELECT ld.id, ld.name, ld.phone, ld.status, ld.want, ld.prop_type, ld.beds, ld.deal_value, ld.area_pref, ld.timeframe, ld.lang, u.name AS agent
    FROM leads ld LEFT JOIN users u ON u.id=ld.assigned_to
    WHERE ld.status IN (${OPEN.map(k => `'${k}'`).join(',')}) AND ld.want IN ('buy','rent')${s.sql} ORDER BY ld.id DESC LIMIT 2000`).all(s.p);
}
const LISTING_SQL = `SELECT l.id, l.ref, l.slug, l.title_en, l.deal, l.type, l.status, l.price_sale, l.price_rent, l.price_old, l.bedrooms, l.bathrooms, l.area_sqm,
    l.agent_id, l.views, l.updated_at, a.name_en AS area, a.name_ru AS area_ru, u.name AS agent,
    (SELECT file FROM listing_photos p WHERE p.listing_id=l.id ORDER BY sort, id LIMIT 1) AS cover,
    (SELECT COUNT(*) FROM leads e WHERE e.listing_id=l.id) AS enquiries,
    (SELECT COUNT(*) FROM lead_listings ll WHERE ll.listing_id=l.id) AS offered
  FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN users u ON u.id=l.agent_id`;
function catalogue({ q, deal, type, beds, max, status = 'published', mine, sort = 'demand', own } = {}) {
  const where = [], p = {};
  if (status) { where.push('l.status=@status'); p.status = status; }
  if (deal) { where.push(`l.deal IN (@deal,'both')`); p.deal = deal; }
  if (type) { where.push('l.type=@type'); p.type = type; }
  if (beds) { where.push('l.bedrooms>=@beds'); p.beds = Number(beds); }
  if (max) { where.push(deal === 'rent' ? 'COALESCE(l.price_rent,0) BETWEEN 1 AND @max' : 'COALESCE(l.price_sale, l.price_rent, 0) BETWEEN 1 AND @max'); p.max = Number(max); }
  if (mine) { where.push('l.agent_id=@mine'); p.mine = Number(mine); }
  if (q) { where.push('(l.ref LIKE @q OR l.title_en LIKE @q OR a.name_en LIKE @q OR a.name_ru LIKE @q)'); p.q = `%${q}%`; }
  const rows = db.prepare(`${LISTING_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.updated_at DESC LIMIT 3000`).all(p);
  const people = buyers(own);
  for (const r of rows) r.buyers = people.filter(b => fits(b, r)).length;
  const key = { demand: r => -(r.buyers * 3 + r.enquiries * 2 + r.offered), views: r => -(r.views || 0), price: r => (r.price_sale || r.price_rent || 0), fresh: () => 0 }[sort] || (() => 0);
  return rows.sort((a, b) => key(a) - key(b)).slice(0, 300);
}
function listingCard(id, own) {
  const l = db.prepare(`${LISTING_SQL} WHERE l.id=?`).get(id);
  if (!l) return null;
  const full = db.prepare('SELECT owner_name, owner_phone, internal_note, description_en, floor, ownership, furnished, view, project_id FROM listings WHERE id=?').get(id);
  const photos = db.prepare('SELECT file FROM listing_photos WHERE listing_id=? ORDER BY sort, id LIMIT 8').all(id).map(r => r.file);
  const s = scope(own);
  const leads = db.prepare(`SELECT ld.id, ld.name, ld.phone, ld.status, ld.deal_value, ld.created_at AS at, u.name AS agent, 'enquiry' AS state
      FROM leads ld LEFT JOIN users u ON u.id=ld.assigned_to WHERE ld.listing_id=@id${s.sql}
    UNION
    SELECT ld.id, ld.name, ld.phone, ld.status, ld.deal_value, ll.created_at AS at, u.name AS agent, ll.state
      FROM lead_listings ll JOIN leads ld ON ld.id=ll.lead_id LEFT JOIN users u ON u.id=ld.assigned_to WHERE ll.listing_id=@id${s.sql}
    ORDER BY at DESC`).all({ id, ...s.p });
  const seen = new Set(), list = [];
  for (const r of leads) if (!seen.has(r.id)) { seen.add(r.id); list.push(r); }
  const matching = buyers(own).filter(b => !seen.has(b.id) && fits(b, l)).slice(0, 50);
  return { l: { ...l, ...full }, photos, leads: list, matching };
}
// ---------- send a selection of listings to the client ----------
function listingUrl(base, slug, lang) {
  const pre = lang && ['ru', 'th'].includes(lang) ? '/' + lang : '';
  return `${base}${pre}/property/${slug}`;
}
function selectionText(lead, items, base, agentName) {
  const ru = lead.lang === 'ru';
  const hi = ru ? `Здравствуйте${lead.name ? ', ' + lead.name : ''}! Подобрал для вас варианты:` : `Hello${lead.name ? ' ' + lead.name : ''}! Here are some options for you:`;
  const lines = items.map((o, i) => {
    const price = o.deal === 'rent' && o.price_rent ? `฿${o.price_rent.toLocaleString('en-US')}/${ru ? 'мес' : 'mo'}` : o.price_sale ? `฿${o.price_sale.toLocaleString('en-US')}` : '';
    return `${i + 1}. ${o.title_en}${price ? ' — ' + price : ''}\n${listingUrl(base, o.slug, lead.lang)}`;
  });
  const bye = ru ? 'Какие из них посмотреть? Могу организовать показ или видеотур.' : 'Which ones would you like to see? I can arrange a viewing or a video tour.';
  return [hi, '', ...lines, '', bye, agentName ? `— ${agentName}` : ''].join('\n').trim();
}
function markSent(leadId, ids, actor) {
  for (const id of ids) {
    db.prepare('INSERT OR IGNORE INTO lead_listings (lead_id, listing_id, added_by) VALUES (?,?,?)').run(leadId, id, actor);
    db.prepare(`UPDATE lead_listings SET state='sent' WHERE lead_id=? AND listing_id=? AND state IN ('shortlist')`).run(leadId, id);
  }
  const refs = db.prepare(`SELECT ref FROM listings WHERE id IN (${ids.map(Number).join(',') || 0})`).all().map(r => r.ref);
  crm.logEvent(leadId, 'object', `Selection sent: ${refs.join(', ')}`, actor);
  db.prepare(`UPDATE leads SET updated_at=datetime('now') WHERE id=?`).run(leadId);
}
// ---------- calendar: viewings + tasks for the next days ----------
function calendar({ own, days = 14 } = {}) {
  const s = scope(own);
  const until = `+${Number(days) || 14} days`;
  const viewings = db.prepare(`SELECT ld.id AS lead_id, ld.name, ld.phone, ld.viewing_at AS at, ld.viewing_note AS note, l.ref, l.slug, l.title_en, u.name AS agent
    FROM leads ld LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN users u ON u.id=ld.assigned_to
    WHERE ld.viewing_at >= datetime('now','-12 hours') AND ld.viewing_at <= datetime('now', @until)${s.sql} ORDER BY ld.viewing_at`).all({ until, ...s.p })
    .map(v => ({ ...v, kind: 'viewing' }));
  const tasks = db.prepare(`SELECT t.id, t.lead_id, t.title, t.due_at AS at, ld.name, u.name AS agent FROM lead_tasks t JOIN leads ld ON ld.id=t.lead_id LEFT JOIN users u ON u.id=t.assigned_to
    WHERE t.done_at IS NULL AND t.due_at <= datetime('now', @until)${own ? ' AND (ld.assigned_to=@own OR t.assigned_to=@own)' : ''} ORDER BY t.due_at LIMIT 400`).all({ until, ...s.p })
    .map(t => ({ ...t, kind: 'task' }));
  return [...viewings, ...tasks].sort((a, b) => (a.at < b.at ? -1 : 1));
}

module.exports = {
  WANT, PROP_TYPES, TIMEFRAMES, OBJ_STATES, OPEN, STAGE_COLOR, labelOf,
  board, list, saveProfile, objects, findListing, link, unlink, setObjectState, matches, feed, chatOf,
  contacts, contactKey, sameContact, stats, counters,
  fits, buyers, catalogue, listingCard, listingUrl, selectionText, markSent, calendar,
};
