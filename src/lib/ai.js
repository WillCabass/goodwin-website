// AI helpers for the CMS (Claude API): SEO meta, SEO texts, EN↔RU translation.
// Key: Admin → AI → AI buttons (or env ANTHROPIC_API_KEY).
// Results are returned to the form for review — nothing is saved without the editor pressing Save.
const Anthropic = require('@anthropic-ai/sdk');
const { getSettings } = require('../db');

const DEFAULT_MODEL = 'claude-opus-5-5';
const LANG_NAME = { en: 'English', ru: 'Russian', th: 'Thai' };

function client(settings = getSettings()) {
  const apiKey = (settings.anthropic_api_key || '').trim() || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw Object.assign(new Error('AI is not set up: add a Claude API key in Admin → AI'), { status: 400 });
  return new Anthropic({ apiKey });
}
const enabled = (settings = getSettings()) => !!((settings.anthropic_api_key || '').trim() || process.env.ANTHROPIC_API_KEY);

const SYSTEM = `You are a senior SEO copywriter for Goodwin Properties, a real estate agency in Pattaya, Thailand (since 2014; team speaks English, Russian and Thai).
Write for buyers and renters searching on Google and Yandex. Be accurate: use only facts given in the input, never invent prices, sizes, distances or amenities.
Meta title: up to 60 characters, main keyword first (property type + area + key feature), no brand name, no ALL CAPS, no emoji.
Meta description: 140–160 characters, concrete facts and a soft call to action.
H1: natural, may be longer than the title, must differ from it a little.
Russian: natural Russian used by Russian-speaking buyers in Thailand ("кондо", "Джомтьен", "Пратамнак", "Паттайя", "вид на море"); prices stay in THB (฿).`;

async function ask(prompt, schema, { maxTokens = 4000 } = {}) {
  const settings = getSettings();
  const c = client(settings);
  const res = await c.messages.create({
    model: (settings.ai_model || '').trim() || DEFAULT_MODEL,
    max_tokens: maxTokens,
    system: SYSTEM,
    output_config: { effort: settings.ai_effort || 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  });
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('The model declined this request'), { status: 422 });
  if (res.stop_reason === 'max_tokens') throw Object.assign(new Error('Answer was cut off — try a shorter input'), { status: 422 });
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return JSON.parse(text);
}

const META_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title', 'description', 'h1'],
  properties: { title: { type: 'string' }, description: { type: 'string' }, h1: { type: 'string' } },
};
const PAGE_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title', 'description', 'h1', 'intro', 'text_html'],
  properties: { title: { type: 'string' }, description: { type: 'string' }, h1: { type: 'string' }, intro: { type: 'string' }, text_html: { type: 'string' } },
};
const TRANSLATE_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title', 'description'],
  properties: { title: { type: 'string' }, description: { type: 'string' } },
};

// facts: plain object describing the object (listing / project); lang: en | ru
function seoMeta(facts, lang) {
  return ask(`Write SEO meta for this ${facts.kind || 'page'} in ${LANG_NAME[lang]}.\n\nFacts (JSON):\n${JSON.stringify(facts, null, 2)}`, META_SCHEMA);
}

// page: { url, lang, current: {title, description, h1}, context } → title, description, h1, intro, text_html
function seoPage(page) {
  return ask(`Write SEO content in ${LANG_NAME[page.lang]} for the page ${page.url}.
Return: title, meta description, H1, a 1–2 sentence intro shown under the H1, and an SEO text (text_html) of 250–400 words in simple HTML (<h2>, <p>, <ul><li>; no <h1>, no inline styles, no links), useful for a buyer: what the area/category offers, price levels only if given, who it suits, practical tips for foreigners (ownership quota, leasehold, transfer fees in general terms).

Page context (JSON):
${JSON.stringify({ current: page.current, ...page.context }, null, 2)}`, PAGE_SCHEMA, { maxTokens: 8000 });
}

function translate({ title, description }, from, to) {
  return ask(`Translate this real estate listing from ${LANG_NAME[from]} to ${LANG_NAME[to]}. Keep the meaning, facts, numbers, line breaks and paragraph structure; make it read naturally for buyers, not word-for-word. Keep project and place names in their usual ${LANG_NAME[to]} spelling.

Title:
${title || ''}

Description:
${description || ''}`, TRANSLATE_SCHEMA, { maxTokens: 12000 });
}

// Full listing texts in English, Russian and Thai at once.
// facts: listing data (+ agent's rough notes); returns title_xx + description_xx for en/ru/th.
const DESCRIBE_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title_en', 'description_en', 'title_ru', 'description_ru', 'title_th', 'description_th'],
  properties: Object.fromEntries(['en', 'ru', 'th'].flatMap(l => [['title_' + l, { type: 'string' }], ['description_' + l, { type: 'string' }]])),
};
function describeListing(facts) {
  return ask(`Write the listing title and description for this property in English, Russian and Thai.
Title: up to 70 characters — property type + key feature + area (e.g. "2-bedroom sea-view condo in Wongamat"), unique, no price, no emoji, no ALL CAPS.
Description: 120–250 words, plain text with short paragraphs separated by a blank line, then a short list of key facts as lines starting with "• ". Start with the strongest selling point; cover layout, view, building/project facilities, location and who it suits (living, holiday home, rental investment). Mention ownership type for sales and the minimum contract only if given. End with a one-line invitation to arrange a viewing. Use ONLY the facts below (the agent's notes and the current text count as facts); if something is unknown, leave it out.
Each language must read as native copy, not a literal translation. Thai: polite, natural Thai used on Thai property portals; keep project names in their usual Latin spelling; use "฿" for prices.

Facts (JSON):
${JSON.stringify(facts, null, 2)}`, DESCRIBE_SCHEMA, { maxTokens: 16000 });
}

// Draft reply to a lead. ctx: { lead, listing?, similar[], agent, company, channel, tone }
const REPLY_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['lang', 'subject', 'text', 'suggested_refs'],
  properties: { lang: { type: 'string' }, subject: { type: 'string' }, text: { type: 'string' }, suggested_refs: { type: 'array', items: { type: 'string' } } },
};
function leadReply(ctx) {
  return ask(`Draft the first reply from a real estate agent to this enquiry. The agent will read and edit it before sending.
Channel: ${ctx.channel}. ${ctx.channel === 'email' ? 'Write a short email with a subject line.' : 'Write a messenger message: short (60–120 words), friendly, no subject (return an empty subject), at most 2 emoji, line breaks between thoughts.'}
Tone: ${ctx.tone || 'friendly and professional'}.
Language: reply in the language the client wrote in (lang field or message); if unknown, use English. Return its code in "lang" (en, ru, th…).
Content: greet by first name if known; thank them; answer exactly what they asked using ONLY the facts given; if a listing is attached and it is sold/rented/reserved, say so gently and offer the similar options; offer 1–3 of the similar listings that best fit (title, price, link) and return their refs in suggested_refs; ask 1–2 qualifying questions (budget, dates, number of bedrooms, purpose — only what is still unknown); propose a viewing or a call. Sign with the agent's name and company. Never invent facts, prices or availability.

Data (JSON):
${JSON.stringify(ctx, null, 2)}`, REPLY_SCHEMA, { maxTokens: 6000 });
}

module.exports = { enabled, seoMeta, seoPage, translate, describeListing, leadReply, DEFAULT_MODEL };
