// Floating AI assistant (site visitors and CMS copilot). Config: window.GW_AI = { mode: 'site'|'admin', endpoint, name, avatar, greeting, chips[], lang, position, teaser, … }
(function () {
  const C = window.GW_AI;
  if (!C || document.querySelector('.gwai')) return;
  const RU = (C.lang || document.documentElement.lang || '').startsWith('ru');
  const TH = C.lang === 'th' && C.mode !== 'admin';
  const T = TH
    ? { open: 'ถาม AI', ph: 'พิมพ์คำถาม…', send: 'ส่ง', online: 'ผู้ช่วย AI · ตอบทันที', reset: 'เริ่มแชตใหม่', close: 'ปิด', note: 'AI อาจตอบผิดพลาดได้ โปรดตรวจสอบราคาและสถานะกับเอเจนต์', agent: 'คุยกับเอเจนต์', err: 'ตอบไม่ได้ในขณะนี้ กรุณาลองใหม่', more: 'ดู', mo: '/เดือน', sent: 'ส่งคำขอถึงเอเจนต์แล้ว ✓', beds: 'นอน', studio: 'สตูดิโอ' }
    : RU
    ? { open: 'Спросить AI', ph: 'Напишите вопрос…', send: 'Отправить', online: 'AI-помощник · отвечает сразу', reset: 'Новый диалог', close: 'Закрыть', note: 'AI может ошибаться. Цены и наличие уточняйте у агента.', agent: 'Написать агенту', err: 'Не получилось ответить. Попробуйте ещё раз.', more: 'Подробнее', mo: '/мес', sent: 'Заявка отправлена агенту ✓', beds: 'сп.', studio: 'студия' }
    : { open: 'Ask AI', ph: 'Type your question…', send: 'Send', online: 'AI assistant · replies instantly', reset: 'New chat', close: 'Close', note: 'AI can make mistakes. Check prices and availability with an agent.', agent: 'Talk to an agent', err: 'Could not answer. Please try again.', more: 'View', mo: '/mo', sent: 'Request sent to an agent ✓', beds: 'bd', studio: 'studio' };
  if (C.mode === 'admin') Object.assign(T, { online: 'CMS assistant', note: 'Changes are made only after your confirmation and are logged.', open: 'AI' });
  const store = C.mode === 'admin' ? localStorage : sessionStorage;
  const KEY = 'gwai_' + C.mode;
  let st; try { st = JSON.parse(store.getItem(KEY) || 'null'); } catch { st = null; }
  if (!st || !st.cid) st = { cid: newId(), items: [], open: false };
  function newId() { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^\w-]/g, '').slice(0, 36); }
  const save = () => { try { store.setItem(KEY, JSON.stringify({ ...st, items: st.items.slice(-60) })); } catch {} };

  // ---------- DOM ----------
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const SPARK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.1 6.4 6.4 2.1-6.4 2.1L12 19.5l-2.1-6.4L3.5 11l6.4-2.1z"/><path d="M19 15.5l.9 2.6 2.6.9-2.6.9L19 22.5l-.9-2.6-2.6-.9 2.6-.9z" opacity=".7"/></svg>';
  const root = h('div', 'gwai gwai-' + C.mode + ' gwai-' + (C.position || 'right') + (C.mobile === false ? ' gwai-nomob' : ''));
  const fab = h('button', 'gwai-fab'); fab.type = 'button'; fab.setAttribute('aria-label', T.open);
  fab.innerHTML = SPARK; fab.appendChild(h('span', 'gwai-fab-t', T.open));
  const teaser = h('div', 'gwai-teaser'); teaser.hidden = true;
  const panel = h('section', 'gwai-panel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', C.name); panel.hidden = true;
  const head = h('header', 'gwai-h');
  const ava = h('span', 'gwai-ava'); if (C.avatar && C.avatar.length <= 3) ava.textContent = C.avatar; else ava.innerHTML = SPARK;
  const ttl = h('div', 'gwai-ttl'); ttl.append(h('b', '', C.name), h('small', '', T.online));
  const bReset = h('button', 'gwai-ib'); bReset.type = 'button'; bReset.title = T.reset; bReset.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
  const bClose = h('button', 'gwai-ib'); bClose.type = 'button'; bClose.title = T.close; bClose.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  head.append(ava, ttl, bReset, bClose);
  const log = h('div', 'gwai-log'); log.setAttribute('aria-live', 'polite');
  const chips = h('div', 'gwai-chips');
  const form = h('form', 'gwai-f');
  const ta = h('textarea'); ta.rows = 1; ta.placeholder = T.ph; ta.maxLength = C.mode === 'admin' ? 8000 : 2000;
  const bSend = h('button', 'gwai-send'); bSend.type = 'submit'; bSend.setAttribute('aria-label', T.send);
  bSend.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3.4 20.4l17.5-7.5c.8-.4.8-1.5 0-1.9L3.4 3.6c-.7-.3-1.4.3-1.2 1l1.7 6.2c.1.4.4.6.8.7L12 12l-7.3.5c-.4 0-.7.3-.8.7l-1.7 6.2c-.2.7.5 1.3 1.2 1z"/></svg>';
  form.append(ta, bSend);
  const foot = h('div', 'gwai-ft'); foot.append(h('span', '', T.note));
  if (C.mode === 'site' && C.whatsapp) { const a = h('a', '', T.agent); a.href = 'https://wa.me/' + C.whatsapp; a.target = '_blank'; a.rel = 'noopener'; a.dataset.track = 'whatsapp'; foot.append(a); }
  panel.append(head, log, chips, form, foot);
  root.append(teaser, panel, fab);
  document.body.appendChild(root);

  // ---------- rendering ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^(https?:\/\/|\/(?!\/)|mailto:|tel:)/i.test(u) ? u : null;
  function md(src) {
    const lines = esc(src).split('\n'); let html = '', list = false;
    const inline = s => s
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => { const x = safeUrl(u.replace(/&amp;/g, '&')); return x ? `<a href="${esc(x)}"${/^https?:/.test(x) && !x.includes(location.host) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>` : t; })
      .replace(/(^|[\s(])((?:https?:\/\/)[^\s<)]+)/g, (m, p, u) => `${p}<a href="${u}" target="_blank" rel="noopener">${u.replace(/^https?:\/\//, '').slice(0, 40)}</a>`)
      .replace(/(^|[\s(])(\/(?:admin|buy|rent|ru|property|projects|areas|guide|about|contact|collections|list-your-property|compare)[\w\-/?=&%.]*)/g, (m, p, u) => `${p}<a href="${u}">${u}</a>`)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    for (const raw of lines) {
      const l = raw.trim(); const m = l.match(/^([-•*]|\d+[.)])\s+(.*)/);
      if (m) { if (!list) { html += '<ul>'; list = true; } html += '<li>' + inline(m[2]) + '</li>'; continue; }
      if (list) { html += '</ul>'; list = false; }
      if (!l) { html += '<p class="gap"></p>'; continue; }
      html += '<p>' + inline(l.replace(/^#{1,6}\s*/, '')) + '</p>';
    }
    return html + (list ? '</ul>' : '');
  }
  const fmt = n => '฿' + Math.round(n).toLocaleString('en-US');
  function cardEl(c) {
    const a = h('a', 'gwai-card'); a.href = c.url;
    const im = h('img'); im.src = c.img; im.alt = ''; im.loading = 'lazy'; a.append(im);
    const b = h('div', 'gwai-cb');
    b.append(h('b', 'gwai-ct', c.title || c.ref));
    const price = c.deal === 'rent' || (!c.price_thb && c.rent_thb_month) ? (c.rent_thb_month ? fmt(c.rent_thb_month) + T.mo : '') : (c.price_thb ? fmt(c.price_thb) : '');
    if (price) b.append(h('span', 'gwai-cp', price));
    const meta = [c.beds === 0 ? T.studio : c.beds ? c.beds + ' ' + T.beds : '', c.size_sqm ? c.size_sqm + ' m²' : '', c.area || ''].filter(Boolean).join(' · ');
    if (meta) b.append(h('small', '', meta));
    a.append(b); return a;
  }
  function bubble(item) {
    const w = h('div', 'gwai-m gwai-' + item.role);
    const t = h('div', 'gwai-t');
    if (item.role === 'user') t.textContent = item.text; else t.innerHTML = md(item.text || '');
    w.append(t);
    if (item.cards && item.cards.length) { const row = h('div', 'gwai-cards'); item.cards.slice(0, 8).forEach(c => row.append(cardEl(c))); w.append(row); }
    if (item.lead) w.append(h('div', 'gwai-ok', T.sent));
    return w;
  }
  function renderAll() {
    log.textContent = '';
    log.append(bubble({ role: 'assistant', text: C.greeting || '' }));
    st.items.forEach(i => log.append(bubble(i)));
    chips.textContent = '';
    if (!st.items.length) (C.chips || []).forEach(x => { const b = h('button', 'gwai-chip', x); b.type = 'button'; b.onclick = () => ask(x); chips.append(b); });
    scroll();
  }
  const scroll = () => { log.scrollTop = log.scrollHeight; };

  // ---------- open / close ----------
  function setOpen(v) {
    st.open = v; save();
    panel.hidden = !v; root.classList.toggle('on', v); teaser.hidden = true;
    document.documentElement.classList.toggle('gwai-lock', v && innerWidth < 640);
    if (v) { if (!log.childElementCount) renderAll(); setTimeout(() => ta.focus({ preventScroll: true }), 50); track('ai_chat_open', {}); }
  }
  fab.onclick = () => setOpen(panel.hidden);
  bClose.onclick = () => setOpen(false);
  bReset.onclick = () => { if (busy) return; st = { cid: newId(), items: [], open: true }; save(); renderAll(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) setOpen(false); });
  addEventListener('keydown', e => { if (C.mode === 'admin' && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setOpen(panel.hidden); } });
  if (st.open && innerWidth >= 640) setOpen(true);
  if (C.teaser && C.mode === 'site' && !st.items.length && !sessionStorage.getItem('gwai_teased')) {
    setTimeout(() => {
      if (!panel.hidden) return;
      sessionStorage.setItem('gwai_teased', '1');
      teaser.textContent = '';
      const x = h('button', 'gwai-tx', '×'); x.type = 'button'; x.onclick = e => { e.stopPropagation(); teaser.hidden = true; };
      teaser.append(h('span', '', (C.greeting || '').split(/(?<=[.!?])\s/)[0]), x);
      teaser.onclick = () => setOpen(true); teaser.hidden = false;
    }, C.teaser * 1000);
  }
  window.gwAI = { open: (q) => { setOpen(true); if (q) ask(q); } };
  document.addEventListener('click', e => { const a = e.target.closest('[data-ai-ask]'); if (a) { e.preventDefault(); window.gwAI.open(a.dataset.aiAsk || ''); } });

  // ---------- input ----------
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', e => { e.preventDefault(); const q = ta.value.trim(); if (q) { ta.value = ''; grow(); ask(q); } });

  function track(ev, p) { try { if (C.mode === 'site') (window.gwTrack || ((e, x) => (window.dataLayer = window.dataLayer || []).push({ event: e, ...x })))(ev, p); } catch {} }
  function attr() { try { const a = JSON.parse(localStorage.getItem('gw_attr') || '{}'); return Date.now() - (a.ts || 0) < 90 * 864e5 ? a : {}; } catch { return {}; } }

  let busy = false;
  async function ask(q) {
    if (busy) return;
    busy = true; root.classList.add('busy'); chips.textContent = '';
    const u = { role: 'user', text: q }; st.items.push(u); save();
    if (!log.childElementCount) renderAll(); else log.append(bubble(u));
    const item = { role: 'assistant', text: '', cards: [] };
    const el = bubble(item); const t = el.querySelector('.gwai-t');
    const status = h('div', 'gwai-st'); status.innerHTML = '<i></i><i></i><i></i>'; el.prepend(status);
    log.append(el); scroll();
    let cardsRow = null;
    const body = C.mode === 'admin'
      ? { cid: st.cid, message: q, page: location.pathname + location.search, page_title: document.title }
      : { cid: st.cid, message: q, lang: C.lang, page_url: location.href, listing_id: C.listingId || null, ...attr() };
    track('ai_chat_message', {});
    try {
      const r = await fetch(C.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
      if (!r.ok || !r.body) { let m = T.err; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = (chunk.match(/^event: (.*)$/m) || [])[1], dl = (chunk.match(/^data: (.*)$/m) || [])[1];
          if (!ev || dl == null) continue;
          let d; try { d = JSON.parse(dl); } catch { continue; }
          if (ev === 'text') { item.text += d; t.innerHTML = md(item.text); status.hidden = true; }
          else if (ev === 'tool') { status.hidden = false; status.dataset.l = d.label || ''; status.innerHTML = '<i></i><i></i><i></i><span></span>'; status.querySelector('span').textContent = (d.label || '') + '…'; }
          else if (ev === 'cards') { item.cards.push(...d); if (!cardsRow) { cardsRow = h('div', 'gwai-cards'); el.append(cardsRow); } d.forEach(c => cardsRow.append(cardEl(c))); }
          else if (ev === 'lead') { item.lead = true; el.append(h('div', 'gwai-ok', T.sent)); track('generate_lead', { lead_source: 'ai_bot' }); }
          else if (ev === 'error') { item.text += (item.text ? '\n\n' : '') + (d.message || T.err); t.innerHTML = md(item.text); }
          scroll();
        }
      }
    } catch (e) {
      item.text += (item.text ? '\n\n' : '') + (e.message || T.err); t.innerHTML = md(item.text);
    }
    status.remove();
    if (!item.text && !item.cards.length) { item.text = T.err; t.innerHTML = md(item.text); }
    if (!item.cards.length) delete item.cards;
    st.items.push(item); save();
    busy = false; root.classList.remove('busy'); scroll();
    if (!panel.hidden && innerWidth >= 640) ta.focus({ preventScroll: true });
  }
})();
