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

const SYSTEM = `You are a senior SEO copywriter for {company}, a real estate agency in Pattaya, Thailand.
Write for buyers and renters searching on Google and Yandex. Be accurate: use only facts given in the input, never invent prices, sizes, distances or amenities.
Meta title: up to 60 characters, main keyword first (property type + area + key feature), no brand name, no ALL CAPS, no emoji.
Meta description: 140–160 characters, concrete facts and a soft call to action.
H1: natural, may be longer than the title, must differ from it a little.
Russian: natural Russian used by Russian-speaking buyers in Thailand ("кондо", "Джомтьен", "Пратамнак", "Паттайя", "вид на море"); prices stay in THB (฿).`;

async function ask(prompt, schema, { maxTokens = 4000, images = [], system = null } = {}) {
  const settings = getSettings();
  const c = client(settings);
  const res = await c.messages.create({
    model: (settings.ai_model || '').trim() || DEFAULT_MODEL,
    max_tokens: maxTokens,
    system: system || SYSTEM.replace('{company}', settings.company_name || 'the agency'),
    output_config: { effort: settings.ai_effort || 'low', format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: images.length
      ? [...images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.media_type, data: i.data } })), { type: 'text', text: prompt }]
      : prompt }],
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

// One-button autofill for a (new) listing: from a title, pasted text (owner's message, portal ad, notes),
// the fields already filled and up to 4 photos → parameters, texts EN/RU/TH and SEO meta.
// opts: { types, views, furnished, ownership, amenities, areas, projects } — allowed values (keys / names).
function autofillListing(input, opts, images = []) {
  const nul = t => ({ anyOf: [t, { type: 'null' }] });
  const en = list => nul({ type: 'string', enum: list });
  const num = nul({ type: 'number' });
  const str = { type: 'string' };
  const props = {
    deal: en(['sale', 'rent', 'both']), type: en(opts.types), bedrooms: num, bathrooms: num, area_sqm: num, land_sqm: num, floor: num, floors_total: num,
    view: en(opts.views), furnished: en(opts.furnished), ownership: en(opts.ownership), pet_friendly: nul({ type: 'boolean' }),
    price_sale: num, price_rent: num,
    amenities: { type: 'array', items: { type: 'string', enum: opts.amenities } },
    area: en(opts.areas), project: nul(str),
    title_en: str, description_en: str, title_ru: str, description_ru: str, title_th: str, description_th: str,
    meta_title_en: str, meta_description_en: str, meta_title_ru: str, meta_description_ru: str, h1_en: str, h1_ru: str,
    missing: { type: 'array', items: str },
  };
  const schema = { type: 'object', additionalProperties: false, required: Object.keys(props), properties: props };
  return ask(`An agent is adding a new listing to the CMS. Fill in every field you can from the input below${images.length ? ' and the attached photos' : ''}.

Rules for parameters:
- Use null when a value is not stated or clearly visible. Never guess numbers (price, size, floor, bedrooms) — only take them from the text or the filled fields.
- Prices are in Thai baht: "4.5M" = 4500000, "25k/month" rent = 25000. price_sale for sale, price_rent = monthly rent.
- From photos you may take only what is clearly visible: view (sea/city/pool/garden/mountain), furnished or not, and amenities such as a pool, gym, private pool, jacuzzi, balcony, garden. Don't take numbers from photos.
- type, view, furnished, ownership, amenities, area: only the allowed values. "area" is the district the listing is in (Jomtien, Wongamat, Pratumnak…) — pick the closest allowed name, or null.
- project: the condo/village project name exactly as written in the input (e.g. "Riviera Jomtien"), or null.
- Values already in "filled_fields" are correct: keep them unless the text clearly says otherwise.
- "missing": short English list of the most useful facts that are still unknown (e.g. "price", "size", "floor"), max 5.

Texts (use ONLY the facts above, never invent):
- title_xx: up to 70 characters — type + key feature + area, e.g. "2-bedroom sea-view condo in Wongamat"; no price, no emoji, no ALL CAPS.
- description_xx: 120–250 words, plain text with short paragraphs separated by a blank line, then key facts as lines starting with "• ". End with a one-line invitation to arrange a viewing. If very few facts are known, write a shorter text rather than inventing.
- English, Russian and Thai each must read as native copy. Thai: natural Thai used on Thai property portals; keep project names in Latin; "฿" for prices.
- meta_title_xx (≤ 60 chars), meta_description_xx (140–160 chars), h1_xx — for en and ru.

Input (JSON):
${JSON.stringify(input, null, 2)}`, schema, { maxTokens: 16000, images });
}


// Interface strings of the CMS / site → another language (Admin → Settings → Languages → "Translate the rest with AI").
// list: English strings, returns translations in the same order.
function translateUi(list, lang) {
  const schema = { type: 'object', additionalProperties: false, required: ['t'], properties: { t: { type: 'array', items: { type: 'string' } } } };
  return ask(`Translate these interface strings of a real estate website and its admin panel (CMS) from English to ${LANG_NAME[lang] || lang}.
Rules: return exactly ${list.length} strings in "t", in the same order. Short, natural UI wording used in modern apps (buttons are verbs, labels are nouns). Keep emoji, arrows (→ ←), symbols (฿ % m² ·), placeholders in {braces}, numbers, brand and product names (Goodwin, WhatsApp, LINE, Telegram, Google, Meta, Canva, Kommo, Claude, SEO, CRM, UTM, URL, JSON) unchanged. A string that starts or ends with a space, comma or dash is a fragment of a sentence: keep that punctuation. If a string is a code, a URL or a proper name, return it unchanged.${lang === 'th' ? ' Thai: polite neutral Thai used in Thai apps and property portals; no ครับ/ค่ะ in labels.' : ''}${lang === 'ru' ? ' Russian: «объект» for listing, «заявка» for lead, «Сохранить» for Save.' : ''}

Strings (JSON):
${JSON.stringify(list)}`, schema, { maxTokens: 16000 }).then(r => {
    if (!Array.isArray(r.t) || r.t.length !== list.length) throw Object.assign(new Error('AI returned a different number of strings'), { status: 422 });
    return r.t;
  });
}

// Listing / project texts from one language into several at once (form suggestions, "press OK to accept").
// fields: { title, description, meta_title, meta_description, h1 } (any subset, non-empty); to: ['ru', 'th']
function translateFields(fields, from, to, kind = 'listing') {
  const keys = Object.keys(fields).filter(k => String(fields[k] || '').trim());
  const one = { type: 'object', additionalProperties: false, required: keys, properties: Object.fromEntries(keys.map(k => [k, { type: 'string' }])) };
  const schema = { type: 'object', additionalProperties: false, required: to, properties: Object.fromEntries(to.map(l => [l, one])) };
  return ask(`Translate this real estate ${kind === 'project' ? 'project' : 'listing'} from ${LANG_NAME[from]} into ${to.map(l => LANG_NAME[l]).join(' and ')}.
Keep the meaning, facts, numbers, prices (฿), line breaks, bullet lines ("• ") and paragraph structure; make it read naturally for local buyers, not word-for-word. Keep project and building names in their usual spelling (Latin for Thai). meta_title stays under 60 characters, meta_description 140–160 characters. Thai: natural Thai used on Thai property portals. Russian: natural Russian used by Russian-speaking buyers in Thailand ("кондо", "Джомтьен", "Паттайя").

Source (JSON):
${JSON.stringify(Object.fromEntries(keys.map(k => [k, fields[k]])), null, 2)}`, schema, { maxTokens: 16000 });
}

module.exports = { ask, enabled, seoMeta, seoPage, translate, translateUi, translateFields, describeListing, autofillListing, leadReply, DEFAULT_MODEL };
