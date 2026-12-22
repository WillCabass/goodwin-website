// Goodwin CRM (/crm): drag & drop pipeline, quick search, dialogs, composer tabs, task ticks, theme.
(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const post = (url, data) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(data || {}), credentials: 'same-origin' })
    .then(r => r.json().then(j => { if (!r.ok || !j.ok) throw new Error(j.error || r.status); return j; }));
  const baht = n => '฿' + Number(n || 0).toLocaleString('en-US');

  // ---------- account menu & theme ----------
  const me = $('[data-me]');
  if (me) {
    const m = $('[data-me-menu]', me);
    $('[data-me-btn]', me).addEventListener('click', e => { e.stopPropagation(); m.hidden = !m.hidden; });
    document.addEventListener('click', e => { if (!me.contains(e.target)) m.hidden = true; });
  }
  const seg = $('[data-theme-seg]');
  if (seg) {
    const cur = localStorage.getItem('gw_theme') || 'light';
    $$('button', seg).forEach(b => {
      b.classList.toggle('on', b.dataset.v === cur);
      b.addEventListener('click', () => { localStorage.setItem('gw_theme', b.dataset.v); document.documentElement.dataset.theme = b.dataset.v; $$('button', seg).forEach(x => x.classList.toggle('on', x === b)); });
    });
  }

  // ---------- dialogs ----------
  $$('[data-open]').forEach(b => b.addEventListener('click', () => { const d = document.getElementById(b.dataset.open); if (d) { d.showModal(); const i = $('input', d); if (i) i.focus(); } }));
  $$('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  document.addEventListener('keydown', e => {
    if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$('dialog[open]')) { const d = $('#new-lead'); if (d) { e.preventDefault(); d.showModal(); $('input', d).focus(); } }
  });

  // ---------- filters submit on change ----------
  $$('[data-autosubmit]').forEach(f => f.addEventListener('change', () => f.submit()));

  // ---------- quick search in the header ----------
  const qs = $('[data-qs]');
  if (qs) {
    const inp = $('[data-qs-input]', qs), list = $('[data-qs-list]', qs);
    let t, idx = -1;
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    inp.addEventListener('input', () => {
      clearTimeout(t);
      const q = inp.value.trim();
      if (q.length < 2) { list.hidden = true; return; }
      t = setTimeout(() => fetch('/crm/search.json?q=' + encodeURIComponent(q), { credentials: 'same-origin' }).then(r => r.json()).then(rows => {
        idx = -1;
        list.innerHTML = rows.map(r => `<a href="/crm/leads/${r.id}"><span>${esc(r.name)}</span><small>${esc([r.phone, r.ref, r.status].filter(Boolean).join(' · '))}</small></a>`).join('');
        list.hidden = !rows.length;
      }).catch(() => {}), 180);
    });
    inp.addEventListener('keydown', e => {
      const a = $$('a', list);
      if (!a.length || list.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + a.length) % a.length; a.forEach((x, i) => x.classList.toggle('on', i === idx)); }
      if (e.key === 'Enter' && idx >= 0) { e.preventDefault(); location.href = a[idx].href; }
      if (e.key === 'Escape') list.hidden = true;
    });
    document.addEventListener('click', e => { if (!qs.contains(e.target)) list.hidden = true; });
  }

  // ---------- pipeline: drag & drop ----------
  const board = $('[data-board]');
  if (board) {
    const dz = $('[data-dz]'), lostDlg = $('#lost-dlg'), fail = ($('[data-msg-fail]') || {}).textContent || UT('Error');
    let dragged = null;
    const recount = () => $$('[data-col]', board).forEach(c => {
      const cards = $$('.kcard', c);
      $('[data-count]', c).textContent = cards.length;
      $('[data-sum]', c).textContent = baht(cards.reduce((n, k) => n + Number(k.dataset.value || 0), 0));
      const empty = $('.kc-empty', c); if (empty) empty.hidden = cards.length > 0;
      const n = $(`[data-st="${c.dataset.col}"] [data-st-n]`); if (n) n.textContent = cards.length;
    });
    // phones: one stage at a time, chosen by tabs (the last one is remembered while the tab is open)
    const stTabs = $$('[data-st-tabs] [data-st]');
    const showStage = k => {
      if (!stTabs.some(b => b.dataset.st === k)) return;
      stTabs.forEach(b => { const on = b.dataset.st === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); if (on && b.parentElement.scrollWidth > b.parentElement.clientWidth) b.parentElement.scrollLeft = b.offsetLeft - 12; });
      $$('[data-col]', board).forEach(c => c.classList.toggle('cur', c.dataset.col === k));
      try { sessionStorage.setItem('crm_stage', k); } catch {}
    };
    stTabs.forEach(b => b.addEventListener('click', () => showStage(b.dataset.st)));
    let savedStage = ''; try { savedStage = sessionStorage.getItem('crm_stage') || ''; } catch {}
    if (savedStage) showStage(savedStage);
    // phones: no drag & drop, the stage is changed with a select on the card
    board.addEventListener('change', async e => {
      const s = e.target.closest('[data-move]'); if (!s) return;
      const card = s.closest('.kcard'), from = card.closest('[data-col]').dataset.col, body = { status: s.value };
      if (s.value === from) return;
      if (s.value === 'lost') { const r = await askLost(); if (!r) { s.value = from; return; } body.lost_reason = r; }
      try {
        await post('/crm/leads/' + card.dataset.id + '/stage', body);
        const to = $(`[data-col="${s.value}"] [data-list]`, board);
        if (to) to.prepend(card); else card.remove();
        recount();
      } catch { s.value = from; alert(fail); }
    });
    const askLost = () => new Promise(res => {
      if (!lostDlg) return res('other');
      const f = $('[data-lost-form]', lostDlg);
      lostDlg.returnValue = '';
      lostDlg.showModal();
      lostDlg.addEventListener('close', () => res(lostDlg.returnValue === 'ok' ? f.lost_reason.value : null), { once: true });
    });
    board.addEventListener('dragstart', e => {
      const c = e.target.closest('.kcard'); if (!c) return;
      dragged = c; c.classList.add('drag');
      e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.dataset.id);
      if (dz) dz.hidden = false;
    });
    document.addEventListener('dragend', () => {
      if (dragged) dragged.classList.remove('drag');
      dragged = null;
      if (dz) dz.hidden = true;
      $$('.over').forEach(x => x.classList.remove('over'));
    });
    const zoneOf = el => el && (el.closest('[data-list]') || el.closest('[data-drop]'));
    document.addEventListener('dragover', e => {
      if (!dragged) return;
      const z = zoneOf(e.target); if (!z) return;
      e.preventDefault();
      $$('.over').forEach(x => x !== z && x.classList.remove('over'));
      z.classList.add('over');
      if (z.matches('[data-list]')) {
        const after = $$('.kcard:not(.drag)', z).find(k => e.clientY < k.getBoundingClientRect().top + k.offsetHeight / 2);
        if (after) z.insertBefore(dragged, after); else z.appendChild(dragged);
      }
    });
    document.addEventListener('drop', async e => {
      if (!dragged) return;
      const z = zoneOf(e.target); if (!z) return;
      e.preventDefault();
      const card = dragged, id = card.dataset.id;
      const status = z.matches('[data-drop]') ? z.dataset.drop : z.closest('[data-col]').dataset.col;
      const body = { status };
      if (status === 'lost') {
        const r = await askLost();
        if (!r) { location.reload(); return; }
        body.lost_reason = r;
      }
      try {
        await post('/crm/leads/' + id + '/stage', body);
        if (z.matches('[data-drop]')) card.remove();
        else { const mv = $('[data-move]', card); if (mv) mv.value = status; }
        recount();
      } catch { alert(fail); location.reload(); }
    });
  }

  // ---------- task ticks (lead feed, tasks board) ----------
  $$('[data-task-done]').forEach(f => f.addEventListener('submit', e => {
    e.preventDefault();
    const undo = !!f.querySelector('[name=undo]');
    post(f.action, undo ? { undo: 1 } : {}).then(() => {
      const card = f.closest('.tcard, .fd.task');
      if (card) { card.classList.add('gone'); setTimeout(() => card.remove(), 300); }
    }).catch(() => f.submit());
  }));

  // ---------- lead card: composer tabs, due picker, "Save" appears after a change ----------
  const tabs = $('[data-tabs]');
  if (tabs) {
    $$('[data-tab]', tabs).forEach(b => b.addEventListener('click', () => {
      $$('[data-tab]', tabs).forEach(x => x.classList.toggle('on', x === b));
      $$('[data-pane]', tabs).forEach(p => { p.hidden = p.dataset.pane !== b.dataset.tab; });
      const i = $(`[data-pane="${b.dataset.tab}"] textarea, [data-pane="${b.dataset.tab}"] input[name=title]`, tabs); if (i) i.focus();
    }));
    const due = $('[data-due]', tabs), loc = $('[data-due-local]', tabs);
    if (due && loc) due.addEventListener('change', () => { loc.hidden = due.value !== 'custom'; loc.required = due.value === 'custom'; });
    // Ctrl/⌘ + Enter sends the note / message
    $$('textarea', tabs).forEach(t => t.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) t.form.requestSubmit(); }));
  }
  // AI reply draft: write → edit → chat / copy / messenger
  const ai = $('[data-ai]'), go = ai && $('[data-ai-go]', ai);
  if (go) {
    const q = k => $('[data-ai-' + k + ']', ai), ta = q('text'), open = q('open');
    let subject = '';
    const link = () => {
      const t = encodeURIComponent(ta.value), c = q('channel').value;
      open.href = c === 'email' ? `mailto:${ai.dataset.email}?subject=${encodeURIComponent(subject)}&body=${t}`
        : c === 'line' ? `https://line.me/R/share?text=${t}` : c === 'telegram' ? `https://t.me/share/url?url=&text=${t}` : `https://wa.me/${ai.dataset.phone}?text=${t}`;
    };
    go.addEventListener('click', async () => {
      go.disabled = true; q('wait').hidden = false; q('err').hidden = true;
      try {
        const j = await post(ai.dataset.url, { channel: q('channel').value, tone: q('tone').value });
        subject = j.subject || ''; ta.value = j.text; ta.hidden = q('acts').hidden = false; link();
        const refs = (j.suggested || []).map(x => x.ref).join(', ');
        q('refs').hidden = !refs; $('b', q('refs')).textContent = refs;
      } catch (e) { q('err').textContent = e.message; q('err').hidden = false; }
      go.disabled = false; q('wait').hidden = true;
    });
    ta.addEventListener('input', link); q('channel').addEventListener('change', link);
    q('copy').addEventListener('click', () => navigator.clipboard.writeText(ta.value).then(() => { q('copy').classList.add('b-won'); setTimeout(() => q('copy').classList.remove('b-won'), 1200); }));
    if (q('chat')) q('chat').addEventListener('click', () => { const t = $('[data-pane="chat"] textarea'); t.value = ta.value; $('[data-tab="chat"]').click(); });
  }
  // links like #deal open the folded block
  const tgt = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
  if (tgt && tgt.tagName === 'DETAILS') { tgt.open = true; tgt.scrollIntoView({ block: 'nearest' }); }
  const dirty = $('[data-dirty]');
  if (dirty) {
    const row = $('[data-save-row]', dirty);
    dirty.addEventListener('input', () => row.classList.add('show'));
    dirty.addEventListener('change', () => row.classList.add('show'));
  }
  const feed = $('[data-feed]');
  if (feed) feed.scrollTop = feed.scrollHeight;
  const end = document.getElementById('feed-end');
  if (end && !feed) end.scrollIntoView({ block: 'end' });
})();

// copy buttons: [data-copy="text"] or the textarea right before [data-copy-prev]
(function () {
  const done = b => { const t = b.innerHTML; b.classList.add('ok'); b.innerHTML = '✓'; setTimeout(() => { b.innerHTML = t; b.classList.remove('ok'); }, 1200); };
  document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => navigator.clipboard.writeText(b.dataset.copy).then(() => done(b))));
  document.querySelectorAll('[data-copy-prev]').forEach(b => b.addEventListener('click', () => { const t = b.previousElementSibling; t.select(); navigator.clipboard.writeText(t.value).then(() => done(b)); }));
})();

// bulk actions in the list view + confirm before destructive forms
(() => {
  const f = document.querySelector('[data-bulk]');
  if (f) {
    const bar = f.querySelector('[data-bulk-bar]'), n = f.querySelector('[data-bulk-n]'), all = f.querySelector('[data-bulk-all]');
    const boxes = () => [...f.querySelectorAll('input[name=ids]')];
    const sync = () => { const k = boxes().filter(b => b.checked).length; n.textContent = k; bar.hidden = !k; };
    f.addEventListener('change', e => { if (e.target === all) boxes().forEach(b => { b.checked = all.checked; }); sync(); });
  }
  document.querySelectorAll('form[data-confirm]').forEach(x => x.addEventListener('submit', e => { if (!confirm(x.dataset.confirm)) e.preventDefault(); }));
})();
