/* Goodwin site — vanilla JS, no build step. */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const LANG = document.body.dataset.lang;
  const L3 = (en, ru, th) => ({ ru, th })[LANG] || en;
  const dl = (window.dataLayer = window.dataLayer || []);
  // conversions go through public/js/analytics.js (GA4, Google Ads, Metrika, Meta Pixel, dataLayer)
  // own first-party beacon for the CMS dashboard (hot leads): favourites and messenger clicks
  const beacon = (t, id) => { try { navigator.sendBeacon('/api/track', new Blob([JSON.stringify({ t, id: id || +document.body.dataset.listing || null })], { type: 'application/json' })); } catch (e) {} };
  const track = (event, params = {}) => {
    if (event === 'contact') beacon('contact');
    if (event === 'add_to_wishlist') beacon('fav', params.listing_id);
    return window.gwTrack ? window.gwTrack(event, params) : dl.push({ event, ...params });
  };

  // ---- currency ----
  window.setCur = (c) => { document.cookie = `cur=${c};path=/;max-age=31536000;samesite=lax`; location.reload(); };

  // ---- first-touch attribution (UTM / gclid / fbclid), kept 90 days ----
  const ATTR_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'yclid', 'ttclid', 'msclkid'];
  const landing = (location.pathname + location.search).slice(0, 400);
  const qp = new URLSearchParams(location.search);
  if (ATTR_KEYS.some(k => qp.get(k))) {
    const a = { ts: Date.now(), referrer: document.referrer, landing_url: landing };
    ATTR_KEYS.forEach(k => { if (qp.get(k)) a[k] = qp.get(k); });
    if (a.gclid && !a.utm_source) { a.utm_source = 'google'; a.utm_medium = 'cpc'; }
    if (a.fbclid && !a.utm_source) { a.utm_source = 'facebook'; a.utm_medium = 'paid'; }
    localStorage.setItem('gw_attr', JSON.stringify(a));
  } else if (!localStorage.getItem('gw_attr') && document.referrer && !document.referrer.includes(location.host)) {
    localStorage.setItem('gw_attr', JSON.stringify({ ts: Date.now(), referrer: document.referrer, landing_url: landing }));
  }
  // ---- agent's personal link (?agent=code), remembered 90 days, last one wins ----
  if (qp.get('agent')) localStorage.setItem('gw_agent', JSON.stringify({ ts: Date.now(), code: qp.get('agent').slice(0, 30) }));
  const agentRef = () => { try { const a = JSON.parse(localStorage.getItem('gw_agent') || '{}'); return Date.now() - (a.ts || 0) < 90 * 864e5 ? a.code : null; } catch { return null; } };
  const attr = () => { try { const a = JSON.parse(localStorage.getItem('gw_attr') || '{}'); return Date.now() - (a.ts || 0) < 90 * 864e5 ? a : {}; } catch { return {}; } };

  // ---- click tracking for messengers / calls ----
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-track]');
    if (a) track('contact', { method: a.dataset.track });
  });

  // ---- lead forms ----
  $$('form[data-lead]').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    const data = Object.fromEntries(new FormData(f).entries());
    Object.assign(data, attr(), { page_url: location.href, lang: LANG, agent_ref: data.agent_ref_fixed || agentRef() }, window.gwTrack ? window.gwTrack.ids() : {});
    btn.disabled = true;
    try {
      const r = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) { alert(L3('Too many requests. Please try again later or message us on WhatsApp.', 'Слишком много заявок подряд. Попробуйте позже или напишите нам в WhatsApp.', 'ส่งคำขอบ่อยเกินไป กรุณาลองใหม่ภายหลังหรือทักเราทาง WhatsApp')); return; }
      if (!j.ok) throw new Error(j.error);
      const ok = f.querySelector('.form-ok');
      ok.textContent = f.dataset.ok || window.I18N.sent_ok; ok.hidden = false;
      $$('input:not([type=hidden]):not([type=radio]),textarea', f).forEach(i => i.value = '');
      track('generate_lead', { lead_source: data.kind, listing: f.dataset.ref || null, listing_id: data.listing_id || null, event_id: data.event_id });
    } catch (err) {
      alert(L3('Could not send. Please message us on WhatsApp.', 'Не удалось отправить. Напишите нам в WhatsApp.', 'ส่งไม่สำเร็จ กรุณาทักเราทาง WhatsApp'));
    } finally { btn.disabled = false; }
  }));

  // listing reference (GW-C1234) for analytics: from the card, or the listing page itself
  const refOf = (el, id) => el.dataset.ref || (window.GW_AN && GW_AN.page && GW_AN.page.e === 'view_item' ? GW_AN.page.id : String(id));

  // ---- favorites (localStorage) ----
  const store = (key) => ({
    get: () => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } },
    set: (v) => localStorage.setItem(key, JSON.stringify(v)),
  });
  const favs = store('gw_favs');
  function paintFavs() {
    const ids = favs.get();
    $$('[data-fav]').forEach(b => b.classList.toggle('on', ids.includes(+b.dataset.fav)));
    const c = $('.fav-count'); if (c) { c.textContent = ids.length; c.hidden = !ids.length; }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-fav]'); if (!b) return;
    e.preventDefault();
    const id = +b.dataset.fav; let ids = favs.get();
    ids = ids.includes(id) ? ids.filter(x => x !== id) : [id, ...ids];
    favs.set(ids); paintFavs();
    if (ids.includes(id)) track('add_to_wishlist', { id: refOf(b, id), listing_id: id }); else beacon('unfav', id);
    if (document.body.dataset.buyer) syncFavs({ id, on: ids.includes(id) });
  });
  // signed-in buyer: favourites live in the account too (merge local ones once per page load)
  function syncFavs(body) {
    return fetch('/api/account/favs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(r => r.json()).then(j => { if (j.ok && Array.isArray(j.ids)) { favs.set(j.ids); paintFavs(); } }).catch(() => {});
  }
  if (document.body.dataset.buyer) syncFavs({ merge: favs.get() });
  paintFavs();

  // ---- compare (max 4) ----
  const cmp = store('gw_cmp');
  window.Compare = {
    remove: id => { cmp.set(cmp.get().filter(x => x !== id)); paintCmp(); },
    clear: () => { cmp.set([]); paintCmp(); },
  };
  function paintCmp() {
    const ids = cmp.get();
    $$('[data-compare]').forEach(c => c.checked = ids.includes(+c.dataset.compare));
    const bar = $('.compare-bar'); if (bar) { bar.hidden = !ids.length || location.pathname.endsWith('/compare'); $('.cmp-n', bar).textContent = ids.length; }
  }
  document.addEventListener('change', e => {
    const c = e.target.closest('[data-compare]'); if (!c) return;
    let ids = cmp.get(); const id = +c.dataset.compare;
    if (c.checked) { if (ids.length >= 4) { c.checked = false; alert(L3('You can compare up to 4 properties', 'Можно сравнить до 4 объектов', 'เปรียบเทียบได้สูงสุด 4 รายการ')); return; } ids.push(id); track('add_to_compare', { id: refOf(c, id), listing_id: id }); }
    else ids = ids.filter(x => x !== id);
    cmp.set(ids); paintCmp();
  });
  paintCmp();

  // favorites / compare pages
  const cl = $('#client-list');
  if (cl) {
    const ids = (cl.dataset.mode === 'favorites' ? favs : cmp).get();
    if (!ids.length) cl.innerHTML = `<div class="empty"><p>${cl.dataset.empty}</p></div>`;
    else fetch(`/api/cards?ids=${ids.join(',')}&lang=${LANG}&mode=${cl.dataset.mode}`)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(h => { cl.innerHTML = h.trim() || `<div class="empty"><p>${cl.dataset.empty}</p></div>`; paintFavs(); paintCmp(); })
      .catch(() => { cl.innerHTML = `<div class="empty"><p>${cl.dataset.error}</p></div>`; });
  }

  // ---- long lists: "Show all" / "Show more" (all cards are in the page, CSS hides the tail) ----
  $$('[data-more]').forEach(b => {
    const list = document.getElementById(b.dataset.more), step = +b.dataset.step || 0;
    if (!list) return;
    b.addEventListener('click', () => {
      if (!step) { list.classList.remove('clip'); b.parentNode.hidden = true; return; }
      const tail = [...list.children].filter(c => getComputedStyle(c).display === 'none');
      tail.slice(0, step).forEach(c => c.classList.add('show'));
      if (tail.length <= step) b.parentNode.hidden = true;
    });
  });

  // ---- hero search bar: buy/rent switch changes action + price options ----
  $$('form[data-searchbar]').forEach(f => {
    const sel = f.querySelector('select[name=pmax]');
    const prefix = LANG === 'en' ? '' : '/' + LANG;
    const fmt = n => n >= 1e6 ? '฿' + n / 1e6 + 'M' : '฿' + n / 1e3 + 'K';
    const sync = () => {
      const deal = f.querySelector('input[name=_deal]:checked').value;
      f.action = prefix + (deal === 'rent' ? '/rent' : '/buy');
      const list = (deal === 'rent' ? sel.dataset.rentPrices : sel.dataset.salePrices).split(',').map(Number);
      const first = sel.options[0].outerHTML;
      sel.innerHTML = first + list.map(p => `<option value="${p}">≤ ${fmt(p)}${deal === 'rent' ? L3('/mo', '/мес', '/เดือน') : ''}</option>`).join('');
    };
    f.addEventListener('change', e => { if (e.target.name === '_deal') sync(); });
    f.addEventListener('submit', async e => {
      // words typed in the same form: the server turns them into filters and adds the picked ones
      const ask = f.querySelector('.ask input'), q = ask && ask.value.trim();
      if (!q) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (f.classList.contains('busy')) return;
      f.classList.add('busy');
      const v = n => (f.elements[n] ? f.elements[n].value : '');
      try {
        const r = await fetch('/api/ai-search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, lang: LANG, base: { deal: v('_deal'), type: v('type'), area: v('area'), pmax: v('pmax') } }) });
        const j = await r.json();
        if (window.gtag) gtag('event', 'search', { search_term: q });
        location.href = j.url || f.action;
      } catch { f.classList.remove('busy'); ask.disabled = true; f.requestSubmit(); ask.disabled = false; }
    });
    f.addEventListener('submit', () => { $$('select,input', f).forEach(i => { if (!i.value || i.name === '_deal') i.disabled = true; }); });
    sync();
  });
  // drop empty params from the filter form for clean URLs
  $$('form[data-filters]').forEach(f => f.addEventListener('submit', () => $$('select,input', f).forEach(i => { if (!i.value) i.disabled = true; })));

  // ---- Leaflet is loaded only when a map is about to be shown (saves ~45 KB JS + map tiles on every page view) ----
  let leafletP = null;
  const loadLeaflet = () => leafletP || (leafletP = new Promise((resolve, reject) => {
    if (window.L) return resolve(window.L);
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = '/vendor/leaflet/leaflet.js'; s.onload = () => resolve(window.L); s.onerror = reject; document.head.appendChild(s);
  }));

  // Leaflet.markercluster: only for the search map
  const loadCluster = () => loadLeaflet().then(() => new Promise(resolve => {
    if (window.L.MarkerClusterGroup) return resolve();
    const s = document.createElement('script'); s.src = '/vendor/markercluster/leaflet.markercluster-global.js'; s.onload = s.onerror = () => resolve(); document.head.appendChild(s);
  }));

  // ---- map view on search page (+ "Draw area": ?poly=lat,lng;… filters the whole search) ----
  const mapEl = $('#map');
  let mapInit = false;
  const openMap = () => {
    if (mapInit || !window.L) return;
    mapInit = true;
    const map = L.map(mapEl).setView([12.92, 100.88], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map);
    const D = mapEl.dataset;
    let shape = null;
    if (D.poly) {
      const pts = D.poly.split(';').map(p => p.split(',').map(Number));
      shape = L.polygon(pts, { color: '#00a89e', weight: 2, fillOpacity: .08 }).addTo(map);
    }
    fetch(D.api).then(r => r.json()).then(items => {
      const pts = [];
      const esc = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const short = p => p >= 1e6 ? '฿' + (p / 1e6).toFixed(1) + 'M' : '฿' + Math.round(p / 1e3) + 'K';
      const rent = /[?&]deal=rent/.test(D.api);
      const priceOf = it => (rent ? it.price_rent || it.price_sale : it.price_sale || it.price_rent) || 0;
      const label = it => (priceOf(it) ? short(priceOf(it)) : D.lAsk);
      const cover = it => esc(it.cover ? (/^(\/|https?:)/.test(it.cover) ? it.cover.replace(/^(https:\/\/sites-img\.nestopa\.com\/[^?]+)\?.*$/, '$1?w=480&q=75') : `/uploads/${it.cover}-sm.webp`) : '/img/placeholder.svg');
      const facts = it => [it.ref, it.beds === 0 ? D.lStudio : it.beds ? it.beds + ' ' + D.lBr : '', it.size ? it.size + ' m²' : ''].filter(Boolean).map(esc).join(' · ');
      const from = list => { const ps = list.map(priceOf).filter(Boolean); return ps.length ? D.lFrom.replace('%', short(Math.min(...ps))) : ''; };
      // all units of one building sit on the same point: zooming can't separate them, so they open as a list
      const sameSpot = c => { const b = c.getBounds(); return b.getSouthWest().distanceTo(b.getNorthEast()) < 30; };
      const unitsOf = c => c.getAllChildMarkers().map(m => m.options.it);
      const listHtml = list => {
        const names = [...new Set(list.map(x => x.project).filter(Boolean))];
        return `<div class="map-list"><b>${esc(names.length === 1 ? names[0] : D.lHere)} · ${list.length}</b><div>${list.slice().sort((x, y) => priceOf(x) - priceOf(y)).map(it => `<a href="${D.prefix}${esc(it.slug)}"><img src="${cover(it)}" alt="" loading="lazy"><span><b>${label(it)}</b><small>${facts(it)}</small></span></a>`).join('')}</div></div>`;
      };
      const layer = L.MarkerClusterGroup ? new L.MarkerClusterGroup({
        maxClusterRadius: z => (z < 14 ? 80 : 90), showCoverageOnHover: false,
        clusterLabel: c => c.getChildCount() + ' ' + D.lUnits,
        iconCreateFunction: c => {
          const n = c.getChildCount();
          if (sameSpot(c)) return L.divIcon({ className: '', html: `<span class="map-pin many"><i>${n}</i>${esc(from(unitsOf(c)))}</span>`, iconSize: null });
          const size = n < 10 ? 40 : n < 50 ? 48 : n < 200 ? 56 : 64;
          return L.divIcon({ className: '', html: `<span class="map-cl" style="width:${size}px;height:${size}px">${n}</span>`, iconSize: [size, size] });
        },
      }) : L.layerGroup();
      if (L.MarkerClusterGroup) layer.on('clusterclick', e => {
        if (!drawing && !sameSpot(e.layer)) return; // default: zoom in until the group splits
        e.originalEvent.preventDefault();
        if (!drawing) L.popup({ maxWidth: 280, minWidth: 240 }).setLatLng(e.layer.getLatLng()).setContent(listHtml(unitsOf(e.layer))).openOn(map);
      });
      const markers = items.map(it => {
        const icon = L.divIcon({ className: '', html: `<span class="map-pin">${label(it)}</span>`, iconSize: null });
        pts.push([it.lat, it.lng]);
        return L.marker([it.lat, it.lng], { icon, it, title: it.title }).bindPopup(() => `<a class="map-pop" href="${D.prefix}${esc(it.slug)}"><img src="${cover(it)}" alt=""><b>${label(it)}</b><br>${esc(it.title)}<br><small>${facts(it)}</small></a>`);
      });
      if (layer.addLayers) layer.addLayers(markers); else markers.forEach(m => layer.addLayer(m));
      layer.addTo(map);
      if (shape) map.fitBounds(shape.getBounds(), { padding: [20, 20] });
      else if (pts.length > 40) { // ignore the few far-away listings, or the whole coast shrinks to a couple of dots
        const cut = i => { const v = pts.map(p => p[i]).sort((x, y) => x - y), k = Math.floor(v.length * .04); return [v[k], v[v.length - 1 - k]]; };
        const [la, ln] = [cut(0), cut(1)];
        map.fitBounds([[la[0], ln[0]], [la[1], ln[1]]], { paddingTopLeft: [30, 70], paddingBottomRight: [30, 30], maxZoom: 15 }); // top: room for the Draw button
      } else if (pts.length) map.fitBounds(pts, { paddingTopLeft: [30, 70], paddingBottomRight: [30, 30], maxZoom: 15 });
    });
    // draw control
    const bar = document.createElement('div');
    bar.className = 'map-draw';
    bar.innerHTML = `<button type="button" class="md-go">✎ ${D.lDraw}</button>` + (D.poly ? `<button type="button" class="md-clr">✕ ${D.lClear}</button>` : '') + `<span class="md-hint" hidden>${D.lHint}</span><button type="button" class="md-x" hidden>${D.lCancel}</button>`;
    mapEl.parentNode.appendChild(bar);
    const go = (poly) => { const u = new URL(location.href); u.searchParams.delete('page'); if (poly) { u.searchParams.set('poly', poly); u.searchParams.set('mv', '1'); } else u.searchParams.delete('poly'); location.href = u.toString(); };
    const clr = bar.querySelector('.md-clr'); if (clr) clr.onclick = () => go('');
    let drawing = false, line = null, path = [];
    const setMode = on => {
      drawing = on;
      bar.querySelector('.md-go').hidden = on; if (clr) clr.hidden = on;
      bar.querySelector('.md-hint').hidden = !on; bar.querySelector('.md-x').hidden = !on;
      const fns = [map.dragging, map.touchZoom, map.doubleClickZoom, map.scrollWheelZoom];
      fns.forEach(h => on ? h.disable() : h.enable());
      mapEl.classList.toggle('drawing', on);
    };
    bar.querySelector('.md-go').onclick = () => setMode(true);
    bar.querySelector('.md-x').onclick = () => { setMode(false); if (line) { map.removeLayer(line); line = null; } };
    const ll = e => { const t = e.touches ? e.touches[0] : e; const r = mapEl.getBoundingClientRect(); return map.containerPointToLatLng([t.clientX - r.left, t.clientY - r.top]); };
    const start = e => { if (!drawing) return; e.preventDefault(); path = [ll(e)]; if (line) map.removeLayer(line); line = L.polyline(path, { color: '#e2643f', weight: 3 }).addTo(map); };
    const move = e => { if (!drawing || !path.length) return; e.preventDefault(); path.push(ll(e)); line.setLatLngs(path); };
    const end = () => {
      if (!drawing || !path.length) return;
      const step = Math.max(1, Math.ceil(path.length / 60));
      const pts = path.filter((p, i) => i % step === 0);
      path = [];
      if (pts.length < 3) return;
      go(pts.map(p => p.lat.toFixed(5) + ',' + p.lng.toFixed(5)).join(';'));
    };
    mapEl.addEventListener('mousedown', start); mapEl.addEventListener('mousemove', move); window.addEventListener('mouseup', end);
    mapEl.addEventListener('touchstart', start, { passive: false }); mapEl.addEventListener('touchmove', move, { passive: false }); mapEl.addEventListener('touchend', end);
  };
  const showMap = () => loadCluster().then(openMap).catch(() => {});
  $$('[data-view]').forEach(b => b.addEventListener('click', () => {
    $$('[data-view]').forEach(x => x.classList.toggle('on', x === b));
    const isMap = b.dataset.view === 'map';
    mapEl.hidden = !isMap;
    const bar = $('.map-draw'); if (bar) bar.hidden = !isMap;
    if (isMap) showMap();
  }));
  if (mapEl && mapEl.dataset.open) { mapEl.hidden = false; showMap(); }

  // ---- single map on listing/project ----
  const lm = $('#lmap');
  if (lm) {
    const init = () => loadLeaflet().then(() => {
      const m = L.map(lm, { scrollWheelZoom: false }).setView([+lm.dataset.lat, +lm.dataset.lng], 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(m);
      L.circle([+lm.dataset.lat, +lm.dataset.lng], { radius: 150, color: '#00a89e' }).addTo(m);
    });
    // start loading a little before the map scrolls into view
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); init(); } }, { rootMargin: '400px' });
      io.observe(lm);
    } else init();
  }

  // ---- gallery lightbox ----
  const g = $('[data-gallery]');
  if (g) {
    const photos = JSON.parse($('[data-photos]', g).textContent || '[]');
    const lb = $('.lightbox'); let i = 0;
    const show = n => { i = (n + photos.length) % photos.length; $('img', lb).src = photos[i]; $('.lb-c', lb).textContent = `${i + 1} / ${photos.length}`; lb.hidden = false; };
    g.addEventListener('click', e => { const a = e.target.closest('a[data-i]'); if (a) { e.preventDefault(); show(+a.dataset.i); } if (e.target.closest('[data-open-gallery]')) show(0); });
    $('.lb-x', lb).onclick = () => lb.hidden = true;
    lb.addEventListener('click', e => { if (e.target === lb) lb.hidden = true; });
    $('.lb-p', lb).onclick = () => show(i - 1);
    $('.lb-n', lb).onclick = () => show(i + 1);
    document.addEventListener('keydown', e => { if (lb.hidden) return; if (e.key === 'Escape') lb.hidden = true; if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); });
  }

  // ---- share ----
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-share]'); if (!b) return;
    const copied = () => { b.textContent = L3('✓ Link copied', '✓ Ссылка скопирована', '✓ คัดลอกลิงก์แล้ว'); };
    const fallback = () => { const i = document.createElement('input'); i.value = b.dataset.url; document.body.appendChild(i); i.select(); try { document.execCommand('copy'); copied(); } catch { prompt('URL', b.dataset.url); } i.remove(); };
    if (navigator.share) navigator.share({ title: b.dataset.title, url: b.dataset.url }).catch(() => {});
    else if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(b.dataset.url).then(copied, fallback);
    else fallback();
  });

  // ---- ROI calculator ----
  const calc = $('[data-calc]');
  if (calc) {
    const v = k => +$(`[data-c=${k}]`, calc).value || 0;
    const fmt = n => '฿' + Math.round(n).toLocaleString('en-US');
    const run = () => {
      const price = v('price'), rent = v('rent'), occ = v('occ') / 100, costs = v('costs');
      const gross = price ? rent * 12 / price * 100 : 0;
      const income = rent * 12 * occ - costs;
      $('[data-o=gross]', calc).textContent = gross.toFixed(1) + '%';
      $('[data-o=net]', calc).textContent = (price ? income / price * 100 : 0).toFixed(1) + '%';
      $('[data-o=income]', calc).textContent = fmt(income);
    };
    calc.addEventListener('input', run); run();
  }
})();

// ---- search in your own words: text → filters (Claude when connected, rules otherwise) ----
(function () {
  document.querySelectorAll('form[data-ai-search]').forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const q = f.q.value.trim(); if (!q) return f.q.focus();
    f.classList.add('busy');
    try {
      const r = await fetch('/api/ai-search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, lang: document.body.dataset.lang }) });
      const j = await r.json();
      if (window.gtag) gtag('event', 'search', { search_term: q });
      location.href = j.url || '/buy';
    } catch { f.classList.remove('busy'); }
  }));
})();

// Footer: weekly new listings by email (saved search with no filters, frequency weekly; double opt-in email)
(function () {
  const f = document.querySelector('[data-newsletter]');
  if (!f) return;
  const L = document.documentElement.lang, ru = L === 'ru', th = L === 'th', msg = f.querySelector('.ft-nl-msg');
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const email = f.email.value.trim();
    const show = (t) => { msg.textContent = t; msg.hidden = false; };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return show(ru ? 'Проверьте email' : th ? 'กรุณาตรวจสอบอีเมล' : 'Please check the email');
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const r = await fetch('/api/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel: 'email', email, frequency: 'weekly', path: (ru || th ? '/' + L : '') + '/buy', search: '', lang: ru || th ? L : 'en', website: f.website.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'Error');
      f.email.value = '';
      show(ru ? 'Почти готово: подтвердите подписку в письме.' : th ? 'เกือบเสร็จแล้ว: กรุณายืนยันในอีเมลที่เราส่งไป' : 'Almost done: confirm in the email we just sent.');
    } catch (err) { show(err.message); } finally { btn.disabled = false; }
  });
})();
