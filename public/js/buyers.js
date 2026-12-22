/* Buyer tools: saved-search dialog, mortgage / rental-yield calculators, currency converter. Vanilla JS. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const LANG = document.body.dataset.lang || 'en';
  const track = (e, p) => { if (window.gwTrack) window.gwTrack(e, p || {}); else (window.dataLayer = window.dataLayer || []).push({ event: e, ...(p || {}) }); };

  // ---------- Saved search dialog ----------
  const sh = $('[data-alert]');
  if (sh) {
    const I = window.ALERT_I18N || {};
    const form = $('[data-al=form]', sh), msg = $('[data-al=msg]', sh), done = $('[data-al=done]', sh);
    let target = { path: location.pathname, search: location.search };
    const setOpen = o => { sh.hidden = !o; document.body.classList.toggle('ls-open', o); };
    const pickChannel = () => {
      const ch = (form.querySelector('input[name=channel]:checked') || {}).value;
      $$('[data-for]', form).forEach(el => { el.hidden = el.dataset.for !== ch; });
    };
    const first = form.querySelector('input[name=channel]');
    if (first) first.checked = true;
    pickChannel();
    form.addEventListener('change', e => { if (e.target.name === 'channel') pickChannel(); });
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-alert-open]');
      if (!b) return;
      e.preventDefault();
      target = { path: b.dataset.path || location.pathname, search: b.dataset.search != null ? b.dataset.search : location.search };
      form.hidden = false; done.hidden = true; msg.hidden = true;
      $('[data-al=label]', sh).textContent = '…'; $('[data-al=count]', sh).textContent = '';
      setOpen(true);
      const q = new URLSearchParams({ path: target.path, search: target.search, lang: LANG, cur: document.body.dataset.cur || 'THB' });
      fetch('/api/alerts/preview?' + q).then(r => r.json()).then(j => {
        $('[data-al=label]', sh).textContent = j.label;
        $('[data-al=count]', sh).textContent = j.count == null ? (I.watch || '') : (I.now || '') + j.count;
        $('[data-al=form] .al-freq', sh).hidden = !!j.watch;
      }).catch(() => {});
      track('alert_open');
    });
    sh.addEventListener('click', e => { if (e.target === sh || e.target.closest('[data-alert-close]')) setOpen(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sh.hidden) setOpen(false); });

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      if (data.channel === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email || '')) { msg.textContent = I.need_email; msg.className = 'form-ok err'; msg.hidden = false; return; }
      // open the messenger window now (before await) so popup blockers allow it
      const win = data.channel === 'telegram' || data.channel === 'line' ? window.open('about:blank', '_blank') : null;
      const btn = $('[data-al=submit]', form); btn.disabled = true;
      try {
        const r = await fetch('/api/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, path: target.path, search: target.search, lang: LANG, cur: document.body.dataset.cur || 'THB' }) });
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || I.err);
        track('alert_subscribe', { method: data.channel });
        form.hidden = true; done.hidden = false; done.innerHTML = '';
        const p = document.createElement('p'); p.className = 'lead small'; done.appendChild(p);
        if (data.channel === 'email') p.textContent = I.email_ok;
        else {
          p.textContent = data.channel === 'telegram' ? I.tg_ok : I.line_ok;
          if (j.code) { const c = document.createElement('div'); c.className = 'al-code'; c.textContent = j.code; done.appendChild(c); }
          const a = document.createElement('a'); a.className = 'btn btn-c full'; a.href = j.link; a.target = '_blank'; a.rel = 'noopener';
          a.textContent = data.channel === 'telegram' ? I.tg_btn : I.line_btn; done.appendChild(a);
          if (win) win.location = j.link;
        }
      } catch (err) {
        if (win) win.close();
        msg.textContent = err.message || I.err; msg.className = 'form-ok err'; msg.hidden = false;
      } finally { btn.disabled = false; }
    });
  }

  // ---------- Numbers ----------
  const fxEl = $('#fx-rates');
  const FX = fxEl ? JSON.parse(fxEl.textContent) : null;
  const fmt = (thb, cur) => {
    if (!FX || !cur || cur === 'THB') return '฿' + Math.round(thb).toLocaleString('en-US');
    const v = thb * (FX.rates[cur] || 1), sym = FX.sym[cur] || cur + ' ';
    return sym + Math.round(v).toLocaleString('en-US');
  };
  const num = (root, attr, k) => { const el = $(`[data-${attr}=${k}]`, root); return el ? (+el.value || 0) : 0; };
  const out = (root, k, v) => { const el = $(`[data-o=${k}]`, root); if (el) el.textContent = v; };

  // ---------- Mortgage ----------
  const m = $('[data-mortgage]');
  if (m) {
    const range = $('[data-m=down-range]', m), down = $('[data-m=down]', m);
    const run = () => {
      const price = num(m, 'm', 'price'), dp = Math.min(100, num(m, 'm', 'down')), rate = num(m, 'm', 'rate') / 100 / 12, n = Math.max(1, num(m, 'm', 'years') * 12);
      const cur = $('[data-m=cur]', m).value;
      const loan = price * (1 - dp / 100);
      const pay = rate ? loan * rate / (1 - Math.pow(1 + rate, -n)) : loan / n;
      const interest = pay * n - loan;
      out(m, 'monthly', fmt(pay, cur)); out(m, 'loan', fmt(loan, cur)); out(m, 'interest', fmt(Math.max(0, interest), cur));
      out(m, 'summary', LANG === 'ru'
        ? `Первый взнос ${fmt(price - loan, cur)}, затем ${n} платежей по ${fmt(pay, cur)}. Всего: ${fmt(price - loan + pay * n, cur)}.`
        : LANG === 'th' ? `เงินดาวน์ ${fmt(price - loan, cur)} จากนั้นผ่อน ${n} งวด งวดละ ${fmt(pay, cur)} รวมทั้งหมด ${fmt(price - loan + pay * n, cur)}`
        : `Down payment ${fmt(price - loan, cur)}, then ${n} payments of ${fmt(pay, cur)}. Total: ${fmt(price - loan + pay * n, cur)}.`);
    };
    range.addEventListener('input', () => { down.value = range.value; run(); });
    down.addEventListener('input', () => { range.value = down.value; });
    m.addEventListener('input', run); m.addEventListener('change', run); run();
  }

  // ---------- Rental yield ----------
  const y = $('[data-yield]');
  if (y) {
    const mode = () => ($('[data-y=mode]:checked', y) || {}).value || 'long';
    const run = () => {
      const short = mode() === 'short';
      $$('[data-long]', y).forEach(el => { el.hidden = short; });
      $$('[data-short]', y).forEach(el => { el.hidden = !short; });
      const price = num(y, 'y', 'price'), occ = Math.min(100, num(y, 'y', 'occ')) / 100;
      const grossYear = short ? num(y, 'y', 'night') * 365 * occ : num(y, 'y', 'rent') * 12 * occ;
      const costs = num(y, 'y', 'size') * num(y, 'y', 'cam') * 12 + grossYear * num(y, 'y', 'mgmt') / 100 + num(y, 'y', 'other');
      const net = grossYear - costs;
      out(y, 'gross', price ? (grossYear / price * 100).toFixed(1) + '%' : '—');
      out(y, 'net', price ? (net / price * 100).toFixed(1) + '%' : '—');
      out(y, 'income', fmt(net));
      out(y, 'payback', net > 0 ? (price / net).toFixed(1) + (({ ru: ' лет', th: ' ปี' })[LANG] || ' years') : '—');
    };
    y.addEventListener('change', e => {
      if (e.target.dataset.y === 'mode') { const mg = $('[data-y=mgmt]', y); mg.value = mode() === 'short' ? 25 : 10; const oc = $('[data-y=occ]', y); oc.value = mode() === 'short' ? 60 : 85; }
      run();
    });
    y.addEventListener('input', run); run();
  }

  // ---------- Currency converter ----------
  const f = $('[data-fx]');
  if (f && FX) {
    const grid = $('[data-o=fx]', f);
    const run = () => {
      const amount = num(f, 'f', 'amount'), from = $('[data-f=from]', f).value;
      const thb = amount / (FX.rates[from] || 1);
      grid.innerHTML = '';
      for (const c of Object.keys(FX.sym)) {
        if (c === from) continue;
        const d = document.createElement('div');
        const v = c === 'THB' ? thb : thb * FX.rates[c];
        d.innerHTML = '<span></span><b></b>';
        d.firstChild.textContent = c;
        d.lastChild.textContent = (FX.sym[c] || '') + (v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2));
        grid.appendChild(d);
      }
    };
    f.addEventListener('input', run); f.addEventListener('change', run); run();
  }
})();
