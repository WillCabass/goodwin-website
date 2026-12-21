/* Goodwin site — conversion tracking (Admin → Analytics).
   window.gwTrack(event, params) sends one site event to every connected tool:
   dataLayer (GTM), GA4 + Google Ads (gtag), Yandex Metrika (reachGoal) and Meta Pixel (fbq).
   Event names and mapping: src/lib/analytics.js → EVENTS. Add ?gw_debug=1 to any URL to log events in the console. */
(function () {
  const A = window.GW_AN || {};
  const dl = (window.dataLayer = window.dataLayer || []);
  const qs = new URLSearchParams(location.search);
  if (qs.has('gw_debug')) localStorage.setItem('gw_debug', qs.get('gw_debug') === '0' ? '' : '1');
  const DEBUG = !!localStorage.getItem('gw_debug');
  const log = (...a) => DEBUG && console.log('%c[gw analytics]', 'color:#00a89e', ...a);

  const META = { view_item: 'ViewContent', view_project: 'ViewContent', search: 'Search', add_to_wishlist: 'AddToWishlist', add_to_compare: 'AddToCompare', contact: 'Contact', generate_lead: 'Lead', schedule_viewing: 'Schedule', list_property: 'SubmitApplication' };
  const META_CUSTOM = { add_to_compare: true };
  const GA = { view_project: 'view_item_list' };
  const cur = A.currency || 'THB';
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  let ymClientId = null;
  if (A.ym && window.ym) try { ym(A.ym, 'getClientID', id => { ymClientId = id; }); } catch (e) {}

  function gaParams(e, p) {
    switch (e) {
      case 'view_item': return { currency: cur, value: p.price || undefined, items: [{ item_id: p.id, item_name: p.name, item_category: p.type, item_category2: p.deal, item_category3: p.area || undefined, price: p.price || undefined, google_business_vertical: 'real_estate' }] };
      case 'view_project': return { item_list_id: p.id, item_list_name: p.name, items: (p.ids || []).map(id => ({ item_id: id })) };
      case 'search': return { search_term: p.term, results: p.results };
      case 'add_to_wishlist': case 'add_to_compare': return { currency: cur, items: [{ item_id: p.id }] };
      case 'contact': return { method: p.method, page: location.pathname };
      default: return { lead_source: p.lead_source, listing: p.listing || undefined, currency: cur, value: A.value || undefined };
    }
  }
  function fbParams(e, p) {
    switch (e) {
      case 'view_item': return { content_ids: [p.id], content_type: 'home_listing', content_name: p.name, content_category: p.type, value: p.price || undefined, currency: cur };
      case 'view_project': return { content_ids: p.ids || [], content_type: 'home_listing', content_name: p.name, content_category: 'project' };
      case 'search': return { search_string: p.term, content_ids: p.ids || [], content_type: 'home_listing' };
      case 'add_to_wishlist': case 'add_to_compare': return { content_ids: [p.id], content_type: 'home_listing' };
      case 'contact': return { method: p.method };
      default: return { lead_source: p.lead_source, content_ids: p.listing ? [p.listing] : undefined, content_type: p.listing ? 'home_listing' : undefined, value: A.value || undefined, currency: cur };
    }
  }

  function send(e, p) {
    const eventId = p.event_id;
    dl.push(Object.assign({ event: e }, p));
    if (window.gtag && A.ga4) gtag('event', GA[e] || e, Object.assign(gaParams(e, p), { send_to: A.ga4 }));
    if (window.gtag && A.ads) {
      const label = e === 'generate_lead' ? A.ads.lead : (e === 'contact' ? A.ads.contact : null);
      if (label) gtag('event', 'conversion', { send_to: `${A.ads.id}/${label}`, value: A.value || undefined, currency: cur, transaction_id: eventId || undefined });
    }
    if (window.ym && A.ym) {
      ym(A.ym, 'reachGoal', e, p);
      if (e === 'contact' && p.method) ym(A.ym, 'reachGoal', 'contact_' + p.method);
    }
    if (window.fbq && A.fb && META[e]) {
      const opts = eventId ? { eventID: e === 'generate_lead' ? eventId : `${eventId}-${META[e].toLowerCase()}` } : undefined;
      fbq(META_CUSTOM[e] ? 'trackCustom' : 'track', META[e], fbParams(e, p), opts);
    }
    try { navigator.sendBeacon && navigator.sendBeacon('/api/ev', new Blob([JSON.stringify({ e })], { type: 'application/json' })); } catch (x) {}
    log(e, p);
  }

  window.gwTrack = function (e, p) {
    p = Object.assign({}, p || {});
    send(e, p);
    // a sent form is always a lead; viewing / owner forms are also tracked as their own conversions
    if (e === 'generate_lead' && p.lead_source === 'viewing') send('schedule_viewing', p);
    if (e === 'generate_lead' && (p.lead_source === 'list_property' || p.lead_source === 'valuation')) send('list_property', p);
  };
  // ids that the lead form sends to the server (Meta CAPI dedup + offline conversions)
  window.gwTrack.ids = () => ({ event_id: uuid(), ym_client_id: ymClientId || undefined });

  if (A.page && A.page.e) { const { e, ...p } = A.page; window.gwTrack(e, p); }
})();
