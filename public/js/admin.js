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
      if (!confirm(UT('Delete this photo?'))) return;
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
    const label = btn.textContent; btn.disabled = true; btn.textContent = UT('✨ Writing…');
    try {
      const r = await fetch('/admin/ai/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
      if (!j.ok) throw new Error(j.error || UT('AI error'));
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
    const label = b.innerHTML; b.disabled = true; b.textContent = UT('✨ Writing in 3 languages… (~30 s)');
    try {
      const r = await fetch('/admin/ai/describe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form: f }) });
      const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
      if (!j.ok) throw new Error(j.error || UT('AI error'));
      for (const l of ['en', 'ru', 'th']) for (const k of ['title', 'description']) put(form.querySelector(`[name="${k}_${l}"]`), j[k + '_' + l]);
      b.innerHTML = label; b.insertAdjacentHTML('afterend', '<span class="ok small" data-ai-done> ' + UT('✓ Done — check the EN, RU and TH tabs, then Save') + '</span>');
      setTimeout(() => form.querySelectorAll('[data-ai-done]').forEach(x => x.remove()), 8000);
    } catch (err) { alert(err.message); b.innerHTML = label; }
    finally { b.disabled = false; }
  });
  // ✨ Fill everything with AI: title / pasted text / photos → parameters, texts EN/RU/TH, SEO, URL
  async function shrink(src) { // File or <img> → JPEG data URL, max 1024 px
    const bmp = src instanceof File ? await createImageBitmap(src) : await createImageBitmap(await (await fetch(src.currentSrc || src.src)).blob());
    const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-ai-fill-go]'); if (!b) return;
    const box = b.closest('[data-ai-fill]'), form = b.closest('form'), out = box.querySelector('[data-ai-fill-result]');
    const over = box.querySelector('[data-ai-fill-over]').checked;
    const fd = new FormData(form), f = {};
    for (const [k, v] of fd.entries()) { if (v instanceof File) continue; if (k in f) f[k] = [].concat(f[k], v); else f[k] = v; }
    if (f.amenities && !Array.isArray(f.amenities)) f.amenities = [f.amenities];
    const label = b.innerHTML; b.disabled = true; out.textContent = '';
    try {
      const images = [];
      if (box.querySelector('[data-ai-fill-photos]').checked) {
        const files = [...form.querySelectorAll('input[type=file]')].flatMap(i => [...i.files]).filter(x => /^image\//.test(x.type));
        const srcs = files.length ? files : [...form.querySelectorAll('#photos img')];
        b.textContent = UT('✨ Preparing photos…');
        for (const x of srcs.slice(0, 4)) { try { images.push(await shrink(x)); } catch {} }
      }
      b.textContent = UT('✨ AI is filling the form… (~30–60 s)');
      const r = await fetch('/admin/ai/autofill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form: f, text: box.querySelector('[data-ai-fill-text]').value, images }) });
      const j = await r.json().catch(() => ({ ok: false, error: r.status === 413 ? UT('Photos are too big') : 'HTTP ' + r.status }));
      if (!j.ok) throw new Error(j.error || UT('AI error'));
      let n = 0;
      const mark = el => { el.classList.add('ai-filled'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); n++; };
      const setVal = (name, v, always) => {
        if (v == null || v === '') return;
        const els = [...form.querySelectorAll(`[name="${name}"]`)]; if (!els.length) return;
        const el = els[0];
        if (el.type === 'radio') { // deal / type: AI already keeps the values that were set
          const t = els.find(x => x.value === String(v)); if (t && !t.checked) { t.checked = true; mark(t.closest('label') || t); }
        } else if (el.type === 'checkbox') { if (!el.checked && v) { el.checked = true; mark(el.closest('label') || el); } }
        else if (el.tagName === 'SELECT') {
          if (![...el.options].some(o => o.value === String(v))) return;
          if ((always || over || !el.value) && el.value !== String(v)) { el.value = String(v); mark(el); }
        } else if (over || !el.value.trim()) { el.value = v; mark(el); }
      };
      for (const k of ['deal', 'type']) setVal(k, j[k]);
      for (const k of ['view', 'furnished', 'ownership']) setVal(k, j[k], true);
      for (const k of ['bedrooms', 'bathrooms', 'area_sqm', 'land_sqm', 'floor', 'floors_total', 'price_sale', 'price_rent', 'area_id', 'project_id']) setVal(k, j[k]);
      if (j.pet_friendly) setVal('pet_friendly', true);
      for (const a of j.amenities || []) { const c = form.querySelector(`[name="amenities"][value="${a}"]`); if (c && !c.checked) { c.checked = true; mark(c.closest('label') || c); } }
      for (const l of ['en', 'ru', 'th']) { setVal('title_' + l, j['title_' + l]); setVal('description_' + l, j['description_' + l]); }
      setVal('meta_title', j.meta_title_en); setVal('meta_description', j.meta_description_en);
      setVal('meta_title_ru', j.meta_title_ru); setVal('meta_description_ru', j.meta_description_ru);
      setVal('h1_en', j.h1_en); setVal('h1_ru', j.h1_ru);
      if (!form.querySelector('[name="keep_slug"]')) setVal('slug', j.slug);
      const notes = [];
      if (j.project_name) notes.push(UT('Project: {}', j.project_name));
      if (j.area_name) notes.push(UT('Area: {}', j.area_name));
      if (j.missing && j.missing.length) notes.push('<span class="warn">' + UT('Still unknown — please add: {}', j.missing.map(x => String(x).replace(/[<>&]/g, '')).join(', ')) + '</span>');
      out.innerHTML = '<span class="ok">' + UT('✓ Fields filled: {} (green). Check them, add photos and press Save.', n) + '</span>' + (notes.length ? '<br>' + notes.join(' · ') : '');
    } catch (err) {
      out.innerHTML = '<span class="warn">' + String(err.message).replace(/[<>&]/g, '') + (/not set up/i.test(err.message) ? ' — <a href="/admin/ai">' + UT('open AI settings') + '</a>' : '') + '</span>';
    } finally { b.disabled = false; b.innerHTML = label; }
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
    if (hl) { e.preventDefault(); root.dataset.hl = hl.dataset.hl; localStorage.setItem(root.lang === 'ru' ? 'hl-ru' : 'hl', hl.dataset.hl); mark(); return; }
    const cf = e.target.closest('[data-copy-from]');
    if (cf) { const src = document.querySelector(cf.dataset.copyFrom); if (src) { const fb = () => { src.select(); document.execCommand('copy'); }; if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(src.value).catch(fb); else fb(); const t = cf.textContent; cf.textContent = UT('✓ Copied'); setTimeout(() => cf.textContent = t, 1500); } return; }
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
      const done = () => { const t = c.textContent; c.textContent = UT('✓ Copied'); setTimeout(() => c.textContent = t, 1500); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(c.dataset.copy).then(done);
      else { const ta = document.createElement('textarea'); ta.value = c.dataset.copy; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }
    }
  });
  // help box: open on the first visit of each page, then remember the choice
  document.querySelectorAll('details.help:not(.in-drawer)').forEach(d => {
    const k = 'help:' + d.dataset.helpKey, v = localStorage.getItem(k);
    d.open = v === null ? true : v === '1';
    d.addEventListener('toggle', () => localStorage.setItem(k, d.open ? '1' : '0'));
  });
})();
