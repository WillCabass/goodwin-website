/* Smart dashboard: hide / drag widgets (saved per user), AI brief loading. */
(function () {
  const grid = document.querySelector('[data-dash]'); if (!grid) return;
  const panel = document.querySelector('[data-dash-panel]'), hiddenBox = document.querySelector('[data-dash-hidden]');
  let hidden = JSON.parse(grid.dataset.hidden || '[]'), lang = grid.dataset.lang || 'ru';
  const ws = () => Array.from(grid.querySelectorAll('.dw'));
  const save = (extra = {}) => fetch('/admin/dashboard/layout', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ order: ws().map(w => w.dataset.w), hidden, lang, ...extra }) }).then(r => r.json());
  function paintHidden() {
    hiddenBox.innerHTML = '';
    for (const k of hidden) {
      const w = grid.querySelector(`[data-w="${k}"]`); if (!w) continue;
      const b = document.createElement('button'); b.type = 'button'; b.textContent = '+ ' + w.dataset.title;
      b.addEventListener('click', () => { hidden = hidden.filter(x => x !== k); save().then(() => location.reload()); }); // widget data is built on the server
      hiddenBox.appendChild(b);
    }
  }
  document.querySelector('[data-dash-edit]').addEventListener('click', () => { panel.hidden = !panel.hidden; grid.classList.toggle('editing', !panel.hidden); paintHidden(); });
  document.querySelector('[data-dash-done]').addEventListener('click', () => { panel.hidden = true; grid.classList.remove('editing'); });
  document.querySelector('[data-dash-reset]').addEventListener('click', () => save({ reset: 1 }).then(() => location.reload()));
  document.querySelectorAll('[data-dash-lang] button').forEach(b => b.addEventListener('click', () => {
    lang = b.dataset.v; document.querySelectorAll('[data-dash-lang] button').forEach(x => x.classList.toggle('on', x === b));
    save().then(() => loadBrief(false));
  }));
  grid.addEventListener('click', e => {
    const x = e.target.closest('[data-dash-hide]'); if (!x) return;
    const w = x.closest('.dw'); w.hidden = true; hidden.push(w.dataset.w); save(); paintHidden();
    if (panel.hidden) { panel.hidden = false; grid.classList.add('editing'); }
  });
  // drag & drop by the handle (mouse); on phones: long list, order changes are rare — arrows not needed
  let drag = null;
  grid.addEventListener('dragstart', e => { const g = e.target.closest && e.target.closest('.dgrip'); if (!g) return; drag = g.closest('.dw'); drag.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setDragImage(drag, 20, 20); } catch (_) {} });
  grid.addEventListener('dragover', e => {
    if (!drag) return; e.preventDefault();
    const over = e.target.closest('.dw'); ws().forEach(w => w.classList.toggle('over', w === over && w !== drag));
  });
  grid.addEventListener('drop', e => {
    if (!drag) return; e.preventDefault();
    const over = e.target.closest('.dw');
    if (over && over !== drag) {
      const r = over.getBoundingClientRect(), after = (e.clientY - r.top) > r.height / 2 || (e.clientX - r.left) > r.width * 0.66;
      over.parentNode.insertBefore(drag, after ? over.nextSibling : over);
      save();
    }
  });
  grid.addEventListener('dragend', () => { if (drag) drag.classList.remove('drag'); ws().forEach(w => w.classList.remove('over')); drag = null; });

  // AI brief: built once a day per user (cached on the server); ↻ rebuilds it
  const box = grid.querySelector('[data-brief]');
  function loadBrief(force) {
    if (!box) return;
    box.classList.add('loading');
    box.querySelector('[data-brief-meta]').textContent = UT('Claude is reading today’s numbers…');
    fetch('/admin/dashboard/brief', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ force: force ? 1 : 0, lang }) })
      .then(r => r.json()).then(j => {
        box.classList.remove('loading');
        if (!j.ok) { box.querySelector('[data-brief-meta]').textContent = UT('Could not build the summary: {}', j.error); return; }
        box.querySelector('[data-brief-text]').textContent = j.brief.summary;
        const ol = box.querySelector('[data-brief-focus]'); ol.innerHTML = '';
        for (const f of j.brief.focus) { const li = document.createElement('li'), a = document.createElement('a'); a.href = j.links[f.id] || '#'; a.textContent = f.text; li.appendChild(a); ol.appendChild(li); }
        box.querySelector('[data-brief-meta]').textContent = (j.brief.ai ? UT('Written by Claude') : UT('Built automatically')) + (j.brief.error ? ' (' + UT('AI error') + ': ' + j.brief.error + ')' : '') + ' · ' + j.at;
        grid.dataset.brief = '1';
      }).catch(() => { box.classList.remove('loading'); });
  }
  if (box && grid.dataset.brief === '0') loadBrief(false);
  const rf = grid.querySelector('[data-brief-refresh]'); if (rf) rf.addEventListener('click', () => loadBrief(true));
})();
/* custom period popover (dashboard + ad spend) */
(function () {
  document.querySelectorAll('[data-period]').forEach(w => {
    const b = w.querySelector('[data-period-btn]'), pop = w.querySelector('[data-period-pop]');
    b.addEventListener('click', e => { e.stopPropagation(); pop.hidden = !pop.hidden; b.setAttribute('aria-expanded', String(!pop.hidden)); });
    pop.addEventListener('click', e => e.stopPropagation());
    document.addEventListener('click', () => { pop.hidden = true; b.setAttribute('aria-expanded', 'false'); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') pop.hidden = true; });
    pop.addEventListener('submit', () => { const f = pop.elements.from, t = pop.elements.to; if (f.value > t.value) { const x = f.value; f.value = t.value; t.value = x; } });
  });
})();
