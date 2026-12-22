// Old realgoodwin.com blog → the closest page of the new site (there is no blog here yet).
// Used by redirects.articlesOnce() for existing databases and by the redirect-map importer.
// When an article is moved to the new site, change its row in Admin → SEO → Redirects.
const ARTICLES = {
  '': '/guide', // the blog index
  'how-to-buy-property-in-pattaya-as-a-foreigner-in-2026': '/guide',
  'cost-of-buying-property-in-pattaya-taxes-fees-and-transfer-costs-2026': '/guide',
  'freehold-vs-leasehold-in-thailand-what-foreign-buyers-need-to-know': '/guide',
  'property-scams-in-pattaya-and-how-to-avoid-them': '/guide',
  'best-areas-to-buy-a-property-in-pattaya': '/areas',
  'retiring-in-pattaya-visa-requirements-healthcare-and-cost-of-living': '/areas',
  'pattaya-real-estate-market-2026-a-practical-guide-for-buyers-and-investors': '/buy',
  'buying-a-house-or-pool-villa-in-pattaya-a-foreign-buyers-guide': '/buy/villa',
  'pattaya-beachfront-and-sea-view-condos-the-complete-buyers-guide': '/collections/sea-view',
  'new-condo-developments-pattaya-2026-or-goodwin-properties': '/projects',
  'is-pattaya-real-estate-a-good-investment-roi-rental-yields-and-market-outlook-2026': '/tools',
  'renting-long-term-in-pattaya-a-guide-for-expats': '/rent',
  'category/legal-and-costs': '/guide',
  'category/area-guide': '/areas',
  'category/lifestyle': '/areas',
  'category/market-and-investment': '/buy',
  'category/news': '/projects',
};
// The old site used a translated folder name in each language
const FOLDERS = { en: ['/articles', '/blog'], ru: ['/ru/статьи', '/ru/articles'], th: ['/th/บทความ', '/th/articles'] };

const slugOf = p => {
  for (const f of Object.values(FOLDERS).flat()) if (p === f || p.startsWith(f + '/')) return p.slice(f.length + 1);
  return null;
};
// '/articles/x' → page of the new site without a language prefix; unknown articles → the buyer's guide
const targetFor = p => { const s = slugOf(p); return s === null ? null : ARTICLES[s] || '/guide'; };

module.exports = { ARTICLES, FOLDERS, slugOf, targetFor };
