// AI helpers for the CMS (Claude API): SEO meta, SEO texts, EN↔RU translation.
// Key: Admin → SEO → Settings → "Claude API key" (or env ANTHROPIC_API_KEY).
// Results are returned to the form for review — nothing is saved without the editor pressing Save.
const Anthropic = require('@anthropic-ai/sdk');
const { getSettings } = require('../db');

const DEFAULT_MODEL = 'claude-opus-5-5';
const LANG_NAME = { en: 'English', ru: 'Russian' };

function client(settings = getSettings()) {
  const apiKey = (settings.anthropic_api_key || '').trim() || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw Object.assign(new Error('AI is not set up: add a Claude API key in Admin → SEO → Settings'), { status: 400 });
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

module.exports = { enabled, seoMeta, seoPage, translate, DEFAULT_MODEL };
