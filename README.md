# Goodwin Properties — listings website + self-hosted CMS (prototype)

Node.js + Express + SQLite. Server-rendered (good for SEO), no build step, one process.
Runs on any VPS / hosting with Node 20+.

## Quick start
```bash
npm install
npm run seed        # demo data: 10 areas, 8 projects, 64 listings, 4 users, generated pictures
npm start           # http://localhost:3000   admin: http://localhost:3000/admin
```
Admin login after seed: `admin@goodwin.local` / `goodwin2026` (change in Admin → Team, or set `ADMIN_PASSWORD` before seeding).
Agents: `anna@ / mark@ / ploy@goodwin.local` / `agent2026`.

Env vars: `PORT`, `SESSION_SECRET` (set in production!), `BASE_URL` (e.g. https://realgoodwin.com, used in sitemap/canonical), `DATA_DIR`, `UPLOAD_DIR`.

## Website
- `/` home: hero search (Buy/Rent, type, area, beds, price, keyword/ref), trust bar, quick tiles, featured, new developments, latest, live market table per area (count, median sale/rent, yield), areas, valuation form, why us.
- `/buy`, `/rent` + SEO landing pages for every combination: `/buy/condo`, `/buy/jomtien`, `/buy/condo/jomtien`, `/rent/villa/...` — unique H1/title, area intro + SEO text from CMS.
- Filters: type, area, price min/max, bedrooms, ownership (foreign/Thai quota, company, leasehold), view, min size, pet-friendly. Sort: newest / price / size. Pagination "Showing 1–24 of N". List / Map toggle (Leaflet + OSM, price pins).
- Collections: `/collections/hot | price-drop | high-yield | sea-view | under-3m | exclusive` (auto from flags/prices).
- Card: photo count, badges (hot, −% price drop, exclusive, featured, new, reserved), price + price per m², sale+rent on one card, beds/baths/m²/land/floor, quota & view tags, yield, ref, compare, favourite, WhatsApp with ref prefilled.
- Listing page: gallery + lightbox, video / 360° tour, key facts, description, amenities, project block, map, rental-yield calculator, agent card with WhatsApp / LINE / call, "Book a viewing" form, similar properties, JSON-LD (RealEstateListing), OG tags.
- Projects directory with stage filter (off-plan / under construction / ready) and project pages with all units.
- Favourites and Compare (up to 4) without registration (localStorage).
- EN at `/`, RU at `/ru/` with hreflang; currency switcher THB/USD/EUR/RUB/CNY (rates in Settings).
- Mobile: sticky bottom bar Call / WhatsApp / LINE.
- `sitemap.xml` (with hreflang), `robots.txt`, canonical.

## Leads & marketing
- All forms → `/api/leads` → saved in DB (Admin → Leads) with first-touch **utm_*, gclid, fbclid, referrer** (kept 90 days in the browser).
- Forwarding: any webhook (Kommo / Make / n8n / Zapier) + Telegram bot — Admin → Settings.
- GTM + Meta Pixel IDs in Settings. dataLayer events: `generate_lead`, `contact_click` {channel}, `add_to_wishlist`.
- Honeypot + rate limit against spam. CSV export.

## CMS (`/admin`)
- Dashboard: KPIs, latest leads, lead sources 30 days, most viewed listings, published-without-photos warning.
- Listings: search/filter, inline status change, edit form (EN/RU tabs, prices, auto price-drop when price decreases, auto yield, parameters, amenities, drag & drop photo upload & ordering → WebP 1600/640, video/tour, coordinates paste, SEO slug/meta, placement flags, area/project/agent, private owner contacts & notes), duplicate, delete.
- Projects, Areas (with intro + SEO texts EN/RU), Team (admin/agent roles, photo, contacts), Settings.
- Team sign-in with Google, LINE or Microsoft (Team → Sign-in options): keys in the admin or `GOOGLE_*` / `LINE_*` / `MICROSOFT_*` env vars, allowed domains/emails and sign-up modes off / allowlist / approval (`AUTH_*`). Code: `src/lib/oauth.js`.

## SEO (`/admin/seo`)
Everything is managed from the CMS, no code changes needed:
- **Pages & landing URLs** — title, meta description, H1, intro, SEO text, canonical, meta robots, Open Graph, extra JSON-LD and sitemap priority for *any* public URL in EN and RU (including filter landings like `/rent/villa/east-pattaya`). Shows what the live page outputs now and a Google snippet preview.
- **Listings / projects** — SEO block in each form (EN/RU meta, H1, noindex, canonical, OG image, JSON-LD). Changing a slug creates 301 redirects automatically.
- **Templates** — automatic meta for listings, projects and buy/rent/area landings with `{placeholders}`; site-name suffix.
- **Redirects 301/302** — add/edit, CSV import/export, hit counter, chains flattened. The realgoodwin.com map (`seed-data/redirects.csv.gz`) is loaded on first start.
- **robots.txt, sitemap.xml** (hreflang, images, only non-empty landings), Google/Yandex/Bing verification, default OG image.
- **Audit** — duplicate titles, missing RU texts, thin descriptions, listings without photos, broken redirects.
- Priority of every field: URL override → object fields → template → built-in default. Filtered search URLs (`?beds=…`) get `noindex, follow`; `NOINDEX=1` env blocks indexing on staging.
- schema.org: RealEstateAgent + WebSite (home), RealEstateListing, ApartmentComplex, BreadcrumbList, FAQPage (areas).
- **Google Search Console** (SEO → Google Search Console) — connect a Google account, the site is verified via meta tag automatically and `sitemap.xml` is submitted with one button; sitemap status from Google is shown. Uses the Google OAuth client (`GOOGLE_CLIENT_ID/SECRET` or the form), enable *Search Console API* + *Site Verification API*, redirect URI `<BASE_URL>/admin/seo/gsc/callback`.
- **MCP server** `POST /mcp` (AI → Claude chat & MCP) — connect Claude (claude.ai custom connector, Desktop, Claude Code) with `Authorization: Bearer <token>`; tools for SEO audit, URL/listing/project/area SEO and texts, redirects, templates, sitemap submit. Read-only mode and a change log. Env `MCP_TOKEN` overrides the admin token.
- **AI (Claude)** — “Generate with AI” for meta/H1/SEO texts and “Translate” EN→RU in listings. Add a Claude API key in AI → AI buttons (or env `ANTHROPIC_API_KEY`); output goes into the form for review.

## AI (`/admin/ai`)
- **AI buttons** — Claude API key, model, effort, test button (src/routes/admin-ai.js, src/lib/ai.js).
- **Claude chat & MCP** — token for `/mcp` (accepts `Authorization: Bearer`, raw `Authorization` or `x-api-key`), read-only mode, change log.
- **Listing texts EN/RU/TH** — “✨ Write EN + RU + TH” in the listing form (POST /admin/ai/describe, uses the current form values + optional notes; fills the EN/RU/TH tabs). Thai is stored in `listings.title_th/description_th` (for portals/feeds; not shown on the site until a Thai version exists). **Bulk texts** (/admin/ai/bulk) fills only empty fields in the background, logged in change_log.
- **Lead reply drafts** — POST /admin/ai/lead-reply `{lead_id, channel: whatsapp|line|telegram|email|sms, tone: friendly|formal|short}` → `{text, subject?, lang, suggested_listing_ids[], suggested[]}`; written in the client's language with similar listings. Fallback page /admin/ai/reply?lead=ID (Copy / open WhatsApp, LINE, email).
- **Chat bots on the site** — install codes of any chat/bot service (Chatfuel, Tidio, Jivo, Crisp, Botpress, Voiceflow, Chatbase, custom) with rules: pages, language, device, delay; injected before `</body>` (src/lib/bots.js). Import/export as JSON. Bots send leads to `POST /api/bot-lead` (token: Bearer / `x-api-key` / `?token=`; JSON, form or GET) → Leads + Kommo/Telegram routing. Unknown fields are added to the lead text; `ref` links a listing.

## Help for clients
- **🚀 Setup** (`/admin/setup`) — one-time setup checklist with step-by-step guides in EN/RU, automatic status checks and copy buttons (src/content/setup-guide.js).
- **“How this page works”** box on every CMS screen, EN/RU switch (src/content/admin-help.js, views/admin/_help.ejs). In the new design pages with their own help card (src/lib/admin-help.js) keep that one.

## Structure
```
server.js              app, i18n/currency middleware
src/db.js              SQLite schema + settings
src/i18n.js            UI strings EN/RU, dictionaries (types, ownership, views, amenities)
src/lib/search.js      search/filter/sort/pagination, market stats
src/lib/images.js      upload → WebP
src/lib/notify.js      webhook + Telegram forwarding
src/routes/public.js   site pages     src/routes/admin.js  CMS     src/routes/api.js  leads/map/cards
views/                 EJS templates (views/admin = CMS)
public/                css, js, images
```

## Deploy
See [DEPLOY.md](DEPLOY.md): Docker + Caddy on a VPS (auto HTTPS, GitHub Actions auto-deploy) or Render.com blueprint.

## Import from realgoodwin.com
The current site (Nestopa, Next.js) renders all listing data into its public pages, so the import needs no API key.
```bash
npm run scrape:realgoodwin      # ~3 min, ~85 requests → data/import/realgoodwin.json (1415 listings, 432 projects, EN/RU/TH texts)
npm run import:realgoodwin -- --remove-demo   # upsert into the DB and download photos (~28k, a few hours; re-runnable)
npm run redirects:realgoodwin   # data/import/redirects.csv: every old URL (EN/RU/TH) → new URL, for 301s
```
Docker: `docker compose exec app npm run scrape:realgoodwin` etc. (files go to `$DATA_DIR/import`).
Import options: `--no-photos` (data only), `--remote-photos` (link photos to the old CDN for a quick preview), `--refresh-photos`, `--limit N`.
- Listings are matched by ref (`SU…`), projects by slug, so the import can be re-run to sync. Listing slugs are the old ones, so `/property/<slug>-<id>` URLs stay the same.
- Old site marks sold/rented units as "not available" → imported as `sold` / `rented` (hidden from the site, visible in the CMS).
- The old site only has sub-districts (Nong Prue, Na Kluea…). Areas are split by coordinates into Jomtien / Pratumnak / Wongamat / … — the boxes are in `src/importers/realgoodwin/areas.js`.
- Descriptions are converted from HTML to plain text. Thai texts stay in the JSON for a future TH version. Address, unit number, garages, short-term price and the old location go to the private note.

### Daily sync with realgoodwin.com
After the first import the site keeps itself up to date: once a day (default 05:00 in the site time zone) the web process reads realgoodwin.com and applies the changes — new listings, price/text/photo changes, "not available" → Sold/Rented, removed → Draft. Fields edited in the CMS are never overwritten (the last imported value of every field is kept in `import_items`; a field is updated only while the CMS value still equals it). Photos are replaced only while a listing still has exactly the imported set. If the old site returns < 70% of the known listings, nothing is changed.
- Admin → Listings → **Sync** (`/admin/sync`): status, schedule (auto/on/off, hour), **Sync now**, history with per-listing details.
- CLI: `npm run sync:realgoodwin`. Env `RG_SYNC=0` turns the daily run off. New photos are copied to the disk by `src/localize-photos.js` (one copy at a time, `LOCALIZE_PHOTOS=0` to keep them linked).
- Code: `src/lib/rg-sync.js`, route `src/routes/admin-sync.js`, mapping shared with the importer in `src/importers/realgoodwin/rows.js`.

## Next steps (not in prototype)
Blog/articles section, Thai/Chinese languages, XML feed for portals (DDproperty, FazWaz), Kommo API (two-way), image CDN, backups.

## Brand (Goodwin Properties)
- Logo from realgoodwin.com: `public/img/logo.png|webp` (on light), `logo-white.png|webp` (on dark), favicons `favicon-32.png`, `apple-touch-icon.png`, `icon-512.png`, default share image `og-default.jpg`.
- Colours (from the logo and the current site theme): teal `#00A89E` (accents), deep teal `#007B64` (buttons, links), `#00827A` (teal buttons with white text, AA contrast), near-black `#0B0908` (text), dark green-black `#0D1F1C` (hero overlay, footer, CMS sidebar), warm greys `#F5F5F4` / `#E7E5E3`. Variables at the top of `public/css/site.css`.
- Font: Open Sans (same as realgoodwin.com).
- Hero photo `public/img/hero-pattaya.webp` is the one used on realgoodwin.com.

## Content pages
- `/about`, `/guide` (buyer's guide for foreigners with FAQ + FAQPage schema), `/areas` (area hub). Texts EN/RU in `src/content/pages.js`.
- District landing pages `/buy/<area>` get a long SEO text and FAQ (FAQPage JSON-LD) from `src/content/areas.js`; editable in Admin → Areas (FAQ as `Question :: Answer` per line).
- `npm run content` applies bundled texts and brand settings to an existing DB without touching listings (fills only empty/demo fields; `-- --force` overwrites).
blog/articles section, Thai/Chinese languages, XML feed for portals (DDproperty, FazWaz), Kommo API (two-way), image CDN, backups.

## AI bots (Admin → AI → AI bots)
- **Site assistant** — floating “✨ Ask AI” chat for visitors (`public/js/assistant.js`, `public/css/assistant.css`, endpoint `POST /api/assistant`, SSE). Claude with tools: property search (cards in chat), listing details, areas/market stats, live exchange rates (open.er-api.com, 1 h cache, fallback to Settings rates), mortgage/yield calculators, `create_lead` → Leads with form `ai_bot` (+ Kommo/Telegram forwarding, visitor UTMs kept).
- **CMS copilot** — “✨ AI” button on every CMS page (Ctrl+J), endpoint `POST /admin/ai/chat`. Tools: built-in help (`cms_help`), leads report, dashboard stats + all MCP tools (`src/mcp.js` via in-process client). Admins can allow edits (confirmed in chat, logged as `ai-admin`); agents are read-only.
- Settings: on/off, name, avatar, greetings/quick buttons EN/RU, FAQ, instructions, model/effort, monthly $ budget, per-visitor and per-day limits. Conversations with cost: Admin → AI → Bot conversations (table `ai_chats`).
- Code: `src/lib/assistant.js`.

## Tests before release

| Command | What it checks |
|---|---|
| `npm test` | Boots a fresh seeded copy and crawls every public page (EN/RU), sitemap URLs, broken links, SEO tags, every admin screen; security: admin closed to guests, roles, CSRF, brute-force limit, headers, cookies, XSS / SQL-injection probes, lead API limits, private files; backups + restore. ~40 s. |
| `npm run test:e2e` | Real Chromium (desktop + phone): JS errors, failed requests, horizontal scroll, accessibility (axe), lead form saves a lead, admin sign-in. Needs `npm i --no-save playwright axe-core && npx playwright install chromium`. `BASE=https://… npm run test:e2e` checks a live site read-only. |
| `npm run test:load` | N parallel visitors for D seconds (`BASE`, `C`, `D`, `P95_MAX`). Run against a local copy, not the live site. |
| `npm run backup` / `npm run restore -- <file>` | Database copy into `DATA_DIR/backups` (also nightly at 03:30, keeps 14; admins can download one at `/admin/backup.db`). Restore with the app stopped. |

GitHub Actions runs all of it on every pull request (`.github/workflows/test.yml`), plus `npm audit`.
