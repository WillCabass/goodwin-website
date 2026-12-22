/* Goodwin CMS · CRM: leads board (drag & drop, drawer), qualification form, AI reply draft, copy buttons. */
(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const toast = msg => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 4200); };
  const post = (url, data) => fetch(url, { method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(data) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

  // ---- qualification form: show "lost reason" only for Lost, value field highlighted for Won ----
  function wireForm(f, card) {
    const sync = () => {
      const st = (f.querySelector('[name=status]:checked') || {}).value;
      const lost = $('[data-lost]', f); if (lost) lost.hidden = st !== 'lost';
      const val = $('[data-value]', f); if (val) val.classList.toggle('hl', st === 'won');
    };
    f.addEventListener('change', sync); sync();
    if (!card) return; // full page: normal submit
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(f).entries());
      if (fd.status === 'lost' && !fd.lost_reason) { $('[name=lost_reason]', f).focus(); toast(UT('Choose why the lead is lost')); return; }
      try {
        const j = await post(f.action, fd);
        toast(UT('Saved'));
        // move the card to its new column without reloading
        const col = $(`.col[data-col="${j.lead.status}"]`);
        if (col && card.parentElement !== col) { col.insertBefore(card, $('.lcard', col)); recount(); }
        setTimeout(() => location.reload(), 600);
      } catch { toast(UT('Could not save, check the connection')); }
    });
  }
  $$('form[data-crm-form]').forEach(f => wireForm(f, null));

  // ---- AI reply draft (POST /admin/ai/lead-reply) ----
  function wireAi(box) {
    if (!box) return;
    const go = $('[data-ai-go]', box), ta = $('[data-ai-text]', box), acts = $('[data-ai-acts]', box), msg = $('[data-ai-msg]', box), send = $('[data-ai-send]', box);
    const ch = $('[data-ai-channel]', box);
    const link = () => {
      const t = encodeURIComponent(ta.value), c = ch.value;
      if (c === 'email') { send.href = `mailto:${box.dataset.email}?subject=${encodeURIComponent(box.dataset.subject || UT('Your request'))}&body=${t}`; send.textContent = UT('Open in email'); }
      else if (c === 'line') { send.href = `https://line.me/R/share?text=${t}`; send.textContent = UT('Open in LINE'); }
      else if (c === 'telegram') { send.href = `https://t.me/share/url?url=&text=${t}`; send.textContent = UT('Open in Telegram'); }
      else { send.href = `https://wa.me/${box.dataset.phone}?text=${t}`; send.textContent = UT('Open in WhatsApp'); }
    };
    go.addEventListener('click', async () => {
      go.disabled = true; go.textContent = UT('Writing…'); msg.hidden = true;
      try {
        const r = await fetch('/admin/ai/lead-reply', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ lead_id: Number(box.dataset.lead), channel: ch.value, tone: $('[data-ai-tone]', box).value }) });
        if (r.status === 404) { box.hidden = true; return; }
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || UT('AI error'));
        ta.value = (j.subject ? j.subject + '\n\n' : '') + j.text; box.dataset.subject = j.subject || '';
        ta.hidden = false; acts.hidden = false; link();
        if (j.suggested && j.suggested.length) { msg.hidden = false; msg.textContent = UT('Suggested listings: {}', j.suggested.map(x => x.ref).join(', ')); }
      } catch (e) { msg.hidden = false; msg.textContent = e.message; }
      go.disabled = false; go.textContent = UT('Write again');
    });
    ta.addEventListener('input', link); ch.addEventListener('change', () => { if (!ta.hidden) link(); });
    $('[data-ai-copy]', box).addEventListener('click', () => navigator.clipboard.writeText(ta.value).then(() => toast(UT('Copied'))));
  }
  $$('[data-ai-reply]').forEach(wireAi);

  // ---- copy buttons ----
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    const src = b.parentElement.querySelector('[data-copy-src]');
    navigator.clipboard.writeText(src.value || src.textContent.trim()).then(() => toast(UT('Copied')));
  });

  // ---- board ----
  const board = $('.board[data-crm]');
  const recount = () => board && $$('.col', board).forEach(c => { $('[data-col-n]', c).textContent = $$('.lcard', c).length; });
  if (!board) return;
  const dr = $('[data-drawer]'), sc = $('[data-scrim]');
  const close = () => { dr.classList.remove('open'); sc.classList.remove('open'); };
  const open = (card, preset) => {
    $('[data-drawer-title]', dr).textContent = $('h4', card).textContent.trim();
    const body = $('[data-drawer-body]', dr); body.innerHTML = ''; body.appendChild($('template', card).content.cloneNode(true));
    const f = $('form[data-crm-form]', body);
    if (preset) { const r = $(`[name=status][value="${preset}"]`, f); if (r) r.checked = true; }
    wireForm(f, card); wireAi($('[data-ai-reply]', body));
    dr.classList.add('open'); sc.classList.add('open');
    if (preset === 'lost') setTimeout(() => $('[name=lost_reason]', f).focus(), 50);
    if (preset === 'won') setTimeout(() => $('[name=deal_value]', f).focus(), 50);
  };
  let drag = null;
  board.addEventListener('dragstart', e => { drag = e.target.closest('.lcard'); if (drag) { drag.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; } });
  board.addEventListener('dragend', () => { drag && drag.classList.remove('dragging'); $$('.col.over').forEach(c => c.classList.remove('over')); });
  $$('.col', board).forEach(col => {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('over'); });
    col.addEventListener('dragleave', e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); });
    col.addEventListener('drop', async e => {
      e.preventDefault(); col.classList.remove('over');
      if (!drag || drag.parentElement === col) return;
      const st = col.dataset.col, card = drag;
      // Lost needs a reason, Won asks for the deal value: open the card instead of saving blindly
      if (st === 'lost' || st === 'won') { open(card, st); return; }
      const from = card.parentElement; col.insertBefore(card, $('.lcard', col)); recount();
      try { await post('/admin/leads/' + card.dataset.lead, { status: st }); toast(UT('Moved to {}', $('.col-h b', col).textContent.trim())); }
      catch { from.appendChild(card); recount(); toast(UT('Could not save, check the connection')); }
    });
  });
  board.addEventListener('click', e => {
    const c = e.target.closest('.lcard'); if (!c || e.target.closest('a')) return;
    open(c);
  });
  sc.addEventListener('click', close); $('[data-drawer-close]', dr).addEventListener('click', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();

/* Tasks: "Pick date…" shows a date field. Follow-up plans: add / remove steps, email steps show a body. */
(function () {
  document.querySelectorAll('[data-tk-due]').forEach(s => s.addEventListener('change', () => {
    const d = s.form.querySelector('[name=due_local]'); d.hidden = s.value !== 'custom'; d.required = s.value === 'custom';
  }));
  const f = document.querySelector('[data-seq]'); if (!f) return;
  const kindSync = row => {
    const email = row.querySelector('[data-seq-kind]').value === 'email';
    row.querySelector('textarea').hidden = !email;
    row.querySelector('[name=title]').placeholder = email ? UT('Email subject') : UT('What to do');
  };
  f.addEventListener('change', e => { if (e.target.matches('[data-seq-kind]')) kindSync(e.target.closest('.seq-row')); });
  f.addEventListener('click', e => {
    if (e.target.closest('[data-seq-del]')) { e.target.closest('.seq-row').remove(); return; }
    const add = e.target.closest('[data-seq-add]'); if (!add) return;
    const sec = add.closest('[data-stage]'), row = document.getElementById('seq-row').content.firstElementChild.cloneNode(true);
    row.querySelector('[name=stage]').value = sec.dataset.stage;
    sec.querySelector('.seq-rows').appendChild(row);
    const em = sec.querySelector('.seq-empty'); if (em) em.remove();
    row.querySelector('[name=title]').focus();
  });
})();

// Deal block: stage pills + "Fill in now"
(function () {
  document.querySelectorAll('.deal-steps input').forEach(r => r.addEventListener('change', () => {
    r.closest('.deal-steps').querySelectorAll('label').forEach(l => l.classList.toggle('on', l.contains(r) && r.checked));
  }));
  document.querySelectorAll('[data-open-deal]').forEach(b => b.addEventListener('click', () => {
    const f = b.closest('section').querySelector('.deal-f'); f.hidden = false; b.parentElement.remove();
  }));
  // Inbox: scroll to the newest message, Ctrl+Enter sends
  const box = document.querySelector('.ib-msgs'); if (box) box.scrollTop = box.scrollHeight;
  const ta = document.querySelector('.ib-reply textarea');
  if (ta) ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ta.form.requestSubmit(); });
})();
