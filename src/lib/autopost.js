// Autoposting of new listings and price drops to Telegram channel, Facebook page, Instagram and LINE OA.
// How it works:
//   1. Every minute the worker looks at listings (no matter where they were changed: CMS, import, MCP).
//      A listing published after autoposting was switched on = "new"; a lower price than last seen = "price drop".
//   2. For every switched-on channel a post is created. Text is written by Claude (Admin → AI key) in the
//      channel's language, or by a simple template when AI is off.
//   3. Mode "approve": posts wait in Admin → Marketing → Autoposting for a click. Mode "auto": sent right away.
const crypto = require('crypto');
const { db, getSettings } = require('../db');
const M = require('./marketing');
const { plain } = require('./seo');

const GRAPH = 'https://graph.facebook.com/v26.0';
const LIMIT = { telegram: 1024, facebook: 5000, instagram: 2200, line: 4900 };

// ---------- texts ----------
function facts(l, lang, event, extra = {}) {
  const S = getSettings();
  return {
    event, ref: l.ref, title: M.titleOf(l, lang), type: M.typeName(l.type, lang), deal: M.isRent(l) ? 'rent' : 'sale',
    area: M.areaName(l, lang), project: l.project_name || undefined, facts: M.factsLine(l, lang), price: M.priceLabel(l, lang, S),
    old_price: extra.old_price ? require('./util').money(extra.old_price, 'THB', S) : undefined,
    view: l.view || undefined, furnished: l.furnished || undefined, ownership: l.ownership || undefined, floor: l.floor || undefined,
    pet_friendly: !!l.pet_friendly, amenities: (() => { try { return JSON.parse(l.amenities || '[]'); } catch { return []; } })(),
    description: plain(M.descrOf(l, lang), 900), company: S.company_name, phone: S.phone, whatsapp: S.whatsapp, line_id: S.line_id,
  };
}

function templateText(l, lang, event, channel, extra = {}) {
  const R = lang === 'ru';
  const f = facts(l, lang, event, extra);
  const head = event === 'price_drop'
    ? (R ? `🔻 Цена снижена: ${f.title}` : `🔻 Price reduced: ${f.title}`)
    : (R ? `🏠 Новый объект: ${f.title}` : `🏠 New listing: ${f.title}`);
  const price = event === 'price_drop' && f.old_price ? `💰 ${f.old_price} → ${f.price}` : `💰 ${f.price}`;
  const lines = [head, '', `📍 ${f.area}, ${R ? 'Паттайя' : 'Pattaya'}${f.project ? ' · ' + f.project : ''}`, `🏷 ${f.facts.split(' · ').slice(0, -1).join(' · ') || f.type}`, price];
  const ex = plain(f.description, channel === 'line' ? 200 : 350);
  if (ex) lines.push('', ex);
  if (channel === 'instagram') lines.push('', R ? `✉️ Пишите в Direct или WhatsApp ${f.phone} · Ref ${f.ref}` : `✉️ DM us or WhatsApp ${f.phone} · Ref ${f.ref}`);
  else lines.push('', `👉 {url}`, `📞 ${f.phone}${f.line_id ? ' · LINE ' + f.line_id : ''}`);
  return lines.join('\n');
}

const SYSTEM = `You write social media posts for a real estate agency in Pattaya, Thailand.
Rules: use only the facts given; never invent prices, distances, views or amenities. Prices stay in Thai baht exactly as given.
Style: friendly, concrete, scannable, 3–6 short lines with a few fitting emoji, no ALL CAPS, no clickbait.
Russian: natural Russian used by Russian-speaking buyers in Thailand ("кондо", "Джомтьен", "Пратамнак", "Паттайя").
Where the link must go, write the placeholder {url} literally (except Instagram, where links are not clickable: invite to DM / WhatsApp and mention the ref instead).
telegram: up to 900 characters. facebook: up to 1200 characters. instagram: up to 1500 characters and finish with 5–10 relevant hashtags. line: up to 400 characters, very short.`;
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['telegram', 'facebook', 'instagram', 'line'],
  properties: { telegram: { type: 'string' }, facebook: { type: 'string' }, instagram: { type: 'string' }, line: { type: 'string' } },
};
async function aiTexts(l, lang, event, extra) {
  const S = getSettings();
  const key = (S.anthropic_api_key || '').trim() || process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const Anthropic = require('@anthropic-ai/sdk');
  const c = new Anthropic({ apiKey: key });
  const what = event === 'price_drop' ? 'The price of this property was reduced — lead with the new price and the saving.' : event === 'manual' ? 'Promote this property.' : 'This property has just been listed.';
  const res = await c.messages.create({
    model: (S.ai_model || '').trim() || 'claude-opus-5-5', max_tokens: 4000, system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: `${what}\nWrite one post per channel in ${lang === 'ru' ? 'Russian' : 'English'}.\nExtra hashtags the agency likes (Instagram): ${M.config().hashtags || '-'}\n\nFacts (JSON):\n${JSON.stringify(facts(l, lang, event, extra), null, 2)}` }],
  });
  if (res.stop_reason !== 'end_turn') return null;
  return JSON.parse(res.content.filter(b => b.type === 'text').map(b => b.text).join(''));
}

async function textsFor(l, lang, event, extra) {
  const c = M.config();
  if (c.use_ai) {
    try { const t = await aiTexts(l, lang, event, extra); if (t) return { ...t, ai: true }; }
    catch (e) { console.error('autopost AI:', e.message); }
  }
  const out = { ai: false };
  for (const ch of M.CHANNELS) out[ch] = templateText(l, lang, event, ch, extra) + (ch === 'instagram' && c.hashtags ? '\n\n' + c.hashtags : '');
  return out;
}

// ---------- create posts ----------
async function createPosts(listingId, event, extra = {}, { only, forceDraft } = {}) {
  const c = M.config();
  const l = M.getListing(listingId);
  if (!l) throw new Error('Listing not found');
  const chans = M.CHANNELS.filter(ch => (only ? only.includes(ch) : c.channels[ch].on));
  if (!chans.length) return [];
  const photos = M.photosOf(l.id, 1).length;
  const ins = db.prepare(`INSERT INTO social_posts (listing_id, event, channel, lang, status, text, ai, old_price, new_price, error) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  if (photos < Math.max(1, c.min_photos)) {
    return chans.map(ch => ins.run(l.id, event, ch, c.channels[ch].lang, 'skipped', null, 0, extra.old_price || null, extra.new_price || null, 'No photos — add photos and post it manually').lastInsertRowid);
  }
  const byLang = {};
  for (const ch of chans) (byLang[c.channels[ch].lang || 'en'] ||= []).push(ch);
  const ids = [];
  for (const [lang, list] of Object.entries(byLang)) {
    const t = await textsFor(l, lang, event, extra);
    for (const ch of list) {
      const status = forceDraft || c.mode !== 'auto' ? 'draft' : 'queued';
      ids.push(ins.run(l.id, event, ch, lang, status, t[ch], t.ai ? 1 : 0, extra.old_price || null, extra.new_price || null, null).lastInsertRowid);
    }
  }
  return ids;
}

// ---------- detect new listings and price drops ----------
function snapshotAll() {
  db.prepare(`INSERT OR REPLACE INTO listing_price_seen (listing_id, price_sale, price_rent, status, seen_at)
    SELECT id, price_sale, price_rent, status, datetime('now') FROM listings`).run();
}
async function scan() {
  const c = M.config();
  if (!c.autopost_on || !M.CHANNELS.some(ch => c.channels[ch].on)) return;
  const since = c.since || new Date().toISOString();
  if (c.on_new) {
    const fresh = db.prepare(`SELECT id FROM listings l WHERE status='published' AND datetime(published_at) >= datetime(?)
      AND NOT EXISTS (SELECT 1 FROM social_posts s WHERE s.listing_id=l.id AND s.event='new') ORDER BY id LIMIT 10`).all(since);
    for (const r of fresh) await createPosts(r.id, 'new').catch(e => console.error('autopost new:', e.message));
  }
  const rows = db.prepare(`SELECT l.id, l.status, l.price_sale, l.price_rent, s.listing_id AS seen, s.price_sale AS old_sale, s.price_rent AS old_rent
    FROM listings l LEFT JOIN listing_price_seen s ON s.listing_id=l.id`).all();
  const upd = db.prepare(`INSERT OR REPLACE INTO listing_price_seen (listing_id, price_sale, price_rent, status, seen_at) VALUES (?,?,?,?,datetime('now'))`);
  const pct = Math.max(0, Number(c.min_drop_pct) || 0) / 100;
  for (const r of rows) {
    if (r.seen && c.on_price_drop && r.status === 'published') {
      const drop = (o, n) => o && n && n < o && (o - n) / o >= pct;
      const ev = drop(r.old_sale, r.price_sale) ? { old_price: r.old_sale, new_price: r.price_sale } : drop(r.old_rent, r.price_rent) ? { old_price: r.old_rent, new_price: r.price_rent } : null;
      if (ev) await createPosts(r.id, 'price_drop', ev).catch(e => console.error('autopost drop:', e.message));
    }
    if (!r.seen || r.old_sale !== r.price_sale || r.old_rent !== r.price_rent) upd.run(r.id, r.price_sale, r.price_rent, r.status);
  }
}

// ---------- senders ----------
class PostError extends Error {}
async function jfetch(url, opts = {}, label = 'API') {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(60000) });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
  if (!r.ok || j.ok === false) throw new PostError(`${label}: ${j.error?.message || j.description || j.message || j.raw || r.statusText}`);
  return j;
}
const withUrl = (text, l, lang, channel) => {
  const url = M.listingUrl(l, lang, M.publicBase(), { source: channel, medium: 'social', campaign: 'autopost' });
  let t = String(text || '');
  if (channel !== 'instagram') t = t.includes('{url}') ? t.replace(/\{url\}/g, url) : t + '\n\n👉 ' + url;
  else t = t.replace(/\s*👉?\s*\{url\}/g, '');
  return t.length > LIMIT[channel] ? t.slice(0, LIMIT[channel] - 1) + '…' : t;
};
function requireHttps(channel) {
  const b = M.publicBase();
  if (!/^https:\/\//.test(b) || /localhost|127\.0\.0\.1/.test(b)) throw new PostError(`${M.CHANNEL_NAME[channel]} downloads photos from your site, so the site must be online on https. Open the admin once from your real domain.`);
  return b;
}
const jpegs = async (l, n, variant) => {
  const { photoJpeg } = require('./media');
  const out = [];
  for (const p of M.photosOf(l.id, n)) { const f = await photoJpeg(p.id, variant).catch(() => null); if (f) out.push({ id: p.id, buf: await require('fs').promises.readFile(f) }); }
  return out;
};

const send = {
  async telegram(post, l) {
    const s = M.secrets(), c = M.config().channels.telegram;
    const token = s.telegram_token || getSettings().telegram_bot_token;
    if (!token || !c.chat_id) throw new PostError('Telegram is not set up: add the bot token and channel');
    const text = withUrl(post.text, l, post.lang, 'telegram');
    const photos = await jpegs(l, Math.min(10, M.config().max_photos || 8));
    const f = new FormData();
    f.append('chat_id', c.chat_id);
    let j;
    if (photos.length > 1) {
      f.append('media', JSON.stringify(photos.map((p, i) => ({ type: 'photo', media: `attach://p${i}`, ...(i === 0 ? { caption: text } : {}) }))));
      photos.forEach((p, i) => f.append(`p${i}`, new Blob([p.buf], { type: 'image/jpeg' }), `p${i}.jpg`));
      j = await jfetch(`https://api.telegram.org/bot${token}/sendMediaGroup`, { method: 'POST', body: f }, 'Telegram');
      j = j.result[0];
    } else if (photos.length === 1) {
      f.append('caption', text); f.append('photo', new Blob([photos[0].buf], { type: 'image/jpeg' }), 'p.jpg');
      j = (await jfetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: f }, 'Telegram')).result;
    } else {
      j = (await jfetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: c.chat_id, text }) }, 'Telegram')).result;
    }
    const uname = j.chat?.username || (String(c.chat_id).startsWith('@') ? String(c.chat_id).slice(1) : '');
    return { id: String(j.message_id), url: uname ? `https://t.me/${uname}/${j.message_id}` : '' };
  },
  async facebook(post, l) {
    const s = M.secrets(), c = M.config().channels.facebook;
    if (!s.fb_page_token || !c.page_id) throw new PostError('Facebook page is not connected');
    const text = withUrl(post.text, l, post.lang, 'facebook');
    const photos = await jpegs(l, Math.min(10, M.config().max_photos || 8));
    const ids = [];
    for (const p of photos) {
      const f = new FormData();
      f.append('published', 'false'); f.append('access_token', s.fb_page_token);
      f.append('source', new Blob([p.buf], { type: 'image/jpeg' }), 'p.jpg');
      ids.push((await jfetch(`${GRAPH}/${c.page_id}/photos`, { method: 'POST', body: f }, 'Facebook')).id);
    }
    const body = { message: text, access_token: s.fb_page_token };
    if (ids.length) body.attached_media = ids.map(id => ({ media_fbid: id }));
    else body.link = M.listingUrl(l, post.lang, M.publicBase());
    const j = await jfetch(`${GRAPH}/${c.page_id}/feed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 'Facebook');
    return { id: j.id, url: `https://www.facebook.com/${j.id}` };
  },
  async instagram(post, l) {
    const s = M.secrets(), c = M.config().channels.instagram;
    if (!s.fb_page_token || !c.ig_user_id) throw new PostError('Instagram is not connected (connect the Facebook page that is linked to your Instagram business account)');
    const base = requireHttps('instagram');
    const token = s.fb_page_token;
    const caption = withUrl(post.text, l, post.lang, 'instagram');
    const photos = M.photosOf(l.id, Math.min(10, M.config().max_photos || 8));
    if (!photos.length) throw new PostError('Instagram needs at least one photo');
    const { photoJpeg } = require('./media');
    for (const p of photos) await photoJpeg(p.id, 'ig'); // warm the cache so Instagram gets the file fast
    const create = params => jfetch(`${GRAPH}/${c.ig_user_id}/media`, { method: 'POST', body: new URLSearchParams({ ...params, access_token: token }) }, 'Instagram');
    let container;
    if (photos.length === 1) container = (await create({ image_url: M.photoJpg(base, photos[0].id, 'ig'), caption })).id;
    else {
      const kids = [];
      for (const p of photos) kids.push((await create({ image_url: M.photoJpg(base, p.id, 'ig'), is_carousel_item: 'true' })).id);
      container = (await create({ media_type: 'CAROUSEL', children: kids.join(','), caption })).id;
    }
    for (let i = 0; i < 15; i++) {
      const st = await jfetch(`${GRAPH}/${container}?fields=status_code&access_token=${encodeURIComponent(token)}`, {}, 'Instagram');
      if (st.status_code === 'FINISHED') break;
      if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new PostError('Instagram could not process the photos (' + st.status_code + ')');
      await new Promise(r => setTimeout(r, 3000));
    }
    const pub = await jfetch(`${GRAPH}/${c.ig_user_id}/media_publish`, { method: 'POST', body: new URLSearchParams({ creation_id: container, access_token: token }) }, 'Instagram');
    let url = '';
    try { url = (await jfetch(`${GRAPH}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(token)}`)).permalink || ''; } catch {}
    return { id: pub.id, url };
  },
  async line(post, l) {
    const s = M.secrets();
    if (!s.line_token) throw new PostError('LINE is not set up: add the channel access token');
    const base = requireHttps('line');
    const text = withUrl(post.text, l, post.lang, 'line');
    const ph = M.photosOf(l.id, 1)[0];
    const messages = [];
    if (ph) {
      const { photoJpeg } = require('./media');
      await photoJpeg(ph.id); await photoJpeg(ph.id, 'thumb');
      messages.push({ type: 'image', originalContentUrl: M.photoJpg(base, ph.id), previewImageUrl: M.photoJpg(base, ph.id, 'thumb') });
    }
    messages.push({ type: 'text', text });
    await jfetch('https://api.line.me/v2/bot/message/broadcast', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.line_token, 'X-Line-Retry-Key': crypto.randomUUID() },
      body: JSON.stringify({ messages }),
    }, 'LINE');
    return { id: 'broadcast', url: '' };
  },
};

async function sendPost(id) {
  const post = db.prepare('SELECT * FROM social_posts WHERE id=?').get(id);
  if (!post || !['queued', 'draft', 'error'].includes(post.status)) return post;
  const l = M.getListing(post.listing_id);
  db.prepare(`UPDATE social_posts SET status='sending', tries=tries+1 WHERE id=?`).run(id);
  try {
    if (!l) throw new PostError('Listing was deleted');
    const r = await send[post.channel](post, l);
    db.prepare(`UPDATE social_posts SET status='sent', external_id=?, external_url=?, error=NULL, sent_at=datetime('now') WHERE id=?`).run(r.id || null, r.url || null, id);
  } catch (e) {
    if (!(e instanceof PostError)) console.error('autopost send:', e);
    db.prepare(`UPDATE social_posts SET status='error', error=? WHERE id=?`).run(String(e.message || e).slice(0, 500), id);
  }
  const after = db.prepare('SELECT * FROM social_posts WHERE id=?').get(id);
  try { require('./tg-notify').autopost(after, after.status === 'sent'); } catch {}
  return after;
}

// ---------- connection tests ----------
async function test(channel) {
  const s = M.secrets(), c = M.config().channels;
  if (channel === 'telegram') {
    const token = s.telegram_token || getSettings().telegram_bot_token;
    if (!token) throw new PostError('Add the bot token first');
    const me = (await jfetch(`https://api.telegram.org/bot${token}/getMe`, {}, 'Telegram')).result;
    if (!c.telegram.chat_id) return `Bot @${me.username} works. Now add the channel.`;
    const chat = (await jfetch(`https://api.telegram.org/bot${token}/getChat?chat_id=${encodeURIComponent(c.telegram.chat_id)}`, {}, 'Telegram')).result;
    const admin = (await jfetch(`https://api.telegram.org/bot${token}/getChatMember?chat_id=${encodeURIComponent(c.telegram.chat_id)}&user_id=${me.id}`, {}, 'Telegram')).result;
    if (!['administrator', 'creator'].includes(admin.status)) throw new PostError(`Bot @${me.username} is not an admin of “${chat.title}”. Add it as an administrator with the right to post.`);
    return `✅ Bot @${me.username} can post to “${chat.title}”.`;
  }
  if (channel === 'facebook' || channel === 'instagram') {
    if (!s.fb_page_token) throw new PostError('Connect the Facebook page first');
    const p = await jfetch(`${GRAPH}/me?fields=name,instagram_business_account{username}&access_token=${encodeURIComponent(s.fb_page_token)}`, {}, 'Facebook');
    if (channel === 'instagram') {
      if (!p.instagram_business_account) throw new PostError(`Page “${p.name}” has no linked Instagram business account`);
      return `✅ Instagram @${p.instagram_business_account.username} is connected through the page “${p.name}”.`;
    }
    return `✅ Facebook page “${p.name}” is connected.`;
  }
  if (channel === 'line') {
    if (!s.line_token) throw new PostError('Add the channel access token first');
    const b = await jfetch('https://api.line.me/v2/bot/info', { headers: { Authorization: 'Bearer ' + s.line_token } }, 'LINE');
    let q = '';
    try {
      const quota = await jfetch('https://api.line.me/v2/bot/message/quota', { headers: { Authorization: 'Bearer ' + s.line_token } });
      const used = await jfetch('https://api.line.me/v2/bot/message/quota/consumption', { headers: { Authorization: 'Bearer ' + s.line_token } });
      if (quota.type === 'limited') q = ` Messages this month: ${used.totalUsage} of ${quota.value}.`;
    } catch {}
    return `✅ LINE OA “${b.displayName}” (${b.basicId}) is connected.${q}`;
  }
  throw new PostError('Unknown channel');
}

// Facebook pages (with Instagram accounts) for a user token from "Connect with Facebook"
async function metaPages(userToken) {
  const j = await jfetch(`${GRAPH}/me/accounts?fields=name,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(userToken)}`, {}, 'Facebook');
  return (j.data || []).map(p => ({ id: p.id, name: p.name, token: p.access_token, ig: p.instagram_business_account || null }));
}

// ---------- worker ----------
let busy = false, timer = null;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    db.prepare(`UPDATE social_posts SET status='queued' WHERE status='sending' AND sent_at IS NULL AND created_at < datetime('now','-30 minutes')`).run();
    await scan();
    const q = db.prepare(`SELECT id FROM social_posts WHERE status='queued' ORDER BY id LIMIT 4`).all();
    for (const r of q) await sendPost(r.id);
  } catch (e) { console.error('autopost tick:', e); }
  finally { busy = false; }
}
function start() {
  if (timer || process.env.AUTOPOST === '0') return;
  timer = setInterval(tick, 60 * 1000);
  timer.unref();
  setTimeout(tick, 15000).unref();
}

module.exports = { start, tick, scan, snapshotAll, createPosts, sendPost, test, metaPages, templateText, PostError };
