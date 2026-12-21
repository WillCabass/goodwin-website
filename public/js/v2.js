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
    b.textContent = document.body.dataset.lang === 'ru' ? 'Читать полностью' : 'Read more';
    b.onclick = () => { d.classList.remove('clamp'); b.remove(); };
    d.after(b);
  });

})();
