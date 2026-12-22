/* Behaviour shared by the CMS and the CRM: theme, "are you sure?" dialog, short messages. */
(() => {
  const root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)');
  const get = () => { try { return localStorage.getItem('gw_theme') || 'light'; } catch { return 'light'; } };

  // ---- theme: Light / Dark / Auto in the account menu, moon button in the top bar ----
  const apply = v => {
    root.dataset.theme = v === 'auto' ? (dark.matches ? 'dark' : 'light') : v;
    document.querySelectorAll('[data-theme-seg] button').forEach(b => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  };
  const set = v => { try { localStorage.setItem('gw_theme', v); } catch {} apply(v); };
  document.addEventListener('click', e => {
    const s = e.target.closest('[data-theme-seg] button'); if (s) return set(s.dataset.v);
    if (e.target.closest('[data-theme-toggle]')) set(root.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  dark.addEventListener('change', () => { if (get() === 'auto') apply('auto'); });
  apply(get());

  // ---- short message at the bottom ----
  window.uiToast = (text, bad) => {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : ''); t.setAttribute('role', bad ? 'alert' : 'status'); t.textContent = text;
    document.body.appendChild(t); setTimeout(() => t.remove(), 5200);
  };

  // ---- confirmation: data-confirm="Question?" on a form, a button or a link ----
  window.uiConfirm = (text, danger = true) => new Promise(done => {
    const d = document.createElement('dialog'); d.className = 'dlg ask';
    const p = document.createElement('p'), a = document.createElement('div'), no = document.createElement('button'), yes = document.createElement('button');
    p.id = 'ask-t'; p.textContent = text; d.setAttribute('aria-labelledby', 'ask-t'); a.className = 'dlg-a';
    no.type = yes.type = 'button'; no.className = 'btn ghost'; yes.className = danger ? 'btn danger' : 'btn'; no.textContent = UT('Cancel'); yes.textContent = UT('Yes, continue');
    a.append(no, yes); d.append(p, a); document.body.appendChild(d);
    let ok = false;
    no.onclick = () => d.close(); yes.onclick = () => { ok = true; d.close(); };
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); done(ok); });
    d.showModal(); no.focus();
  });
  const passed = new WeakSet();
  document.addEventListener('submit', async e => {
    const f = e.target, by = e.submitter;
    const src = by && by.dataset.confirm ? by : f.dataset.confirm ? f : null;
    if (!src || passed.has(f)) { passed.delete(f); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (await window.uiConfirm(src.dataset.confirm)) { passed.add(f); f.requestSubmit(by || undefined); }
  }, true);
  document.addEventListener('click', async e => {
    const a = e.target.closest('a[data-confirm]'); if (!a) return;
    e.preventDefault(); if (await window.uiConfirm(a.dataset.confirm)) location.href = a.href;
  });
})();
