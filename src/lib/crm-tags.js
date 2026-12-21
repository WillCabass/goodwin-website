// CRM tags (like Kommo): free labels on leads — "Russian speaker", "Investor", "Hot", "Cash buyer", "Pet owner"…
// Shown on pipeline cards and in the lead card, used as a pipeline / list filter and set in bulk from the list view.
// Tags are per agency (one list for everybody); a tag is created the first time someone types it.
const { db } = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS crm_tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color TEXT NOT NULL DEFAULT '#dfe7f3',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lead_tags (
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES crm_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (lead_id, tag_id)
);
CREATE INDEX IF NOT EXISTS ix_lead_tags_tag ON lead_tags(tag_id);
`);
// tags that come from the site listings a lead asked about or was offered (kind = 'l:<group>', lead_tags.auto = 1)
for (const [t, c, d] of [['crm_tags', 'kind', "TEXT NOT NULL DEFAULT ''"], ['lead_tags', 'auto', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`);
}
// a few useful starting tags for a real-estate agency (only on a fresh install)
if (!db.prepare('SELECT 1 FROM crm_tags LIMIT 1').get()) {
  const ins = db.prepare('INSERT OR IGNORE INTO crm_tags (name, color) VALUES (?,?)');
  for (const [n, c] of [['Hot', '#ffd2c2'], ['Investor', '#d6ecff'], ['Cash buyer', '#d7f5e3'], ['Russian speaker', '#ece2ff'], ['Repeat client', '#fff1bf'], ['Owner', '#ffe0ef']]) ins.run(n, c);
}

// soft pastel colours, picked in turn for new tags
const PALETTE = ['#ffd2c2', '#d6ecff', '#d7f5e3', '#ece2ff', '#fff1bf', '#ffe0ef', '#d9f3f6', '#e9ecef', '#fde2c8', '#dcefd0'];
const clean = n => String(n || '').replace(/[<>#,]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);

function all() {
  return db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM lead_tags lt WHERE lt.tag_id=t.id) AS n FROM crm_tags t ORDER BY t.kind<>'', n DESC, name`).all();
}
function ensure(name) {
  const n = clean(name);
  if (!n) return null;
  const have = db.prepare('SELECT * FROM crm_tags WHERE name=? COLLATE NOCASE').get(n);
  if (have) return have;
  const count = db.prepare('SELECT COUNT(*) n FROM crm_tags').get().n;
  const id = Number(db.prepare('INSERT INTO crm_tags (name, color) VALUES (?,?)').run(n, PALETTE[count % PALETTE.length]).lastInsertRowid);
  return db.prepare('SELECT * FROM crm_tags WHERE id=?').get(id);
}
function forLead(leadId) {
  return db.prepare(`SELECT t.*, lt.auto FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE lt.lead_id=? ORDER BY lt.auto, CASE t.kind WHEN 'l:area' THEN 1 WHEN 'l:type' THEN 2 WHEN 'l:price' THEN 3 WHEN 'l:deal' THEN 4 WHEN 'l:project' THEN 5 ELSE 6 END, t.name`).all(leadId);
}
// tags of many leads at once: { leadId: [tag, …] }
function forLeads(ids) {
  const out = {};
  if (!ids.length) return out;
  const rows = db.prepare(`SELECT lt.lead_id, lt.auto, t.id, t.name, t.color, t.kind FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE lt.lead_id IN (${ids.map(Number).join(',')}) ORDER BY lt.auto, CASE t.kind WHEN 'l:area' THEN 1 WHEN 'l:type' THEN 2 WHEN 'l:price' THEN 3 WHEN 'l:deal' THEN 4 WHEN 'l:project' THEN 5 ELSE 6 END, t.name`).all();
  for (const r of rows) (out[r.lead_id] = out[r.lead_id] || []).push(r);
  return out;
}
function add(leadId, name, actor) {
  const t = ensure(name);
  if (!t) return null;
  db.prepare('UPDATE lead_tags SET auto=0 WHERE lead_id=? AND tag_id=?').run(leadId, t.id); // typed by hand: keep it
  const r = db.prepare('INSERT OR IGNORE INTO lead_tags (lead_id, tag_id) VALUES (?,?)').run(leadId, t.id);
  if (r.changes) require('./crm').logEvent(leadId, 'tag', `Tag added: ${t.name}`, actor);
  return t;
}
function remove(leadId, tagId, actor) {
  const t = db.prepare('SELECT name FROM crm_tags WHERE id=?').get(tagId);
  const r = db.prepare('DELETE FROM lead_tags WHERE lead_id=? AND tag_id=?').run(leadId, tagId);
  if (r.changes && t) require('./crm').logEvent(leadId, 'tag', `Tag removed: ${t.name}`, actor);
}
function update(tagId, { name, color }) {
  const t = db.prepare('SELECT * FROM crm_tags WHERE id=?').get(tagId);
  if (!t) return;
  const n = (!t.kind && clean(name)) || t.name, c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : t.color;
  try { db.prepare('UPDATE crm_tags SET name=?, color=? WHERE id=?').run(n, c, tagId); } catch { /* name taken */ }
}
function destroy(tagId) { db.prepare(`DELETE FROM crm_tags WHERE id=? AND kind=''`).run(tagId); } // listing tags come back by themselves

// ---------- tags from site listings ----------
// Every lead gets tags from the listings it is about (the enquiry listing + listings added to the lead, except
// rejected ones): deal, type, area, project, price band and a few features. Recomputed on every change; tags a
// person typed by hand are never removed.
const GROUP_COLOR = { deal: '#d6ecff', type: '#ece2ff', area: '#d7f5e3', project: '#ffe0ef', price: '#fff1bf', feat: '#d9f3f6' };
const TYPE = { condo: 'Condo', house: 'House', villa: 'Villa', townhouse: 'Townhouse', land: 'Land', commercial: 'Commercial' };
const M = 1e6;
function saleBand(p) { return p < 3 * M ? 'Under ฿3M' : p < 7 * M ? '฿3–7M' : p < 15 * M ? '฿7–15M' : p < 30 * M ? '฿15–30M' : '฿30M+'; }
function rentBand(p) { return p < 20e3 ? 'Rent under ฿20k' : p < 50e3 ? 'Rent ฿20–50k' : p < 100e3 ? 'Rent ฿50–100k' : 'Rent ฿100k+'; }
function listingTags(l) {
  const out = [];
  if (l.deal === 'sale' || l.deal === 'both') out.push(['deal', 'For sale']);
  if (l.deal === 'rent' || l.deal === 'both') out.push(['deal', 'For rent']);
  if (TYPE[l.type]) out.push(['type', TYPE[l.type]]);
  if (l.area) out.push(['area', l.area]);
  if (l.project) out.push(['project', l.project]);
  if (l.price_sale && l.deal !== 'rent') out.push(['price', saleBand(l.price_sale)]);
  if (l.price_rent && l.deal !== 'sale') out.push(['price', rentBand(l.price_rent)]);
  if (l.view === 'sea') out.push(['feat', 'Sea view']);
  if (l.pet_friendly) out.push(['feat', 'Pet friendly']);
  if (l.exclusive) out.push(['feat', 'Exclusive']);
  return out;
}
const hasLL = () => !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='lead_listings'`).get();
const LST_ = `SELECT l.deal, l.type, l.price_sale, l.price_rent, l.view, l.pet_friendly, l.exclusive, a.name_en AS area, p.name AS project
  FROM listings l LEFT JOIN areas a ON a.id=l.area_id LEFT JOIN projects p ON p.id=l.project_id WHERE l.id IN (
    SELECT listing_id FROM leads WHERE id=@id AND listing_id IS NOT NULL
    UNION SELECT listing_id FROM lead_listings WHERE lead_id=@id AND state<>'rejected')`;
const LST = () => (hasLL() ? LST_ : LST_.replace(/\n\s*UNION SELECT listing_id FROM lead_listings[^)]*/, ''));
function autoTag(group, name) {
  const n = clean(name);
  const have = db.prepare('SELECT * FROM crm_tags WHERE name=? COLLATE NOCASE').get(n);
  if (have) { if (!have.kind) db.prepare('UPDATE crm_tags SET kind=? WHERE id=?').run('l:' + group, have.id); return have; }
  const id = Number(db.prepare('INSERT INTO crm_tags (name, color, kind) VALUES (?,?,?)').run(n, GROUP_COLOR[group], 'l:' + group).lastInsertRowid);
  return { id };
}
function syncListing(leadId) {
  try {
    const want = new Map();
    for (const l of db.prepare(LST()).all({ id: leadId })) for (const [g, n] of listingTags(l)) want.set(autoTag(g, n).id, true);
    const cur = db.prepare('SELECT tag_id, auto FROM lead_tags WHERE lead_id=?').all(leadId);
    const has = new Set(cur.map(r => r.tag_id));
    for (const r of cur) if (r.auto && !want.has(r.tag_id)) db.prepare('DELETE FROM lead_tags WHERE lead_id=? AND tag_id=?').run(leadId, r.tag_id);
    const ins = db.prepare('INSERT OR IGNORE INTO lead_tags (lead_id, tag_id, auto) VALUES (?,?,1)');
    for (const id of want.keys()) if (!has.has(id)) ins.run(leadId, id);
  } catch (e) { console.warn('[crm-tags] ' + e.message); }
}
// once per install: tag the leads that already exist
if (!db.prepare(`SELECT 1 FROM settings WHERE key='crm_listing_tags_v1'`).get()) {
  const ids = db.prepare('SELECT id FROM leads WHERE listing_id IS NOT NULL' + (hasLL() ? ' UNION SELECT lead_id FROM lead_listings' : '')).all();
  db.transaction(() => { for (const r of ids) syncListing(r.id); })();
  db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES ('crm_listing_tags_v1','1')`).run();
}

module.exports = { PALETTE, GROUP_COLOR, all, ensure, forLead, forLeads, add, remove, update, destroy, syncListing };
