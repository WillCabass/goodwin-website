// New-lead notification. Telegram chats and their events are set in Admin → CRM → Telegram
// (src/lib/tg-notify.js). Webhooks and Kommo are handled by the CRM (src/lib/crm.js).
const { db } = require('../db');

async function forwardLead(lead) {
  const results = [];
  try {
    const n = await require('./tg-notify').leadNew(lead.id);
    if (n) results.push('telegram:' + n);
  } catch (e) { results.push('telegram:error'); }
  try { results.push(...await require('./integrations').notifyChats(lead)); } catch {} // Slack / Teams / Google Chat / Discord / WeCom / Feishu / DingTalk (Admin → Integrations)
  if (results.length) db.prepare("UPDATE leads SET forwarded=trim(COALESCE(forwarded,'') || ',' || ?, ',') WHERE id=?").run(results.join(','), lead.id);
  return results;
}

module.exports = { forwardLead };
