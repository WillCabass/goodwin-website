// Telegram notification about a new lead (Admin → Settings → Forms & leads).
// Webhooks and Kommo are handled by the CRM (src/lib/crm.js, Admin → CRM → Integrations).
const { getSettings, db } = require('../db');

async function forwardLead(lead) {
  const s = getSettings();
  const results = [];
  const src = db.prepare('SELECT source_label FROM leads WHERE id=?').get(lead.id);
  const listing = lead.listing_id ? db.prepare('SELECT ref, title_en, price_sale, price_rent FROM listings WHERE id=?').get(lead.listing_id) : null;

  if (s.telegram_bot_token && s.telegram_chat_id) {
    const lines = [
      `🏠 New lead (${lead.kind})`,
      lead.name && `👤 ${lead.name}`,
      lead.phone && `📞 ${lead.phone}`,
      lead.email && `✉️ ${lead.email}`,
      listing && `🔑 ${listing.ref} — ${listing.title_en}`,
      lead.message && `💬 ${lead.message}`,
      `📊 ${[src?.source_label, lead.utm_campaign, lead.utm_term].filter(Boolean).join(' · ') || 'direct'}${lead.gclid ? ' (gclid)' : ''}`,
      lead.page_url && `🔗 ${lead.page_url}`,
    ].filter(Boolean).join('\n');
    try {
      const r = await fetch(`https://api.telegram.org/bot${s.telegram_bot_token}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: s.telegram_chat_id, text: lines, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000),
      });
      results.push('telegram:' + r.status);
    } catch (e) { results.push('telegram:error'); }
  }

  try { results.push(...await require('./integrations').notifyChats(lead)); } catch {} // Slack / Google Chat / Discord (Admin → Integrations)

  if (results.length) db.prepare("UPDATE leads SET forwarded=trim(COALESCE(forwarded,'') || ',' || ?, ',') WHERE id=?").run(results.join(','), lead.id);
  return results;
}

module.exports = { forwardLead };
