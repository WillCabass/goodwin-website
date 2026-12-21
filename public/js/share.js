// Share menu: messengers, copy link, native share sheet; GA4 "share" event (Admin → Marketing → Share)
(() => {
  if (window.__gwShare) return; window.__gwShare = true;
  const track = (el, method) => {
    const box = el.closest('[data-shr]');
    const p = { method, content_type: box && box.dataset.kind || 'listing', item_id: box && box.dataset.id || '' };
    try { if (window.gtag) gtag('event', 'share', p); else (window.dataLayer = window.dataLayer || []).push({ event: 'share', ...p }); } catch (e) {}
  };
  const close = except => {
    document.querySelectorAll('[data-shr] .shr-pop').forEach(p => { if (p !== except) { p.hidden = true; p.previousElementSibling.setAttribute('aria-expanded', 'false'); } });
    if (!except) document.body.classList.remove('shr-open');
  };
  document.querySelectorAll('[data-shr-native]').forEach(b => { if (navigator.share) b.hidden = false; });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-shr-toggle]');
    if (t) { const pop = t.nextElementSibling; close(pop); pop.hidden = !pop.hidden; t.setAttribute('aria-expanded', String(!pop.hidden)); document.body.classList.toggle('shr-open', !pop.hidden); return; }
    const ch = e.target.closest('[data-shr-ch]');
    if (ch) { track(ch, ch.dataset.shrCh); return; }
    const cp = e.target.closest('[data-shr-copy]');
    if (cp) {
      const url = cp.dataset.shrCopy, l = cp.querySelector('[data-l]'), was = l.textContent;
      const ok = () => { l.textContent = cp.dataset.ok; setTimeout(() => { l.textContent = was; }, 2000); track(cp, 'copy_link'); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(ok, () => prompt('URL', url));
      else prompt('URL', url);
      return;
    }
    const nv = e.target.closest('[data-shr-native]');
    if (nv) { navigator.share({ title: nv.dataset.title, url: nv.dataset.shrNative }).then(() => track(nv, 'native')).catch(() => {}); return; }
    if (!e.target.closest('.shr-pop')) close();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();
