// Guided tours of the CMS with an animated mascot: one for the Basic view, one for Pro. Steps and texts:
// src/lib/admin-tour.js; GET /admin/tour.json gives the tour of the current view in the interface language.
// Starts by itself on the first visit (script data-auto="1"), restart: any [data-tour-start] button.
// The tour walks across pages: before a step on another page the guide "clicks" the menu item,
// the step index is kept in localStorage and the tour resumes after the page loads.
(() => {
  const me = document.currentScript;
  const AUTO = me && me.dataset.auto === '1';
  const LS = 'gt_state', LATER = 'gt_later';
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let cfg = null, steps = [], i = 0, root = null, typing = 0, busy = false, hidden = [];

  const phone = () => innerWidth <= 700;
  const U = k => cfg.ui[k] || k;

  async function load() {
    if (cfg) return cfg;
    const r = await fetch('/admin/tour.json', { credentials: 'same-origin' });
    if (!r.ok) throw new Error('tour');
    cfg = await r.json(); steps = cfg.steps; return cfg;
  }
  // hidden = steps whose target is missing on their page, so that the counter stays the same on the next pages
  const save = st => st ? localStorage.setItem(LS, JSON.stringify({ i: st.i, dir: st.dir || 1, tour: cfg.tour, v: cfg.version, hidden, t: Date.now() })) : localStorage.removeItem(LS);
  const saved = () => { try { const s = JSON.parse(localStorage.getItem(LS)); return s && s.tour && Date.now() - s.t < 30 * 60e3 ? s : null; } catch { return null; } };
  const done = () => fetch('/admin/tour', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done: 1, tour: cfg.tour }) }).catch(() => {});
  const here = p => p && location.pathname.replace(/\/+$/, '') === p.replace(/\/+$/, '');

  // ---------- mascot (inline SVG, coloured with the CMS accent = brand colour) ----------
  const MASCOT = `<svg class="gm" viewBox="0 0 130 124" aria-hidden="true">
    <ellipse class="gm-shadow" cx="62" cy="118" rx="30" ry="4.5"/>
    <g class="gm-body">
      <g class="gm-smoke"><circle cx="88" cy="14" r="4"/><circle cx="92" cy="8" r="3"/><circle cx="97" cy="3" r="2.2"/></g>
      <rect x="80" y="18" width="12" height="22" rx="3" class="gm-d"/>
      <path class="gm-d" d="M14 53 L59 15 Q62 12.6 65 15 L110 53 Q113 58 107 58 L17 58 Q11 58 14 53Z"/>
      <rect x="23" y="45" width="78" height="62" rx="17" class="gm-c"/>
      <rect x="44" y="99" width="12" height="11" rx="4" class="gm-d"/><rect x="68" y="99" width="12" height="11" rx="4" class="gm-d"/>
      <g class="gm-eyes"><ellipse cx="48" cy="71" rx="9" ry="10.5" fill="#fff"/><ellipse cx="76" cy="71" rx="9" ry="10.5" fill="#fff"/>
        <g class="gm-pupils"><circle cx="48" cy="72" r="4.6"/><circle cx="76" cy="72" r="4.6"/><circle cx="49.6" cy="70" r="1.5" fill="#fff"/><circle cx="77.6" cy="70" r="1.5" fill="#fff"/></g></g>
      <circle cx="37" cy="86" r="5" class="gm-cheek"/><circle cx="87" cy="86" r="5" class="gm-cheek"/>
      <path class="gm-smile" d="M54 87 Q62 95 70 87"/><ellipse class="gm-talk" cx="62" cy="90" rx="5.5" ry="4"/>
      <g class="gm-arm gm-arm-l"><path d="M26 80 Q14 88 12 99"/><circle cx="12" cy="101" r="5.2"/></g>
      <g class="gm-arm gm-arm-r"><path d="M98 80 L118 80"/><circle cx="121" cy="80" r="5.2"/></g>
    </g></svg>`;

  function build() {
    if (root) return root;
    root = document.createElement('div');
    root.className = 'gt';
    root.innerHTML = `<div class="gt-block"></div><div class="gt-hole" hidden></div><div class="gt-click" hidden></div>
      <div class="gt-card" role="dialog" aria-live="polite" aria-labelledby="gt-t">
        <div class="gt-m">${MASCOT}</div>
        <div class="gt-b"><button type="button" class="gt-x" data-gt="skip" aria-label="${U('close')}">×</button>
          <b class="gt-t" id="gt-t"></b><p class="gt-p"></p>
          <div class="gt-f"><span class="gt-n"></span><span class="gt-acts"></span></div>
          <div class="gt-bar"><i></i></div></div></div>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-gt]'); if (!b) return;
      const a = b.dataset.gt;
      if (a === 'next') go(i + 1); else if (a === 'back') go(i - 1, -1);
      else if (a === 'skip') close(true); else if (a === 'finish') close(true);
      else if (a === 'start') { root.classList.remove('invite'); go(0); }
      else if (a === 'later') { sessionStorage.setItem(LATER, '1'); close(false); }
      else if (a === 'never') close(true);
    });
    document.addEventListener('keydown', onKey);
    addEventListener('resize', () => { if (!root || root.hidden || root.classList.contains('invite')) return; const el = findTarget(steps[i] || {}); if (el) spot(el); place(el); }, { passive: true });
    return root;
  }
  function onKey(e) {
    if (!root || root.hidden || root.classList.contains('invite')) return;
    if (e.key === 'Escape') close(true);
    else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !e.target.closest('.gt button'))) { e.preventDefault(); go(i + 1); }
    else if (e.key === 'ArrowLeft') go(i - 1, -1);
  }

  // ---------- which steps can be shown to this person ----------
  const navLink = k => $(`.sb a[data-k="${k}"]`);
  const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const findTarget = st => {
    if (!st.target) return null;
    for (const sel of st.target.split(/,\s*/)) { const el = [...document.querySelectorAll(sel)].find(visible); if (el) return el; }
    return null;
  };
  // A step is allowed when its menu item exists (rights); on its own page the target must exist too
  const allowed = st => !st.nav || !!navLink(st.nav);
  const showable = st => {
    if (!allowed(st)) return false;
    if (!st.target || (st.path && !here(st.path))) return true;
    const ok = !!findTarget(st);
    hidden = hidden.filter(id => id !== st.id); if (!ok) hidden.push(st.id);
    return ok;
  };

  async function go(n, dir = 1) {
    if (busy) return; busy = true;
    try {
      while (n >= 0 && n < steps.length && !showable(steps[n])) n += dir;
      if (n < 0) { n = 0; while (n < steps.length && !showable(steps[n])) n++; }
      if (n >= steps.length) { busy = false; return close(true); }
      const st = steps[n];
      if (st.path && !here(st.path)) { await travel(st, n, dir); return; }
      i = n; save({ i }); await show(st);
    } finally { busy = false; }
  }

  // Leave for another page: point at the menu item, "click" it, then open the page
  async function travel(st, n, dir) {
    save({ i: n, dir });
    build(); root.hidden = false; root.classList.remove('invite');
    const link = st.nav && navLink(st.nav);
    if (link && !RM) {
      setText(U('opening') + ': ' + ($('.t', link) || link).textContent.trim(), '', true);
      link.scrollIntoView({ block: 'nearest', inline: 'center' });
      await spot(link); pose('point'); place(link);
      await wait(650);
      const r = link.getBoundingClientRect(), c = $('.gt-click', root);
      c.style.left = r.left + r.width / 2 + 'px'; c.style.top = r.top + r.height / 2 + 'px';
      c.hidden = false; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
      await wait(450);
    }
    location.href = st.path;
  }

  async function show(st) {
    build(); root.hidden = false; root.classList.remove('invite');
    document.documentElement.classList.add('gt-on');
    const el = findTarget(st);
    if (el && !el.closest('.tb')) {
      const r = el.getBoundingClientRect();
      const tall = r.height > innerHeight * (phone() ? .3 : .6), topOk = r.top >= 70 && r.top < innerHeight * (phone() ? .2 : .55);
      if (tall ? !topOk : (r.top < 70 || r.bottom > floor(el) - 20)) { if (tall) scrollBy({ top: r.top - 90, behavior: RM ? 'auto' : 'smooth' }); else el.scrollIntoView({ block: 'center', behavior: RM ? 'auto' : 'smooth' }); await wait(RM ? 0 : 450); }
    }
    root.classList.toggle('center', !el);
    render(); // first the text: the size of the bubble decides how much of a big target can stay lit
    await spot(el); place(el);
    pose(st.pose || (el ? 'point' : 'wave'));
    if (st.final) confetti();
  }

  function render() {
    const st = steps[i]; if (!st) return;
    const list = steps.filter(s => allowed(s) && !hidden.includes(s.id)), pos = list.indexOf(st) + 1;
    $('.gt-n', root).textContent = pos + ' ' + U('of') + ' ' + list.length;
    $('.gt-bar i', root).style.width = (pos / list.length * 100) + '%';
    $('.gt-acts', root).innerHTML = st.final
      ? `<button type="button" class="btn sm" data-gt="finish">${U('done')}</button>`
      : (pos > 1 ? `<button type="button" class="btn ghost sm" data-gt="back">${U('back')}</button>` : `<button type="button" class="btn ghost sm" data-gt="skip">${U('skip')}</button>`) +
        `<button type="button" class="btn sm" data-gt="next">${U('next')}</button>`;
    setText(st.title, (phone() && st.phone) || st.body);
    const nb = $('[data-gt="next"], [data-gt="finish"]', root); if (nb) nb.focus({ preventScroll: true });
  }

  // The text appears letter by letter; the rest is already there, invisible, so the bubble doesn't grow
  function setText(title, body, quick) {
    $('.gt-t', root).textContent = title;
    const p = $('.gt-p', root); clearInterval(typing);
    p.hidden = !body;
    if (RM || quick || !body) { p.textContent = body; root.classList.remove('talk'); return; }
    let k = 0; root.classList.add('talk');
    const on = document.createElement('span'), off = document.createElement('span'); off.className = 'gt-off'; off.textContent = body;
    p.replaceChildren(on, off);
    typing = setInterval(() => {
      k += 2; on.textContent = body.slice(0, k); off.textContent = body.slice(k);
      if (k >= body.length) { clearInterval(typing); root.classList.remove('talk'); }
    }, 14);
  }

  function pose(p) {
    const m = $('.gm', root); if (!m) return;
    m.classList.remove('wave', 'point', 'think', 'cheer', 'hop'); void m.offsetWidth;
    m.classList.add(p, 'hop');
  }

  const vw = () => Math.min(innerWidth, document.documentElement.clientWidth || innerWidth, (window.visualViewport && visualViewport.width) || innerWidth);

  // Lower edge of the free area: on phones the menu lies along the bottom of the screen
  const floor = el => { const sb = $('.sb'), t = sb && !(el && el.closest('.sb')) ? sb.getBoundingClientRect().top : 0; return t > innerHeight / 2 ? t : innerHeight; };
  const GAP = 12, PAD = 6;
  // The lit part of the target. When the bubble fits neither beside nor above a big target, the target is lit
  // only as far down as the bubble allows, so the bubble never covers what it explains.
  function lit(el) {
    const r = el.getBoundingClientRect(), W = vw(), H = floor(el), card = $('.gt-card', root);
    const cw = card.offsetWidth, need = card.offsetHeight + 2 * GAP;
    const top = Math.max(4, r.top - PAD), left = Math.max(4, r.left - PAD), right = Math.min(W - 4, r.right + PAD);
    let bottom = Math.min(H - 4, r.bottom + PAD);
    const beside = !phone() && (W - right >= cw + 2 * GAP || left >= cw + 2 * GAP);
    if (!beside && top < need && H - bottom < need) bottom = Math.max(top + 56, H - need);
    return { top, left, right, bottom, width: Math.max(24, right - left), height: Math.max(24, bottom - top) };
  }

  // Spotlight: a rounded hole over the target, the rest of the screen is dimmed
  async function spot(el) {
    const h = $('.gt-hole', root);
    if (!el) { h.hidden = true; root.classList.add('dim'); return; }
    root.classList.remove('dim');
    const r = lit(el);
    h.hidden = false;
    Object.assign(h.style, { top: r.top + 'px', left: r.left + 'px', width: r.width + 'px', height: r.height + 'px' });
    h.dataset.big = (r.width * r.height > vw() * innerHeight * .25) ? '1' : '';
    await wait(RM ? 0 : 120);
  }

  // Put the mascot + bubble next to the target, mascot on the side facing it, arm and eyes aimed at it
  function place(el) {
    el = el || findTarget(steps[i] || {});
    const card = $('.gt-card', root), W = vw(), cw = card.offsetWidth, ch = card.offsetHeight;
    let x = (W - cw) / 2, y = (innerHeight - ch) / 2, r = null;
    if (el) {
      r = lit(el);
      const H = floor(el), cx = r.left + r.width / 2 - cw / 2, cy = r.top + r.height / 2 - ch / 2;
      const opts = phone() ? [] : [[r.right + GAP, cy, W - r.right >= cw + 2 * GAP], [r.left - GAP - cw, cy, r.left >= cw + 2 * GAP]];
      opts.push([cx, r.bottom + GAP, H - r.bottom >= ch + 2 * GAP], [cx, r.top - GAP - ch, r.top >= ch + 2 * GAP], [cx, H - ch - GAP, true]);
      [x, y] = opts.find(o => o[2]);
      x = Math.max(GAP, Math.min(W - cw - GAP, x)); y = Math.max(GAP, Math.min(H - ch - GAP, y));
    }
    card.style.setProperty('--x', x + 'px'); card.style.setProperty('--y', y + 'px');
    aim(r, x, y, cw, ch);
  }
  function aim(r, x, y, cw, ch) {
    const card = $('.gt-card', root), m = $('.gm', root);
    if (!r) { card.classList.remove('rev'); m.style.setProperty('--aim', '60deg'); m.style.setProperty('--px', '0px'); m.style.setProperty('--py', '0px'); return; }
    const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
    const rev = tx > x + cw / 2; card.classList.toggle('rev', rev);
    const mw = $('.gt-m', root).offsetWidth || 96;
    const mx = rev ? x + cw - mw / 2 : x + mw / 2, my = y + 50;
    let dx = tx - mx; const dy = ty - my;
    if (!rev) dx = -dx; // mascot is mirrored when it stands on the left
    const ang = Math.max(-80, Math.min(80, Math.atan2(dy, Math.abs(dx) < 1 ? 1 : dx) * 180 / Math.PI));
    m.style.setProperty('--aim', ang + 'deg');
    const d = Math.hypot(dx, dy) || 1;
    m.style.setProperty('--px', (dx / d * 3).toFixed(1) + 'px'); m.style.setProperty('--py', (dy / d * 3).toFixed(1) + 'px');
  }

  function confetti() {
    if (RM) return;
    const box = document.createElement('div'); box.className = 'gt-confetti';
    const cs = ['var(--acc)', 'var(--teal)', '#f0a500', '#3a7bd5', '#fff'];
    for (let k = 0; k < 70; k++) {
      const s = document.createElement('i');
      s.style.left = Math.random() * 100 + '%'; s.style.background = cs[k % cs.length];
      s.style.setProperty('--d', (1.6 + Math.random() * 1.6) + 's'); s.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
      s.style.animationDelay = (Math.random() * .5) + 's';
      box.appendChild(s);
    }
    document.body.appendChild(box); setTimeout(() => box.remove(), 4000);
  }

  function close(markDone) {
    clearInterval(typing); save(null);
    if (markDone) done();
    if (!root) return;
    root.classList.add('out');
    document.documentElement.classList.remove('gt-on');
    setTimeout(() => { root.hidden = true; root.classList.remove('out'); }, RM ? 0 : 260);
  }

  // First visit: the mascot pops up in the corner and offers the tour
  function invite() {
    build(); root.hidden = false; root.classList.add('invite'); root.classList.remove('center', 'dim');
    $('.gt-hole', root).hidden = true;
    $('.gt-n', root).textContent = ''; $('.gt-bar i', root).style.width = '0';
    $('.gt-acts', root).innerHTML = `<button type="button" class="gt-never" data-gt="never">${U('never')}</button><button type="button" class="btn ghost sm" data-gt="later">${U('later')}</button><button type="button" class="btn sm" data-gt="start">${U('start')}</button>`;
    setText(steps[0].title, U('invite'));
    const card = $('.gt-card', root); card.classList.remove('rev'); card.style.removeProperty('--x'); card.style.removeProperty('--y');
    pose('wave');
  }

  async function start(n = 0) {
    try { await load(); } catch { return; }
    hidden = []; i = n; go(n);
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-tour-start]'); if (!b) return;
    e.preventDefault();
    const menu = document.querySelector('[data-me-menu]'); if (menu) menu.hidden = true;
    const hdr = document.querySelector('[data-hdr]'); if (hdr && !hdr.hidden) { const c = hdr.querySelector('[data-hdr-close]'); if (c) c.click(); }
    sessionStorage.removeItem(LATER); start(0);
  });

  // Resume after a page change, or offer the tour on the first visit
  (async () => {
    const st = saved();
    if (st) {
      try { await load(); } catch { return; }
      if (st.tour === cfg.tour && st.v === cfg.version) { i = st.i; hidden = st.hidden || []; go(st.i, st.dir); return; }
      save(null); // the view was switched halfway: the other view has its own tour
    }
    if (AUTO && !sessionStorage.getItem(LATER) && !/\/admin\/(setup|login|invite)/.test(location.pathname)) {
      try { await load(); } catch { return; }
      await wait(700); invite();
    }
  })();

  window.gwTour = { start };
})();
