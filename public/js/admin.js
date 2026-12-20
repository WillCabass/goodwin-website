(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  // language tabs
  $$('[data-tabs]').forEach(t => t.addEventListener('click', e => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    $$('[data-tab]', t).forEach(x => x.classList.toggle('on', x === b));
    $$('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== b.dataset.tab);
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
})();
