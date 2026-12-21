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
// a few useful starting tags for a real-estate agency (only on a fresh install)
if (!db.prepare('SELECT 1 FROM crm_tags LIMIT 1').get()) {
  const ins = db.prepare('INSERT OR IGNORE INTO crm_tags (name, color) VALUES (?,?)');
  for (const [n, c] of [['Hot', '#ffd2c2'], ['Investor', '#d6ecff'], ['Cash buyer', '#d7f5e3'], ['Russian speaker', '#ece2ff'], ['Repeat client', '#fff1bf'], ['Owner', '#ffe0ef']]) ins.run(n, c);
}

// soft pastel colours, picked in turn for new tags
const PALETTE = ['#ffd2c2', '#d6ecff', '#d7f5e3', '#ece2ff', '#fff1bf', '#ffe0ef', '#d9f3f6', '#e9ecef', '#fde2c8', '#dcefd0'];
const clean = n => String(n || '').replace(/[<>#,]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);

function all() {
  return db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM lead_tags lt WHERE lt.tag_id=t.id) AS n FROM crm_tags t ORDER BY n DESC, name`).all();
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
  return db.prepare('SELECT t.* FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE lt.lead_id=? ORDER BY t.name').all(leadId);
}
// tags of many leads at once: { leadId: [tag, …] }
function forLeads(ids) {
  const out = {};
  if (!ids.length) return out;
  const rows = db.prepare(`SELECT lt.lead_id, t.id, t.name, t.color FROM lead_tags lt JOIN crm_tags t ON t.id=lt.tag_id WHERE lt.lead_id IN (${ids.map(Number).join(',')}) ORDER BY t.name`).all();
  for (const r of rows) (out[r.lead_id] = out[r.lead_id] || []).push(r);
  return out;
}
function add(leadId, name, actor) {
  const t = ensure(name);
  if (!t) return null;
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
  const n = clean(name) || t.name, c = /^#[0-9a-f]{6}$/i.test(color || '') ? color : t.color;
  try { db.prepare('UPDATE crm_tags SET name=?, color=? WHERE id=?').run(n, c, tagId); } catch { /* name taken */ }
}
function destroy(tagId) { db.prepare('DELETE FROM crm_tags WHERE id=?').run(tagId); }

module.exports = { PALETTE, all, ensure, forLead, forLeads, add, remove, update, destroy };
