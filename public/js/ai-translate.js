// Listing / project form: AI translation of the English texts into the other language tabs (Русский, ไทย).
// Empty fields of a tab are filled with the AI translation as soon as the tab is opened (prefetched while you type),
// highlighted, with a bar "AI translation — OK / ↻ / ✕". OK accepts; ✕ puts back what was there before.
// Nothing is saved until the form's Save. Endpoint: POST /admin/ai-translate (src/routes/admin-languages.js).
(function () {
  const form = document.querySelector('form[data-tr-form]');
  if (!form) return;
  const kind = form.dataset.trForm, aiOn = form.dataset.ai === '1';
  const LANGS = ['ru', 'th'];
  const EN = kind === 'project'
    ? { description: 'description_en', meta_title: 'meta_title_en', meta_description: 'meta_description_en', h1: 'h1_en' }
    : { title: 'title_en', description: 'description_en', meta_title: 'meta_title', meta_description: 'meta_description', h1: 'h1_en' };
  const tgt = (k, x) => (k === 'h1' ? 'h1_' + x : k + '_' + x);
  const el = name => form.querySelector(`[name="${name}"]`);
  const val = name => (el(name) ? el(name).value.trim() : '');
  const srcFields = () => { const o = {}; for (const [k, n] of Object.entries(EN)) if (val(n)) o[k] = val(n); return o; };
  const srcKey = () => JSON.stringify(srcFields());
  const keysFor = (x, all) => Object.keys(srcFields()).filter(k => el(tgt(k, x)) && (all || !val(tgt(k, x))));

  const state = {}; // x → { sugg, key, pending, undo: {name: oldValue} }
  for (const x of LANGS) state[x] = {};
  let inflight = null;

  function setDot(x) {
    const d = form.querySelector(`[data-tr-dot="${x}"]`); if (!d) return;
    const s = state[x];
    const main = kind === 'project' ? ['description'] : ['title', 'description'];
    const filled = main.every(k => !el(tgt(k, x)) || val(tgt(k, x)));
    d.className = 'tr-dot ' + (s.pending ? 'ai' : filled ? 'ok' : val(EN.description) || val(EN.title || '') ? 'todo' : '');
    d.title = s.pending ? UT('AI translation waiting for your OK') : filled ? UT('Translated') : UT('Not translated yet');
  }
  function bar(x, mode, msg) {
    const b = form.querySelector(`[data-tr-bar="${x}"]`); if (!b) return;
    b.hidden = mode === 'hide';
    b.classList.toggle('busy', mode === 'busy');
    b.classList.toggle('err', mode === 'err');
    // texts come from hidden spans in the template, so they are in the CMS language
    const S = k => (b.querySelector(`[data-tr-s="${k}"]`) || {}).textContent || '';
    if (!b._title) b._title = b.querySelector('[data-tr-msg]').textContent;
    b.querySelector('[data-tr-msg]').textContent = msg || (mode === 'busy' ? S('busy') : b._title);
    b.querySelector('[data-tr-sub]').textContent = mode === 'busy' ? S('busy2') : mode === 'err' ? S('err2') : S('ok2');
    for (const btn of b.querySelectorAll('button')) btn.hidden = mode === 'busy' || (mode === 'err' && !btn.hasAttribute('data-tr-again'));
  }

  async function fetchSugg(langs, all) {
    const fields = srcFields();
    if (!fields.title && !fields.description) throw new Error(UT('Write the English text first'));
    const r = await fetch('/admin/ai-translate', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ from: 'en', to: langs, fields, kind }) });
    const j = await r.json().catch(() => ({ ok: false, error: UT('Server error') }));
    if (!j.ok) throw new Error(j.error || UT('AI error'));
    const key = srcKey();
    for (const x of langs) state[x].sugg = { data: j.translations[x] || {}, key };
    return j;
  }
  // Prefetch for all tabs that have empty fields, so opening a tab is instant
  function prefetch() {
    if (!aiOn || inflight) return;
    const langs = LANGS.filter(x => keysFor(x).length && !(state[x].sugg && state[x].sugg.key === srcKey()));
    if (!langs.length) return;
    inflight = fetchSugg(langs).catch(() => {}).finally(() => { inflight = null; });
  }

  function apply(x, all) {
    const s = state[x], data = (s.sugg && s.sugg.data) || {};
    const keys = keysFor(x, all).filter(k => data[k]);
    if (!keys.length) return false;
    s.undo = s.undo || {};
    for (const k of keys) {
      const f = el(tgt(k, x));
      if (!(tgt(k, x) in s.undo)) s.undo[tgt(k, x)] = f.value;
      f.value = data[k];
      f.classList.add('ai-filled');
      f.dispatchEvent(new Event('input', { bubbles: true }));
    }
    s.pending = true;
    bar(x, 'show');
    setDot(x);
    return true;
  }
  async function ensure(x, all) {
    if (!aiOn) return;
    if (!keysFor(x, all).length) return;
    const s = state[x];
    if (s.sugg && s.sugg.key === srcKey() && !all) { apply(x); return; }
    bar(x, 'busy');
    try {
      if (inflight && !all) await inflight;
      if (!(s.sugg && s.sugg.key === srcKey()) || all) await fetchSugg([x], all);
      if (!apply(x, all)) bar(x, 'hide');
    } catch (e) { bar(x, 'err', e.message); }
  }
  function accept(x) {
    const s = state[x];
    s.pending = false; s.undo = null;
    form.querySelectorAll(`[data-tr-pane="${x}"] .ai-filled, [data-seo-lang="${x}"] .ai-filled`).forEach(f => f.classList.remove('ai-filled'));
    bar(x, 'hide'); setDot(x);
  }
  function undo(x) {
    const s = state[x];
    for (const [n, v] of Object.entries(s.undo || {})) { const f = el(n); f.value = v; f.classList.remove('ai-filled'); f.dispatchEvent(new Event('input', { bubbles: true })); }
    s.pending = false; s.undo = null;
    bar(x, 'hide'); setDot(x);
  }

  // Opening a language tab (text or SEO) → suggestion for its empty fields
  form.addEventListener('click', e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { const x = tab.dataset.tab.replace(/^seo-/, ''); if (LANGS.includes(x)) setTimeout(() => ensure(x), 0); return; }
    const run = e.target.closest('[data-tr-run]');
    if (run) { ensure(run.dataset.trRun, true); return; }
    const b = e.target.closest('[data-tr-bar]'); if (!b) return;
    const x = b.dataset.trBar;
    if (e.target.closest('[data-tr-ok]')) accept(x);
    else if (e.target.closest('[data-tr-undo]')) undo(x);
    else if (e.target.closest('[data-tr-again]')) { const s = state[x]; s.sugg = null; ensure(x, true); }
  });
  // Typing in a translated field = the editor took over
  form.addEventListener('input', e => {
    if (!e.isTrusted) return;
    const n = e.target.name || '';
    if (Object.values(EN).includes(n)) { clearTimeout(form._trT); form._trT = setTimeout(prefetch, 1500); LANGS.forEach(setDot); }
  });
  form.addEventListener('change', e => { if (Object.values(EN).includes(e.target.name)) prefetch(); });
  // Saving with a suggestion still open = accepted
  form.addEventListener('submit', () => LANGS.forEach(x => state[x].pending && accept(x)));

  // Pointer over a language tab: start translating before the click
  form.addEventListener('pointerover', e => { const t = e.target.closest('[data-tab]'); if (t && LANGS.includes(t.dataset.tab.replace(/^seo-/, ''))) prefetch(); });
  LANGS.forEach(setDot);
})();
