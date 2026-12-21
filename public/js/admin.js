(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  // language tabs
  $$('[data-tabs]').forEach(t => t.addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    const names = $$('[data-tab]', t).map(x => x.dataset.tab);
    $$('[data-tab]', t).forEach(x => x.classList.toggle('on', x === b));
    $$('[data-pane]').filter(p => names.includes(p.dataset.pane)).forEach(p => p.hidden = p.dataset.pane !== b.dataset.tab);
  }));
  // photo drag & drop sorting
  const box = $('#photos'), order = $('#photo_order');
  if (box) {
    let drag = null;
    const save = () => order.value = $$('.ph', box).map(p => p.dataset.id).join(',');
    box.addEventListener('dragstart', e => { drag = e.target.closest('.ph'); drag.classList.add('dragging'); });
    box.addEventListener('dragend', () => { drag && drag.classList.remove('dragging'); drag = null; save(); });
    box.addEventListener('dragover', e => {
      e.preventDefault();
      const over = e.target.closest('.ph'); if (!over || over === drag) return;
      const r = over.getBoundingClientRect();
      box.insertBefore(drag, (e.clientX - r.left) > r.width / 2 ? over.nextSibling : over);
    });
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      if (!confirm('Delete this photo?')) return;
      await fetch('/admin/photos/' + b.dataset.del + '/delete', { method: 'POST' });
      b.closest('.ph').remove(); save();
    });
  }
  // upload preview + drop zone
  const inp = $('#photo_input'), prev = $('#preview');
  if (inp) {
    const drop = inp.closest('.drop');
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('over')));
    drop.addEventListener('drop', e => { e.preventDefault(); inp.files = e.dataTransfer.files; inp.dispatchEvent(new Event('change')); });
    inp.addEventListener('change', () => {
      prev.innerHTML = '';
      Array.from(inp.files).forEach(f => { const d = document.createElement('div'); d.className = 'ph'; const i = document.createElement('img'); i.src = URL.createObjectURL(f); d.appendChild(i); prev.appendChild(d); });
    });
  }
  // "12.88, 100.87" pasted into latitude → split
  const lat = $('input[name=lat]'), lng = $('input[name=lng]');
  if (lat && lng) lat.addEventListener('input', () => { const m = lat.value.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/); if (m) { lat.value = m[1]; lng.value = m[2]; } });
  // warn on leaving with unsaved changes
  const form = $('#lform');
  if (form) { let dirty = false; form.addEventListener('input', () => dirty = true); form.addEventListener('submit', () => dirty = false); window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } }); }

  // SEO: character counters + live Google snippet preview
  const counter = el => {
    const lab = el.closest('label'), c = lab && lab.querySelector('.cnt'); if (!c) return;
    const n = el.value.length, max = +el.dataset.count;
    c.textContent = n ? `${n} / ${max}` : ''; c.classList.toggle('bad', n > max);
  };
  $$('[data-count]').forEach(el => { counter(el); el.addEventListener('input', () => counter(el)); });
  $$('[data-serp-src]').forEach(el => el.addEventListener('input', () => {
    const scope = el.closest('[data-serp-scope]'); if (!scope) return;
    const out = scope.querySelector(el.dataset.serpSrc === 't' ? '[data-serp-t]' : '[data-serp-d]');
    if (out) out.textContent = el.value || el.placeholder;
  }));

  // AI (Claude): fills the form, the editor reviews and presses Save
  async function aiCall(btn, body) {
    const label = btn.textContent; btn.disabled = true; btn.textContent = '✨ Writing…';
    try {
      const r = await fetch('/admin/ai/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
      if (!j.ok) throw new Error(j.error || 'AI error');
      return j;
    } catch (e) { alert(e.message); return null; }
    finally { btn.disabled = false; btn.textContent = label; }
  }
  const put = (el, v) => { if (el && v != null) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.classList.add('ai-filled'); } };
  // ✨ listing title + description in EN / RU / TH from the form fields and notes
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ai-describe]'); if (!b) return;
    const form = b.closest('form'); const fd = new FormData(form); const f = {};
    for (const [k, v] of fd.entries()) { if (v instanceof File) continue; if (k in f) f[k] = [].concat(f[k], v); else f[k] = v; }
    if (f.amenities && !Array.isArray(f.amenities)) f.amenities = [f.amenities];
    const label = b.innerHTML; b.disabled = true; b.textContent = '✨ Writing in 3 languages… (~30 s)';
    try {
      const r = await fetch('/admin/ai/describe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form: f }) });
      const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
      if (!j.ok) throw new Error(j.error || 'AI error');
      for (const l of ['en', 'ru', 'th']) for (const k of ['title', 'description']) put(form.querySelector(`[name="${k}_${l}"]`), j[k + '_' + l]);
      b.innerHTML = label; b.insertAdjacentHTML('afterend', '<span class="ok small" data-ai-done> ✓ Done — check the EN, RU and TH tabs, then Save</span>');
      setTimeout(() => form.querySelectorAll('[data-ai-done]').forEach(x => x.remove()), 8000);
    } catch (err) { alert(err.message); b.innerHTML = label; }
    finally { b.disabled = false; }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ai-seo],[data-ai-page],[data-ai-translate]'); if (!b) return;
    const lang = b.dataset.lang;
    if (b.dataset.aiSeo) {
      const j = await aiCall(b, { target: b.dataset.aiSeo, lang, mode: 'meta' }); if (!j) return;
      const pane = b.closest('[data-pane]');
      put(pane.querySelector('[data-serp-src="t"]'), j.title); put(pane.querySelector('[data-serp-src="d"]'), j.description);
      put(pane.querySelector(`[name="h1_${lang}"]`), j.h1);
    } else if (b.dataset.aiPage) {
      const j = await aiCall(b, { target: 'page:' + b.dataset.aiPage, lang, mode: 'page' }); if (!j) return;
      for (const f of ['title', 'description', 'h1', 'intro', 'text_html']) put($(`[name="${lang}_${f}"]`), j[f]);
    } else {
      const from = lang === 'ru' ? 'en' : 'ru';
      const j = await aiCall(b, { target: b.dataset.aiTranslate, lang, mode: 'translate', title: $(`[name="title_${from}"]`).value, description: $(`[name="description_${from}"]`).value }); if (!j) return;
      put($(`[name="title_${lang}"]`), j.title); put($(`[name="description_${lang}"]`), j.description);
    }
  });
})();

// Help language (EN/RU), "How this page works" boxes, Copy buttons
(function () {
  const root = document.documentElement;
  const mark = () => document.querySelectorAll('[data-hl]').forEach(b => b.classList.toggle('on', b.dataset.hl === root.dataset.hl));
  mark();
  document.addEventListener('click', e => {
    const hl = e.target.closest('button[data-hl]');
    if (hl) { e.preventDefault(); root.dataset.hl = hl.dataset.hl; localStorage.setItem('hl', hl.dataset.hl); mark(); return; }
    const cf = e.target.closest('[data-copy-from]');
    if (cf) { const src = document.querySelector(cf.dataset.copyFrom); if (src) { const fb = () => { src.select(); document.execCommand('copy'); }; if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(src.value).catch(fb); else fb(); const t = cf.textContent; cf.textContent = '✓ Copied'; setTimeout(() => cf.textContent = t, 1500); } return; }
    const sd = e.target.closest('[data-send]');
    if (sd) {
      const txt = (document.querySelector('#ai-reply') || {}).value || '', subj = (document.querySelector('#ai-subj') || {}).value || '';
      sd.href = sd.dataset.send === 'wa' ? 'https://wa.me/' + sd.dataset.to + '?text=' + encodeURIComponent(txt)
        : sd.dataset.send === 'line' ? 'https://line.me/R/msg/text/?' + encodeURIComponent(txt)
        : 'mailto:' + sd.dataset.to + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(txt);
      return;
    }
    const c = e.target.closest('[data-copy]');
    if (c) {
      const done = () => { const t = c.textContent; c.textContent = '✓ Copied'; setTimeout(() => c.textContent = t, 1500); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(c.dataset.copy).then(done);
      else { const ta = document.createElement('textarea'); ta.value = c.dataset.copy; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }
    }
  });
  // help box: open on the first visit of each page, then remember the choice
  document.querySelectorAll('details.help').forEach(d => {
    const k = 'help:' + d.dataset.helpKey, v = localStorage.getItem(k);
    d.open = v === null ? true : v === '1';
    d.addEventListener('toggle', () => localStorage.setItem(k, d.open ? '1' : '0'));
  });
})();
