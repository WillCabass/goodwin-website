// Buyers from abroad (views/v2/partials/intl.ejs): cookie consent (Google Consent Mode v2, Meta, Metrica, Baidu),
// WeChat QR dialog, video viewing request in the visitor's own time zone.
(function () {
  const I = window.GW_INTL || {}, $ = (s, r = document) => r.querySelector(s);
  const ls = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };
  const track = (e, p) => { if (window.gwTrack) window.gwTrack(e, p || {}); };

  // ---------- cookie consent ----------
  const cc = $('[data-cc]'), C = window.GW_CONSENT;
  function apply(a, m) {
    ls('gw_consent', { a: !!a, m: !!m, t: Date.now() });
    const g = x => x ? 'granted' : 'denied';
    if (window.gtag) { gtag('consent', 'update', { analytics_storage: g(a), ad_storage: g(m), ad_user_data: g(m), ad_personalization: g(m) }); gtag('set', 'ads_data_redaction', !m); }
    if (window.fbq) fbq('consent', m ? 'grant' : 'revoke');
    if (a && window.GW_YM && !window.GW_YM_ON) { window.GW_YM_ON = 1; GW_YM(); }
    if (a && window.GW_BAIDU) GW_BAIDU();
    if (C) { C.analytics = !!a; C.ads = !!m; C.choice = { a, m }; }
    cc.hidden = true;
  }
  if (cc && C) {
    if (C.need && !C.choice) cc.hidden = false;
    if (C.need && C.analytics) window.GW_YM_ON = 1;
    const opts = $('[data-cc-opts]', cc), more = $('[data-cc-more]', cc), save = $('[data-cc-save]', cc);
    const openOpts = () => { opts.hidden = false; more.hidden = true; save.hidden = false; $('[data-cc-a]', cc).checked = !!C.analytics; $('[data-cc-m]', cc).checked = !!C.ads; };
    cc.addEventListener('click', e => {
      if (e.target.closest('[data-cc-yes]')) apply(true, true);
      else if (e.target.closest('[data-cc-no]')) apply(false, false);
      else if (e.target.closest('[data-cc-more]')) openOpts();
      else if (e.target.closest('[data-cc-save]')) apply($('[data-cc-a]', cc).checked, $('[data-cc-m]', cc).checked);
    });
    document.addEventListener('click', e => { if (e.target.closest('[data-cc-open]')) { e.preventDefault(); cc.hidden = false; openOpts(); } });
    document.querySelectorAll('[data-cc-open]').forEach(a => { a.hidden = false; });
  }

  // ---------- dialogs ----------
  const open = m => { m.hidden = false; document.body.classList.add('ix-lock'); const f = m.querySelector('input:not([type=hidden]):not(.hp)'); if (f && matchMedia('(min-width:700px)').matches) f.focus(); };
  const close = m => { m.hidden = true; document.body.classList.remove('ix-lock'); };
  document.addEventListener('click', e => {
    const m = e.target.closest('.ix-m');
    if (m && (e.target === m || e.target.closest('[data-ix-close]'))) { close(m); return; }
    const cp = e.target.closest('[data-ix-copy]');
    if (cp) { navigator.clipboard && navigator.clipboard.writeText(cp.dataset.ixCopy); cp.textContent = '✓'; return; }
    const wx = e.target.closest('[data-wechat]'), wm = $('[data-wx]');
    if (wx && wm) {
      e.preventDefault();
      const u = new URL(wx.dataset.url || location.href, location.origin);
      u.searchParams.set('utm_source', 'wechat'); u.searchParams.set('utm_medium', 'share');
      $('[data-wx-qr]', wm).src = '/qr.svg?u=' + encodeURIComponent(u.pathname + u.search);
      open(wm); track('share', { method: 'wechat', content_id: wx.dataset.id || I.ref || null });
      return;
    }
    const vo = e.target.closest('[data-video-open]'), vm = $('[data-video]');
    if (vo && vm) { e.preventDefault(); open(vm); track('video_viewing_open', { listing: I.ref }); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.ix-m:not([hidden])').forEach(close); });

  // ---------- video viewing ----------
  const vf = $('[data-video-form]');
  if (vf) {
    let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    const tzEl = $('[data-tz]', vf); if (tzEl) tzEl.textContent = '· ' + (I.yours || 'your time') + (tz ? ' (' + tz.replace(/_/g, ' ') + ')' : '');
    const when = vf.elements.when, th = $('[data-th-time]', vf);
    const pad = n => String(n).padStart(2, '0');
    const t0 = new Date(); when.min = `${t0.getFullYear()}-${pad(t0.getMonth() + 1)}-${pad(t0.getDate())}T00:00`; // step 900 counts from min, so keep it on a full hour
    const bkk = d => { try { return d.toLocaleString(({ ru: 'ru-RU', th: 'th-TH-u-ca-gregory' })[I.lang] || 'en-GB', { timeZone: I.tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
    when.addEventListener('input', () => { const d = new Date(when.value); th.textContent = isNaN(d) || (tz === I.tz) ? '' : (I.th || 'In Pattaya') + ': ' + bkk(d); });
    vf.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = vf.querySelector('button[type=submit]'), d = new Date(when.value);
      const f = Object.fromEntries(new FormData(vf).entries()), c = String(f.contact || '').trim();
      const data = { kind: 'viewing', listing_id: f.listing_id, website: f.website, name: f.name, messenger: f.video_channel,
        email: /@/.test(c) ? c : '', phone: /@/.test(c) ? '' : c,
        message: `Video viewing via ${f.video_channel} · client's time ${when.value.replace('T', ' ')} ${tz}` + (f.message ? '\n' + f.message : ''),
        viewing_iso: isNaN(d) ? '' : d.toISOString(), viewing_note: `Video via ${f.video_channel} · client ${tz || 'time zone unknown'} (requested)`,
        page_url: location.href, lang: I.lang };
      try { Object.assign(data, JSON.parse(localStorage.getItem('gw_attr') || '{}')); delete data.ts; } catch (x) {}
      try { const a = JSON.parse(localStorage.getItem('gw_agent') || '{}'); if (a.code) data.agent_ref = a.code; } catch (x) {}
      if (window.gwTrack && gwTrack.ids) Object.assign(data, gwTrack.ids());
      btn.disabled = true;
      try {
        const r = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        const j = await r.json().catch(() => ({}));
        if (!j.ok) throw new Error(j.error);
        const ok = $('.form-ok', vf); ok.textContent = I.sent; ok.hidden = false;
        track('generate_lead', { lead_source: 'viewing', listing: I.ref, video: f.video_channel, event_id: data.event_id });
      } catch (x) { alert(({ ru: 'Не удалось отправить. Напишите нам в WhatsApp.', th: 'ส่งไม่สำเร็จ กรุณาทักเราทาง WhatsApp' })[I.lang] || 'Could not send. Please message us on WhatsApp.'); }
      finally { btn.disabled = false; }
    });
  }
})();
