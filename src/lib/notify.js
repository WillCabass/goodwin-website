// Lead forwarding: Kommo (amoCRM) incoming webhook / any webhook URL, and Telegram bot.
// All channels are optional and configured in Admin → Settings.
const { getSettings, db } = require('../db');

async function forwardLead(lead) {
  const s = getSettings();
  const results = [];
  const listing = lead.listing_id ? db.prepare('SELECT ref, title_en, price_sale, price_rent FROM listings WHERE id=?').get(lead.listing_id) : null;

  const payload = {
    source: 'website',
    kind: lead.kind,
    name: lead.name, phone: lead.phone, email: lead.email, messenger: lead.messenger,
    message: lead.message,
    listing_ref: listing?.ref || null, listing_title: listing?.title_en || null,
    price: listing?.price_sale || listing?.price_rent || null,
    page_url: lead.page_url, lang: lead.lang,
    utm_source: lead.utm_source, utm_medium: lead.utm_medium, utm_campaign: lead.utm_campaign,
    utm_term: lead.utm_term, utm_content: lead.utm_content,
    gclid: lead.gclid, fbclid: lead.fbclid, referrer: lead.referrer,
    created_at: new Date().toISOString(),
  };

  if (s.kommo_webhook) {
    try {
      const r = await fetch(s.kommo_webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
      results.push('webhook:' + r.status);
    } catch (e) { results.push('webhook:error'); }
  }

  if (s.telegram_bot_token && s.telegram_chat_id) {
    const lines = [
      `🏠 New lead (${lead.kind})`,
      lead.name && `👤 ${lead.name}`,
      lead.phone && `📞 ${lead.phone}`,
      lead.email && `✉️ ${lead.email}`,
      listing && `🔑 ${listing.ref} — ${listing.title_en}`,
      lead.message && `💬 ${lead.message}`,
      (lead.utm_source || lead.gclid) && `📊 ${[lead.utm_source, lead.utm_medium, lead.utm_campaign].filter(Boolean).join(' / ')}${lead.gclid ? ' (gclid)' : ''}`,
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

  if (results.length) db.prepare('UPDATE leads SET forwarded=? WHERE id=?').run(results.join(','), lead.id);
  return results;
}

module.exports = { forwardLead };
