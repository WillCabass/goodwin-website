/* Goodwin v2 — motion & small UI helpers. Functional logic (leads, favorites, compare, maps) stays in site.js. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  document.documentElement.classList.remove('no-js');

  // header: transparent over the dark hero, solid after scrolling; reading progress bar
  const hd = $('.hd'), prog = $('.prog');
  const onScroll = () => {
    const y = window.scrollY;
    hd && hd.classList.toggle('solid', y > 24);
    if (prog) {
      const h = document.documentElement.scrollHeight - innerHeight;
      prog.style.transform = `scaleX(${h > 0 ? Math.min(1, y / h) : 0})`;
    }
  };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // reveal on scroll
  const reveal = $$('.r');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    reveal.forEach(el => io.observe(el));
  } else reveal.forEach(el => el.classList.add('in'));

  // stagger children: <div data-stagger> → each child gets .r with a delay
  $$('[data-stagger]').forEach(box => Array.from(box.children).forEach((c, i) => { c.style.setProperty('--d', (Math.min(i, 8) * 0.06) + 's'); }));

  // spotlight that follows the cursor on cards
  document.addEventListener('pointermove', e => {
    const c = e.target.closest && e.target.closest('.spot'); if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, { passive: true });

  // count-up numbers: <b data-count="1234">
  const fmt = n => n.toLocaleString('en-US');
  const cnt = $$('[data-count]');
  if (cnt.length && 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io2 = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return; io2.unobserve(e.target);
      const el = e.target, to = +el.dataset.count, pre = el.dataset.pre || '', suf = el.dataset.suf || '', t0 = performance.now();
      const step = t => { const k = Math.min(1, (t - t0) / 1200), v = Math.round(to * (1 - Math.pow(1 - k, 3))); el.textContent = pre + fmt(v) + suf; if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }), { threshold: .4 });
    cnt.forEach(el => io2.observe(el));
  }

  // mobile menu / filters
  document.addEventListener('click', e => {
    if (e.target.closest('[data-menu]')) document.body.classList.toggle('menu-open');
    if (e.target.closest('[data-filters-toggle]')) document.body.classList.toggle('filters-open');
  });

  // long description: "show more"
  $$('[data-clamp]').forEach(d => {
    if (d.scrollHeight < 380) return;
    d.classList.add('clamp');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.style.marginTop = '12px';
    b.textContent = ({ ru: 'Читать полностью', th: 'อ่านเพิ่มเติม' })[document.body.dataset.lang] || 'Read more';
    b.onclick = () => { d.classList.remove('clamp'); b.remove(); };
    d.after(b);
  });

})();

// ---- Search filter bar: one open dropdown at a time; bottom sheet on phones ----
(() => {
  const dds = Array.from(document.querySelectorAll('[data-dd]')); if (!dds.length) return;
  const close = () => { dds.forEach(d => d.classList.remove('open')); document.body.classList.remove('dd-open'); };
  dds.forEach(dd => {
    dd.querySelector('[data-dd-btn]').addEventListener('click', e => {
      e.stopPropagation(); const was = dd.classList.contains('open'); close();
      if (!was) {
        dd.classList.add('open'); document.body.classList.add('dd-open');
        // keep the panel on screen: align it to the button's right edge when it would stick out
        const pan = dd.querySelector('[data-dd-pan]'); pan.style.left = ''; pan.style.right = '';
        if (getComputedStyle(pan).position === 'absolute' && pan.getBoundingClientRect().right > document.documentElement.clientWidth - 8) { pan.style.left = 'auto'; pan.style.right = '0'; }
      }
    });
    dd.querySelector('[data-dd-pan]').addEventListener('click', e => e.stopPropagation());
    dd.querySelectorAll('[data-dd-close]').forEach(b => b.addEventListener('click', close));
    dd.querySelectorAll('[data-dd-clear]').forEach(b => b.addEventListener('click', () => {
      dd.querySelectorAll('input[type=checkbox]').forEach(i => { i.checked = false; });
      dd.querySelectorAll('input[type=radio][value=""]').forEach(i => { i.checked = true; });
      dd.querySelectorAll('select,input[type=number]').forEach(i => { i.value = ''; });
      dd.closest('form').requestSubmit();
    }));
    // a single choice (area) applies at once
    dd.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('change', () => r.form.requestSubmit()));
  });
  document.addEventListener('click', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  const scrim = document.querySelector('[data-dd-scrim]'); if (scrim) scrim.addEventListener('click', close);
})();

// ---- Sideways scrolling (filter bar, compare table): .can-l / .can-r on the parent show fades and a hint ----
(() => {
  const paint = el => {
    const max = el.scrollWidth - el.clientWidth, p = el.parentElement;
    p.classList.toggle('can-l', max > 4 && el.scrollLeft > 4);
    p.classList.toggle('can-r', max > 4 && el.scrollLeft < max - 4);
    p.parentElement.classList.toggle('scrolls', max > 4);
  };
  const init = el => {
    if (el.dataset.hs) return; el.dataset.hs = 1;
    el.addEventListener('scroll', () => paint(el), { passive: true });
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(() => paint(el)); ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild); }
    paint(el);
  };
  const all = () => document.querySelectorAll('[data-hscroll]').forEach(init);
  all();
  const cl = document.getElementById('client-list'); // the compare table arrives by fetch
  if (cl) new MutationObserver(all).observe(cl, { childList: true });
})();

// ---- Floating "Send request" button opens a lead form sheet ----
(() => {
  const sh = document.querySelector('[data-lsheet]'); if (!sh) return;
  const set = o => { sh.hidden = !o; document.body.classList.toggle('ls-open', o); if (o) { const i = sh.querySelector('input[name=name]'); if (i) setTimeout(() => i.focus(), 200); } };
  document.querySelectorAll('[data-lsheet-open]').forEach(b => b.addEventListener('click', () => set(true)));
  sh.addEventListener('click', e => { if (e.target === sh || e.target.closest('[data-lsheet-close]')) set(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sh.hidden) set(false); });
})();

// Home: the compact search bar slides in under the header once the hero search scrolls away
(() => {
  const fix = document.querySelector('[data-sbar-fix]'), hero = document.querySelector('.hero form[data-searchbar]');
  if (!fix || !hero || !('IntersectionObserver' in window)) return;
  // On phones the header + this bar + the bottom request bar took a third of the screen:
  // there the bar hides while scrolling down and comes back on scroll up.
  let past = false, up = true, lastY = scrollY;
  const phone = matchMedia('(max-width:760px)');
  const apply = () => {
    const on = past && (up || !phone.matches);
    fix.classList.toggle('on', on); fix.setAttribute('aria-hidden', on ? 'false' : 'true'); fix.inert = !on;
  };
  new IntersectionObserver(([e]) => { past = !e.isIntersecting && e.boundingClientRect.top < 0; apply(); }).observe(hero);
  addEventListener('scroll', () => {
    const y = scrollY; if (Math.abs(y - lastY) < 8) return;
    const u = y < lastY; lastY = y; if (u !== up) { up = u; apply(); }
  }, { passive: true });
})();
