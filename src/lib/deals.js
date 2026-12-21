// Deals: what happens after the client says "yes" — reservation, deposit, contract, transfer, commission paid.
// Stored on the lead (one lead = one deal). CRM → Deals shows the pipeline with totals.
const { db, getSettings } = require('../db');

function addColumn(table, col, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
for (const [c, t] of Object.entries({
  deal_stage: 'TEXT', deal_deposit: 'INTEGER', deal_commission: 'INTEGER', deal_commission_pct: 'REAL',
  deal_contract_at: 'TEXT', deal_transfer_at: 'TEXT', deal_paid_at: 'TEXT', deal_note: 'TEXT', deal_updated_at: 'TEXT',
})) addColumn('leads', c, t);
db.exec('CREATE INDEX IF NOT EXISTS ix_leads_deal_stage ON leads(deal_stage)');

const STAGES = [
  { key: 'reservation', label: 'Reserved', hint: 'Client chose the unit, booking fee or verbal yes' },
  { key: 'deposit', label: 'Deposit paid', hint: 'Deposit received by the owner or developer' },
  { key: 'contract', label: 'Contract signed', hint: 'Sale or lease agreement signed' },
  { key: 'transfer', label: 'Transfer / move-in', hint: 'Ownership transfer at the Land Office or keys handed over' },
  { key: 'paid', label: 'Commission paid', hint: 'Agency received its commission — deal closed' },
  { key: 'fell', label: 'Fell through', hint: 'Deal cancelled after reservation' },
];
const LABEL = Object.fromEntries(STAGES.map(s => [s.key, s.label]));

const num = v => { const n = Math.round(Number(String(v ?? '').replace(/[^\d.]/g, ''))); return n > 0 ? n : null; };
const day = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
const defaultPct = () => Number(getSettings().dash_commission_pct) || 3;

// commission: the typed amount, else value × % (the lead's own % or the dashboard default)
function commission(l) {
  if (l.deal_commission) return l.deal_commission;
  if (!l.deal_value) return null;
  return Math.round(l.deal_value * (l.deal_commission_pct || defaultPct()) / 100);
}

function save(leadId, b, actor) {
  const crm = require('./crm');
  const before = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!before) return null;
  const stage = STAGES.some(s => s.key === b.deal_stage) ? b.deal_stage : null;
  const v = {
    deal_stage: stage, deal_deposit: num(b.deal_deposit), deal_commission: num(b.deal_commission),
    deal_commission_pct: Number(b.deal_commission_pct) > 0 ? Math.min(100, Number(b.deal_commission_pct)) : null,
    deal_contract_at: day(b.deal_contract_at), deal_transfer_at: day(b.deal_transfer_at), deal_paid_at: day(b.deal_paid_at),
    deal_note: String(b.deal_note || '').trim().slice(0, 1000) || null,
  };
  if (stage === 'paid' && !v.deal_paid_at) v.deal_paid_at = new Date().toISOString().slice(0, 10);
  db.prepare(`UPDATE leads SET deal_stage=@deal_stage, deal_deposit=@deal_deposit, deal_commission=@deal_commission, deal_commission_pct=@deal_commission_pct,
    deal_contract_at=@deal_contract_at, deal_transfer_at=@deal_transfer_at, deal_paid_at=@deal_paid_at, deal_note=@deal_note,
    deal_updated_at=datetime('now'), updated_at=datetime('now') WHERE id=@id`).run({ ...v, id: leadId });
  if (b.deal_value !== undefined) crm.update(leadId, { deal_value: b.deal_value }, actor);
  if (stage !== before.deal_stage) {
    crm.logEvent(leadId, 'status', stage ? `Deal: ${LABEL[stage]}` : 'Deal stage cleared', actor);
    // a signed contract or paid commission means the lead is won; "fell through" after a reservation = lost
    const cur = db.prepare('SELECT status FROM leads WHERE id=?').get(leadId).status;
    if (['contract', 'transfer', 'paid'].includes(stage) && cur !== 'won') crm.update(leadId, { status: 'won' }, actor);
    if (stage === 'fell' && cur !== 'lost') crm.update(leadId, { status: 'lost', lost_reason: 'other' }, actor);
  }
  return db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
}

// pipeline for CRM → Deals; own = user id when the user sees only own leads
function board({ own, agent, year } = {}) {
  const where = ['ld.deal_stage IS NOT NULL'], p = {};
  if (own) { where.push('ld.assigned_to=@own'); p.own = own; }
  else if (agent) { where.push('ld.assigned_to=@agent'); p.agent = agent; }
  if (year) { where.push(`strftime('%Y', COALESCE(ld.deal_paid_at, ld.deal_updated_at, ld.created_at))=@year`); p.year = String(year); }
  const rows = db.prepare(`SELECT ld.*, l.ref, l.title_en, u.name AS agent FROM leads ld
    LEFT JOIN listings l ON l.id=ld.listing_id LEFT JOIN users u ON u.id=ld.assigned_to
    WHERE ${where.join(' AND ')} ORDER BY COALESCE(ld.deal_updated_at, ld.created_at) DESC LIMIT 1000`).all(p);
  for (const r of rows) r.commission = commission(r);
  const cols = STAGES.map(s => {
    const items = rows.filter(r => r.deal_stage === s.key);
    return { ...s, items, value: items.reduce((n, r) => n + (r.deal_value || 0), 0), commission: items.reduce((n, r) => n + (r.commission || 0), 0) };
  });
  const open = cols.filter(c => !['paid', 'fell'].includes(c.key));
  const totals = {
    open: open.reduce((n, c) => n + c.items.length, 0),
    pipeline: open.reduce((n, c) => n + c.commission, 0),
    paid: cols.find(c => c.key === 'paid').commission,
    paidN: cols.find(c => c.key === 'paid').items.length,
    fell: cols.find(c => c.key === 'fell').items.length,
  };
  return { cols, totals };
}

module.exports = { STAGES, LABEL, save, board, commission, defaultPct };
