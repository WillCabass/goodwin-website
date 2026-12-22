/* Goodwin CMS v2 — UI layer on top of admin.js (photos, tabs, coordinates stay there). */
(function () {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const fmt = n => '฿' + Number(n).toLocaleString('en-US');

  // ---- light / dark theme ----
  const root = document.documentElement;
  $$('[data-theme-toggle]').forEach(b => b.addEventListener('click', () => {
    const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = t; localStorage.setItem('gw_theme', t);
  }));

  // ---- filter selects submit on change ----
  $$('form[data-autosubmit]').forEach(f => f.addEventListener('change', e => { if (e.target.matches('select')) f.submit(); }));

  // ---- instant client-side filter for rows/cards ----
  $$('[data-filter-rows]').forEach(inp => inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase();
    $$('[data-filter-text]').forEach(el => { el.hidden = q && !el.dataset.filterText.includes(q); });
    $$('[data-col]').forEach(c => { const n = $('[data-col-n]', c); if (n) n.textContent = $$('.lcard:not([hidden])', c).length; });
  }));

  // ---- list / grid, board / table toggles (remembered) ----
  $$('[data-view-toggle]').forEach(vt => {
    const key = vt.dataset.key || 'gw_view_' + location.pathname;
    const set = v => {
      $$('[data-v]', vt).forEach(b => b.classList.toggle('on', b.dataset.v === v));
      $$('[data-view]').forEach(p => { p.hidden = p.dataset.view !== v; });
      localStorage.setItem(key, v);
    };
    vt.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) set(b.dataset.v); });
    const saved = localStorage.getItem(key);
    if (saved && $(`[data-v="${saved}"]`, vt)) set(saved);
  });

  // ---- settings: Tilda-like tabs on the left ----
  const setForm = $('[data-settings]');
  if (setForm) {
    const show = k => {
      if (!$(`[data-set-pane="${k}"]`)) k = $('[data-set-pane]').dataset.setPane;
      sessionStorage.setItem('gw_set_tab', k);
      $$('[data-set-pane]').forEach(p => p.hidden = p.dataset.setPane !== k);
      $$('[data-set-tab]').forEach(a => a.classList.toggle('on', a.dataset.setTab === k));
    };
    addEventListener('hashchange', () => show(location.hash.slice(1)));
    show(location.hash.slice(1) || sessionStorage.getItem('gw_set_tab') || '');
    $$('[data-jump]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); const t = $(a.getAttribute('href')); t && t.scrollIntoView({ behavior: 'smooth', block: 'start' }); const i = t && $('input', t); i && setTimeout(() => i.focus(), 300); }));
  }

  // ---- unsaved changes → save bar ----
  $$('form[data-dirty]').forEach(f => {
    const bar = $('.savebar', f), st = $('[data-save-state]', f);
    const mark = () => { bar && bar.classList.add('show'); if (st) st.textContent = UT('Unsaved changes'); };
    f.addEventListener('input', mark); f.addEventListener('change', mark);
    const rs = $('[data-reset]', f); if (rs) rs.addEventListener('click', () => setTimeout(() => bar.classList.remove('show')));
    document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); f.requestSubmit ? f.requestSubmit() : f.submit(); } });
  });

  // ---- listing editor: scroll spy, counters, live preview, SERP ----
  const spy = $('[data-spy]');
  if (spy && 'IntersectionObserver' in window) {
    const links = $$('a', spy);
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-30% 0px -60% 0px' });
    links.forEach(a => { const s = $(a.getAttribute('href')); s && io.observe(s); });
  }
  $$('[data-count-for]').forEach(c => {
    const inp = $(`[name="${c.dataset.countFor}"]`); if (!inp) return;
    const max = +c.dataset.max;
    const upd = () => { const n = inp.value.length; c.textContent = n + ' / ' + max; c.classList.toggle('over', n > max); };
    inp.addEventListener('input', upd); upd();
  });
  const prev = $('[data-prev]');
  if (prev) {
    const f = prev.closest('form');
    const upd = () => {
      const v = k => (f.elements[k] && f.elements[k].value || '').trim();
      const deal = (f.querySelector('[name=deal]:checked') || {}).value;
      $('[data-prev-title]', prev).textContent = v('title_en') || UT('Title');
      $('[data-prev-price]', prev).textContent = deal === 'rent' ? (v('price_rent') ? fmt(v('price_rent').replace(/\D/g, '')) + UT('/mo') : '—') : (v('price_sale') ? fmt(v('price_sale').replace(/\D/g, '')) : '—');
      const serp = $('[data-serp][data-base]');
      if (serp) {
        $('.u', serp).textContent = serp.dataset.base + (v('slug') || '…');
        $('.t', serp).textContent = (v('meta_title') || v('title_en') + (v('ref') ? ' — ' + v('ref') : '')).slice(0, 65) + ' | Goodwin Properties';
        $('.d', serp).textContent = (v('meta_description') || v('description_en')).slice(0, 160) || UT('Description of the listing…');
      }
      const ac = $('[data-amen-count]'); if (ac) ac.textContent = $$('[name=amenities]:checked', f).length;
    };
    f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
  }

  // ---- leads: drag between columns + details drawer ----
  const board = $('.board:not([data-crm])');
  if (board) {
    let drag = null;
    board.addEventListener('dragstart', e => { drag = e.target.closest('.lcard'); if (drag) { drag.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; } });
    board.addEventListener('dragend', () => { drag && drag.classList.remove('dragging'); $$('.col.over').forEach(c => c.classList.remove('over')); });
    $$('.col', board).forEach(col => {
      col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('over'); });
      col.addEventListener('dragleave', e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); });
      col.addEventListener('drop', async e => {
        e.preventDefault(); col.classList.remove('over');
        if (!drag || drag.parentElement === col) return;
        const from = drag.parentElement; col.insertBefore(drag, $('.lcard', col)); recount();
        const body = new URLSearchParams({ status: col.dataset.col, assigned_to: drag.dataset.assigned || '', note: drag.dataset.note || '' });
        try { await fetch('/admin/leads/' + drag.dataset.lead, { method: 'POST', body }); toast(UT('Moved to {}', $('.col-h b', col).textContent.trim())); }
        catch { from.appendChild(drag); recount(); alert(UT('Could not save, check the connection')); }
      });
    });
    const recount = () => $$('.col', board).forEach(c => { $('[data-col-n]', c).textContent = $$('.lcard', c).length; });
    const dr = $('[data-drawer]'), sc = $('[data-scrim]');
    const close = () => { dr.classList.remove('open'); sc.classList.remove('open'); };
    board.addEventListener('click', e => {
      const c = e.target.closest('.lcard'); if (!c || e.target.closest('a')) return;
      $('[data-drawer-title]', dr).textContent = $('h4', c).textContent;
      const b = $('[data-drawer-body]', dr); b.innerHTML = ''; b.appendChild($('template', c).content.cloneNode(true));
      dr.classList.add('open'); sc.classList.add('open');
    });
    sc.addEventListener('click', close); $('[data-drawer-close]', dr).addEventListener('click', close);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  }

  // ---- toast ----
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  // ---- command palette (Ctrl/Cmd + K) ----
  const box = $('[data-pal-box]');
  if (box) {
    const inp = $('[data-pal-input]', box), list = $('[data-pal-list]', box);
    const PAGES = [[UT('Dashboard'), '/admin'], [UT('Listings'), '/admin/listings'], [UT('Add listing'), '/admin/listings/new'], [UT('Drafts'), '/admin/listings?status=draft'], [UT('Projects'), '/admin/projects'], [UT('Add project'), '/admin/projects/new'], [UT('Areas & SEO'), '/admin/areas'], [UT('Leads'), '/admin/leads'], [UT('New leads'), '/admin/leads?status=new'], [UT('Team'), '/admin/users'], [UT('Settings'), '/admin/settings'], [UT('Settings · Forms & leads'), '/admin/settings#forms'], [UT('Settings · Analytics'), '/admin/settings#analytics'], [UT('Settings · SEO'), '/admin/settings#seo'], [UT('Install on your phone'), '/admin/app'], [UT('Support'), '/admin/support'], [UT('Open website'), '/']]
      // Basic mode: jump only to the pages of the short menu
      .filter(([, href]) => document.body.dataset.uiMode !== 'basic' || !/^\/admin\/(projects|areas|users|settings)/.test(href));
    let items = [], sel = 0, timer;
    const draw = () => {
      list.innerHTML = '';
      let grp = '';
      items.forEach((it, i) => {
        if (it.g !== grp) { grp = it.g; const g = document.createElement('div'); g.className = 'grp'; g.textContent = grp; list.appendChild(g); }
        const a = document.createElement('a'); a.href = it.href; a.textContent = it.label; if (i === sel) a.className = 'on';
        if (it.sub) { const s = document.createElement('small'); s.textContent = it.sub; a.appendChild(s); }
        list.appendChild(a);
      });
    };
    const search = () => {
      const q = inp.value.trim().toLowerCase();
      items = PAGES.filter(([l]) => !q || l.toLowerCase().includes(q)).map(([label, href]) => ({ g: UT('Go to'), label, href }));
      sel = 0; draw();
      clearTimeout(timer);
      if (q.length < 2) return;
      timer = setTimeout(async () => {
        try {
          const html = await (await fetch('/admin/listings?q=' + encodeURIComponent(q))).text();
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const found = $$('.row[data-href]', doc).slice(0, 8).map(r => ({ g: UT('Listings'), label: $('h3', r).textContent.trim(), href: r.dataset.href, sub: ($('code', r) || {}).textContent }));
          if (inp.value.trim().toLowerCase() === q) { items = items.concat(found); draw(); }
        } catch {}
      }, 180);
    };
    const open = () => { box.hidden = false; inp.value = ''; search(); inp.focus(); };
    const shut = () => { box.hidden = true; };
    document.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.hidden ? open() : shut(); }
      if (box.hidden) return;
      if (e.key === 'Escape') shut();
      if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      if (e.key === 'Enter' && items[sel]) location.href = items[sel].href;
    });
    inp.addEventListener('input', search);
    box.addEventListener('click', e => { if (e.target === box) shut(); });
    $$('[data-pal]').forEach(b => b.addEventListener('click', open));
  }
})();

// ---- "How this page works": a side panel behind the "?" in the top bar (never opens by itself) ----
(() => {
  const box = document.querySelector('[data-hdr]'); if (!box) return;
  const scrim = document.querySelector('.hdr-scrim'), btn = document.querySelector('[data-help-toggle]');
  const seenKey = 'gw_help_seen_' + box.dataset.hdr;
  if (btn && !localStorage.getItem(seenKey)) btn.classList.add('dot');
  const set = open => {
    box.hidden = scrim.hidden = !open; document.body.classList.toggle('hdr-open', open);
    if (btn) btn.classList.toggle('on', open);
    if (open) { localStorage.setItem(seenKey, '1'); if (btn) btn.classList.remove('dot'); }
  };
  if (btn) btn.addEventListener('click', () => set(box.hidden));
  document.querySelectorAll('[data-hdr-close]').forEach(x => x.addEventListener('click', () => set(false)));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) set(false); });
})();

// ---- long step-by-step lists inside pages: folded into "Step-by-step guide", opened on demand ----
(() => {
  const main = document.querySelector('main.pg'); if (!main || /\/admin\/setup/.test(location.pathname)) return;
  main.querySelectorAll('ol').forEach(ol => {
    if (ol.closest('.sup-steps-keep, details, .hdr, .kpis, .kanban, .board, nav, form .sortable, .sup-steps-keep')) return;
    const items = ol.querySelectorAll(':scope > li'); if (items.length < 3 || ol.textContent.trim().length < 160) return;
    const d = document.createElement('details'); d.className = 'howto';
    const sm = document.createElement('summary'); sm.innerHTML = '<span>' + UT('Step-by-step guide') + '</span><small>' + UT('steps: {}', items.length) + '</small>';
    ol.parentNode.insertBefore(d, ol); d.appendChild(sm); d.appendChild(ol);
  });
})();

// ---- account menu (avatar): theme, tips, sign out ----
(() => {
  const box = document.querySelector('[data-me]'); if (!box) return;
  const menu = box.querySelector('[data-me-menu]');
  box.querySelector('[data-me-btn]').addEventListener('click', e => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  menu.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', () => { menu.hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') menu.hidden = true; });
  const seg = menu.querySelector('[data-theme-seg]');
  const mark = () => seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === (localStorage.getItem('gw_theme') || 'light')));
  seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    localStorage.setItem('gw_theme', b.dataset.v);
    document.documentElement.dataset.theme = b.dataset.v === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : b.dataset.v;
    mark();
  });
  mark();
})();

// "Show all tips again" (account menu + Support page) and "Copy system info" (Support page).
document.addEventListener('click', e => {
  if (e.target.closest('[data-help-reset]')) {
    Object.keys(localStorage).filter(k => k.startsWith('gw_help_')).forEach(k => localStorage.removeItem(k));
    location.reload();
  }
  const cp = e.target.closest('[data-copy-sys]');
  if (cp) {
    const t = document.querySelector('[data-sys]').value;
    const done = () => { const sp = cp.querySelector('span'); const o = sp.textContent; sp.textContent = UT('Copied'); setTimeout(() => { sp.textContent = o; }, 1600); };
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, () => { prompt(UT('Copy this text:'), t); });
    else { prompt(UT('Copy this text:'), t); }
  }
});

// ---- folded technical blocks: links like #kommo open them, and they stay open after Save ----
(() => {
  const key = 'gw_open_' + location.pathname, all = [...document.querySelectorAll('details.it-how[id]')];
  let saved = []; try { saved = JSON.parse(sessionStorage.getItem(key) || '[]'); } catch {}
  all.forEach(d => {
    if (saved.includes(d.id)) d.open = true;
    d.addEventListener('toggle', () => { try { sessionStorage.setItem(key, JSON.stringify(all.filter(x => x.open).map(x => x.id))); } catch {} });
  });
  const reveal = () => {
    const t = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (!t) return;
    const d = t.matches('details.it-how') ? t : t.matches('.set-sec') && t.querySelector(':scope > details.it-how[id$="-it"]');
    if (d) d.open = true;
    if (d) t.scrollIntoView({ block: 'start' });
  };
  addEventListener('hashchange', reveal); reveal();
})();

// ---- "Install on this device" (Chrome, Edge) on /admin/app ----
(() => {
  const box = document.querySelector('[data-pwa]'); if (!box) return;
  let ev = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ev = e; box.hidden = false; });
  addEventListener('appinstalled', () => { box.hidden = true; });
  box.querySelector('[data-pwa-go]').addEventListener('click', () => { if (ev) { ev.prompt(); ev = null; } });
})();

// ---- language list in the top bar closes on a click outside / Esc ----
(() => {
  const d = document.querySelector('[data-tb-lang]'); if (!d) return;
  document.addEventListener('click', e => { if (!d.contains(e.target)) d.open = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') d.open = false; });
})();
