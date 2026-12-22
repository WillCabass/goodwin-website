// Plain-language "how this page works" cards for the redesigned CMS (views/v2/admin/_help.ejs).
// Keyed by the view name passed to res.render. Written for a first-time user of the CMS:
// short steps, no jargon, what happens on the website after each action.
module.exports = {
  'admin/languages': {
    title: 'How languages work',
    steps: [
      'Website languages: tick Русский and ไทย to give the site /ru/ and /th/ pages. English is the main language and is always on. Press Save.',
      'Every listing has English, Русский and ไทย tabs. Write the English text; when you open another tab, the AI translation is already filled in. Read it and press OK.',
      'Listings without a text in a language show the English text there, so nothing breaks while you translate.',
      'Admin panel language: choose the default for the team. Each person can switch their own language in the account menu (round button top right → Language).',
      'Interface translation: the buttons, menus and hints are translated for Russian and Thai. “Translate the rest with AI” fills the remaining phrases with Claude (needs a Claude key in AI). Any phrase can be corrected by hand in the Phrases table.',
    ],
    tips: ['Google sees each language as a separate page: hreflang tags and sitemap.xml are updated automatically when you switch a language on or off.'],
  },
  'admin/dashboard': {
    title: 'How the dashboard works',
    steps: [
      'The AI summary at the top reads today’s numbers and tells you what matters: leads yesterday, who waits for an answer, which ads gave the cheapest lead, which listing people look at but don’t write about. It is built once a day; press ↻ Refresh for fresh numbers. With a Claude key (AI section) Claude writes it, without a key it is built by simple rules.',
      'What to do today: a ready list. Answer new leads first (after an hour the chance of a deal drops several times), then follow up clients without progress, then fix listings (old prices, few photos, empty texts and SEO). Click a line to open the right page.',
      'Hot leads: the % is an estimate of how likely a deal is, from what the client does on the site after the request: views, favourites, return visits, WhatsApp clicks, and the CRM stage. Call the highest first.',
      'Anomalies warn you when something changes sharply: leads from a channel fell, ads spend money without leads, the site answers slowly, deliveries to Kommo fail.',
      'Funnel, reply time, agent rating and ad spend use the period switch at the top: 7 / 30 / 90 days, or press Dates to pick your own dates (this month, last month, any range). Ad spend and ROI need spend data: Dashboard → Ad spend (Meta / Google Ads automatically or by hand).',
      'Customize: hide widgets you don’t need (✕) and drag the others by ⋮⋮. Every person has their own layout; an agent sees only their own leads and listings.',
    ],
    tips: ['Behaviour (views, favourites) is counted by the site itself from today on, so hot leads and “viewed, but nobody writes” get better after a few days of traffic.'],
  },
  'admin/dash-spend': {
    title: 'How ad spend works',
    steps: [
      'Meta Ads: connect Facebook once in Analytics → Meta, then choose the ad account here. Spend updates every 6 hours.',
      'Google Ads: connect Google in Analytics (again, once, to allow Google Ads), then paste the Customer ID and the developer token from Google Ads → Tools → API Center.',
      'Other channels (TikTok, Yandex, portals, banners): enter the total for a period by hand, it is spread evenly over the days.',
      'Set your commission % so ROI shows real money: commission from won deals minus ad spend.',
    ],
    tips: ['CPL is counted from leads that came with UTM tags or click ids (gclid, fbclid). Keep UTM tags on every ad link.'],
  },
  'admin/dash-catalog': {
    title: 'How to use this list',
    steps: [
      'Choose a problem at the top: no photos, few photos, no description, no price, not updated for 90 days, no SEO title.',
      'The list is sorted by views, so fix the most visited listings first.',
      'Open a listing, fix it and press Save. Texts and SEO can be filled by AI in bulk: AI → Bulk texts.',
    ],
  },
  'admin/listings': {
    title: 'How listings work',
    steps: [
      'Every object for sale or rent is one listing. Only listings with the status Published are visible on the website.',
      'Use the tabs to see drafts, published, reserved, sold and rented objects. Use the search and filters to narrow the list.',
      'Change the status right in the list: pick Sold and the object disappears from search but its page stays (good for Google).',
      'Click a row to edit it. Press “Add listing” to create a new one; it starts as a draft so nobody sees it until you publish.',
    ],
    tips: ['Listings without photos get far fewer requests. The dashboard warns you about them.', 'The tab “Needs check” shows published listings nobody has confirmed recently. Call the owner, open the listing, tick “Checked today” and save: the site shows a “Verified” badge.'],
  },
  'admin/listing-form': {
    title: 'How to fill in a listing',
    steps: [
      'Fastest way: in the green box “✨ Fill everything with AI” type a short title or paste the owner’s message, add photos and press Fill everything. AI fills all fields it can — check the green ones.',
      'Main: choose Sale or Rent, the type and write a clear title, like “2-bedroom sea-view condo in Jomtien”. Russian text is optional but brings Russian-speaking buyers.',
      'Price: enter the price in Thai baht only. The website converts it to USD, EUR and RUB for visitors automatically.',
      'Parameters and Amenities: fill in what you know. Every field you fill becomes a filter buyers can search by.',
      'Photos: drag files into the box. The first photo is the cover in search results; drag photos to change the order.',
      'Map: paste coordinates from Google Maps so the object shows on the map. With coordinates the site also shows “What’s nearby”: beach, mall, hospital, airports.',
      'Checked: after you confirm with the owner that the object is available and the price is right, tick “Checked today”. Buyers see a “Verified” badge.',
      'SEO is optional: leave it empty and the site writes the title and description for Google itself.',
      'Set the status to Published and press Save (or Ctrl+S). The listing appears on the site immediately.',
    ],
    tips: ['You can leave the page without saving only if the bar at the bottom says “All changes saved”.'],
  },
  'admin/projects': {
    title: 'What a project is',
    steps: [
      'A project is a building or a village (for example “Riviera Jomtien”). Listings are linked to a project.',
      'The project page on the site shows its description, facilities, map and all its available units.',
      'Create the project once, then choose it in each listing of that building.',
    ],
  },
  'admin/project-form': {
    title: 'How to fill in a project',
    steps: [
      'Write the name as people search for it, then the area, the stage (off-plan, under construction or ready) and the completion year.',
      'Add a cover photo and a short description in English and, if you can, in Russian.',
      'Tick the facilities: pool, gym, security and so on. They appear as icons on the project page.',
      'Press Save. All listings linked to this project will show these details.',
    ],
  },
  'admin/areas': {
    title: 'Areas and landing pages',
    steps: [
      'Areas are the districts of Pattaya: Jomtien, Pratumnak, Wongamat and so on.',
      'Each area gets its own pages on the site, like “Condos for sale in Jomtien”. These pages bring visitors from Google.',
      'Write a short intro and a longer text about the area in both languages. Even 3 to 5 sentences help Google rank the page.',
    ],
  },
  'admin/leads': {
    title: 'How to work with leads (CRM)',
    steps: [
      'Every request from the site lands here with its source: Google Ads, Meta Ads, Google search, Instagram, direct and so on. Calls and walk-ins you add with “Add lead”.',
      'Answer the New column first. A card with an orange edge has waited more than an hour.',
      'Drag a card to the next stage: Contacted → Qualified (real budget and plans) → Viewing → Won. Dropping on Won asks for the deal value, dropping on Lost asks for the reason.',
      'Junk goes to Spam. Rate quality with 👍 / 👎 in the card if the stage does not say it.',
      'Click a card to see the message, reply via WhatsApp, write a reply with AI, or open the full card with history and all ad tags.',
      'Use “My leads” in the filter to see only your clients.',
    ],
    tips: ['Stages and quality are sent to Google Analytics and Meta automatically, so the ads learn which leads are real. The more honestly you mark them, the cheaper good clients get.'],
  },
  'admin/crm-lead': {
    title: 'Lead card',
    steps: [
      'Left: what the client wrote and the qualification form. Right: where the client came from and where the lead was sent.',
      'Change the stage and press Save. For Lost choose the reason, for Won enter the deal value.',
      'Write a comment after every call (“no answer”, “sent 3 options”). The whole team sees the history.',
      'If the box “This client wrote before” appears, it is a repeat client: check the old request first.',
      'Tasks: write the next step (“call back”, “send 3 options”), pick when, press “Add task”. At that time the agent gets a Telegram reminder. Tick the box when it is done.',
    ],
  },
  'admin/crm-deals': {
    title: 'Deals',
    steps: [
      'A deal starts when the client chooses a property. Open the lead and fill in the block “Deal”.',
      'Pick the stage: Reserved → Deposit paid → Contract signed → Transfer / move-in → Commission paid.',
      'Enter the deal value and the commission (amount or %). Without them the commission is value × the % from Dashboard settings (3% by default).',
      'This page shows all deals by stage and how much commission is in progress and already received.',
    ],
    tips: [
      'Contract signed moves the lead to Won automatically; Fell through moves it to Lost.',
      'Agents see only their own deals. Filter by year for your annual results.',
    ],
  },
  'admin/crm-inbox': {
    title: 'Inbox',
    steps: [
      'Connect the Telegram bot or LINE in Buyers → Channels (the same bot that sends new listings).',
      'When a client writes to the bot, the message appears here and a lead is created (source: Telegram or LINE).',
      'Open the conversation, type the answer and press Send. The client gets it in their messenger.',
      'The agent of the lead gets a Telegram alert about every new message (CRM → Telegram, “Client wrote to the bot”).',
    ],
    tips: [
      'The first message gets an automatic “thank you, an agent will answer shortly”. Change or switch it off in Inbox settings below.',
      'WhatsApp is not here: WhatsApp Business API is paid and needs Meta approval. Clients who write on WhatsApp go straight to the agent’s phone.',
      'Conversations with the AI assistant on the site are listed under the messages.',
    ],
  },
  'admin/crm-tasks': {
    title: 'Tasks',
    steps: [
      'Here are all next steps with clients: Overdue (red), Today and Later.',
      'Tick the box when a task is done. Click the client name to open the lead.',
      'Add tasks on a lead page, block “Tasks”. Follow-up plans add tasks automatically when a lead changes stage.',
    ],
    tips: [
      'Agents see only tasks of their own leads. Managers can filter by agent.',
      'Telegram reminds about a task when it is due: turn on “Task is due” in CRM → Telegram.',
    ],
  },
  'admin/crm-sequences': {
    title: 'Follow-up plans',
    steps: [
      'Each stage has its own plan: what to do and how long after the lead enters the stage.',
      'Press “+ Step” to add a step. “Task for agent” appears in Tasks and in Telegram. “Email to client” is sent automatically if the client left an email.',
      'In emails you can use {name} (client first name), {agent}, {company}, {phone} and {listing}.',
      'Press “Save plans”. They apply to leads that change stage from now on.',
    ],
    tips: [
      'Emails need email sending set up in Buyers → Email. Without it the step is marked “not sent” in the lead history.',
      'When a lead moves on, steps left from the old stage are closed automatically, so agents never see outdated tasks.',
      '“Client is back on the site” sends Telegram when someone who already wrote to you opens the site again after 12+ hours.',
    ],
  },
  'admin/crm-new': {
    title: 'Adding a lead by hand',
    steps: [
      'Add every client who called, came to the office or wrote in a messenger, so the reports show all sources, not only the website.',
      'Choose how the client found you. This becomes the source in the reports.',
      'Leave Agent on “Auto” to use the distribution rules, or pick the agent.',
    ],
  },
  'admin/crm-report': {
    title: 'Which ads bring real clients',
    steps: [
      'Each row is a source: channel, campaign, keyword or ad. Switch the grouping at the top.',
      '“Target” is the share of good leads among those you rated. A cheap source with 10% target leads is often more expensive than a pricey one with 70%.',
      'Look at “Won” and “Deal value” to see which campaigns actually sell. Click a row to open its leads.',
      '“Why leads are lost” shows what to fix: wrong targeting (budget, area) or slow replies.',
    ],
    tips: ['The report is only as good as the stages you set. Mark leads in the board every day.'],
  },
  'admin/crm-agents': {
    title: 'Personal links and lead distribution',
    steps: [
      'Copy your personal link and share it in your WhatsApp, Instagram or on a business card (press QR for a QR code).',
      'Anyone who opens your link is remembered for 90 days. Their requests are assigned to you automatically.',
      'Admins: choose who else gets leads. Switch off “Gets leads” for people on holiday.',
    ],
  },
  'admin/crm-telegram': {
    title: 'Telegram notifications',
    steps: [
      'Step 1: create a bot in @BotFather (open the guide below, it takes 2 minutes) and paste its token.',
      'Step 2: press a button to connect a chat: your own Telegram, the office group or a channel. Telegram opens, press Start, and the chat appears here.',
      'Step 3: for each chat tick what it should get: new leads, reminders, deals, the daily summary…',
      'For an agent, connect their own chat with “For agent”: they get only their leads.',
      'Press Test next to a chat to check it.',
    ],
    tips: ['The same bot also sends new listings to buyers (Buyers) and can post to your channel (Auto posting), so one bot is enough.'],
  },
  'admin/crm-integrations': {
    title: 'Connect your CRM',
    steps: [
      'Using Kommo? Open the Kommo block and follow the 6 steps. Leads go there with UTM tags, and stages come back.',
      'Another CRM (Bitrix24, HubSpot, Pipedrive…) or Google Sheets? Add a webhook: directly for Bitrix24, or through Make / Zapier / n8n for the rest.',
      'Your developer can use the API to add leads and send stages back from any system.',
      'Google Ads: set up the daily file once, and Google learns from qualified leads and deals.',
      'After any change press Test and check the Delivery log at the bottom.',
    ],
    tips: ['Leads are always saved here first. If an outside system is down, nothing is lost: open the lead and press “Send again”.'],
  },
  'admin/users': {
    title: 'Users: who works in the CMS',
    steps: [
      'To add a person, fill in “Invite someone” on the right: name, email and role. Press “Create invitation”.',
      'Send the link it shows in WhatsApp, LINE or email (buttons are right there). The person opens it, sets a password and is in. The link works once, for 7 days.',
      'The role decides what the person sees: Administrator (everything), Sales manager (all listings and leads, assigns leads), Agent (own leads, edits own listings), Marketer (SEO, analytics, AI). Edit roles or make your own in “Roles & rights”.',
      'When someone leaves, open them and switch “Active” off. Their listings and leads stay. Use “Remove” only if they should disappear completely: you choose who gets their listings and leads.',
    ],
    tips: [
      'Status “Invited” means they haven\'t used the link yet. Open the person and press “New invitation link” if it got lost.',
      'There is always at least one active Administrator: the CMS won\'t let you switch off or demote the last one.',
      'Lost phone? Open the person and tick “Reset two-step sign-in”.',
      'Public profile: each agent gets a page on the site, /agents/<personal link code>, with photo, languages, “About” text and their listings. Requests from that page go straight to the agent. Switch “Public profile” off to hide it.',
    ],
  },
  'admin/roles': {
    title: 'Roles & rights',
    steps: [
      'The table shows every role and what it allows. Press “Edit” under a role to change it.',
      'Listings: “All” = sees and edits every listing; “Sees all, edits only own” = can answer buyers about any listing but changes only their own; “Only own” = sees only their own.',
      'Leads: “All” or “Only leads assigned to them”. Turn on “Manage leads” for people who hand out leads, delete or export them.',
      'Without “Publish listings” new listings stay drafts until a manager publishes them. Good for new agents.',
      'Press “Save role”. It applies to everyone with this role at once. Need a different mix? Press “New role”.',
    ],
    tips: ['The Administrator role always has every right, so nobody can lock the agency out.', 'A role can be deleted only when nobody has it.'],
  },
  'admin/app': {
    title: 'Mobile app is coming',
    steps: [
      'We are building a phone app for this admin: new leads with push notifications, quick replies and adding listings from your phone.',
      'You will sign in with the same email and password as in this admin. All leads and listings will be the same.',
      'The Google Play and App Store buttons will start working on release day. Nothing to install or set up now.',
      'Until then the admin already works in a phone browser: open this site on your phone and add it to the home screen.',
    ],
  },
  'admin/support': {
    title: 'How to get help fast',
    steps: [
      'Something broken or unclear? Write to us in WhatsApp or LINE. It is the fastest way, we usually answer within working hours.',
      'Describe what you did, what you expected and what happened instead. A screenshot saves a lot of time.',
      'Press "Copy system info" and paste it into your message. It tells us your site address and version, so we do not have to ask.',
      'Before writing, try the ? button on the page you are stuck on. Every screen has its own short instructions.',
    ],
  },
  'admin/settings': {
    title: 'Site settings',
    steps: [
      'Fill these in once when the site is launched. They are used on every page.',
      'General: your time zone and date format, the default currency for visitors, what a new listing starts with and how long you stay signed in.',
      'Company: company name and slogans. Contacts: phone, WhatsApp, LINE, Telegram, email and social links.',
      'Brand: your logos, colours, short name and CMS name, plus your own About text. Pick logo files and press “Upload logos”; colours and names are saved with the main Save button.',
      'Forms & leads: Telegram alerts about new requests. CRM connections (Kommo, webhooks, API) are in CRM → Integrations.',
      'Analytics: Google Tag Manager, Google Analytics and Meta Pixel IDs. Paste only the ID, not the whole code.',
      'Press Save at the bottom. Changes appear on the site immediately.',
    ],
    tips: ['A green dot in the menu on the left means the section is filled in. A grey dot means something is still empty.'],
  },
  'admin/seo-pages': {
    title: 'How SEO works here',
    steps: [
      'The site already writes a title, description and H1 for every page automatically. You do not have to touch anything.',
      'Open a page here only when you want to write its Google title and text by hand. A manual text always wins over the automatic one.',
      'Use the filter to find a page, or paste any address from the site into “Edit SEO of any URL”.',
    ],
    tips: ['Listings and projects have their own SEO block at the bottom of their edit form.'],
  },
  'admin/seo-page': {
    title: 'Editing one page',
    steps: [
      'The grey box shows what Google sees on this page right now.',
      'Type a new title (up to 60 characters) and description (up to 160). The preview shows how it will look in Google.',
      'Fill in English and Russian, then press Save. Leave a field empty to keep the automatic text.',
      'Not sure what to write? Press “Generate with AI” and edit the result.',
    ],
  },
  'admin/seo-redirects': {
    title: 'Redirects',
    steps: [
      'A redirect sends visitors and Google from an old address to a new one, so you do not lose traffic.',
      'Add one when you delete a page or move it. Use 301 (permanent) in almost every case.',
      'When you change the address of a listing or project, the redirect is created automatically.',
    ],
  },
  'admin/seo-audit': {
    title: 'SEO audit',
    steps: [
      'The site checks itself for common problems: missing descriptions, duplicate titles, listings without photos and so on.',
      'Start with the biggest groups. Click an item to open it and fix it.',
    ],
  },
  'admin/seo-settings': {
    title: 'SEO templates',
    steps: [
      'Templates write titles and descriptions for thousands of pages at once. Words in {curly brackets} are replaced with the real data.',
      'Change a template only if you want a different style for all pages of that kind.',
      'Verification codes from Google, Yandex and Bing go here too.',
    ],
  },
  'admin/seo-gsc': {
    title: 'Google Search Console',
    steps: [
      'Search Console is a free Google service that shows how your site appears in Google.',
      'Connect your Google account once, then press “Send to Google” to submit the sitemap with all pages.',
      'Google usually starts showing new pages within a few days.',
    ],
  },
  'admin/analytics': {
    title: 'Connect analytics',
    steps: [
      'Analytics shows where visitors come from and which ads bring requests. Connect at least Google Analytics 4.',
      'Press “Connect with Google” (or Yandex, Meta) and sign in with the account that owns the counter. Or paste the ID by hand.',
      'Conversions (form sent, WhatsApp click, call) are already set up: the site sends them to every connected service.',
      'Press Save. Data appears in Google Analytics within a few minutes.',
    ],
    tips: ['Each block has its own step-by-step guide. Open it if you are not sure where to find an ID.'],
  },
  'admin/sign-in': {
    title: 'Sign in with Google, LINE or Microsoft',
    steps: [
      'Let your team log in with their work Google, LINE or Microsoft account instead of a password.',
      'Follow the guide for one provider: create the app there, copy the two keys here and press Save.',
      'Choose who may log in: only people you added, anyone with your company email, or anyone after your approval.',
      'Buttons on the login page: while you are setting things up, all methods are shown and the ones not switched on yet are grey. When you are done, pick “Only methods that are switched on”.',
      'Forgot password on the login page sends a reset link by email. It needs the email server from Buyers → Channels → Email; without it the page tells people to ask an admin for a new invitation link.',
    ],
  },
  'admin/security': {
    title: 'Keep your account safe',
    steps: [
      'This page is about your own login only. Every team member has their own Security page (the shield icon at the top).',
      'Two-step sign-in: press “Set up two-step sign-in”, install Google Authenticator on your phone, scan the square code and type the 6-digit number. From then on the CMS asks for a fresh code after your password.',
      'Save the backup codes it shows you (print them or keep them in a password manager). Each one works once if your phone is lost.',
      'Change password: type the current one, then the new one twice (at least 8 characters).',
      'Change email: type the new email and confirm with your current password. Next time sign in with the new email.',
    ],
    tips: [
      'Lost your phone and the backup codes? An administrator can reset two-step sign-in for you in Users → Edit.',
      'Admins can make two-step sign-in required for the whole team in Users → Sign-in options.',
    ],
  },
  'admin/integrations': {
    title: 'How integrations work',
    steps: [
      'Every card is one outside service your website can work with. A green dot means it already works.',
      'Press a card to open its page. Each page has step-by-step instructions, usually 3–5 minutes of work.',
      'Cards marked “New” are set up right here. Other cards open the section where that service lives (CRM, Analytics, SEO, AI, Auto posting).',
      'Start with the alerts about new leads, the viewings calendar and Canva: they help agents every day.',
    ],
    tips: ['Agents see only the cards they can use themselves: the calendar and Canva.'],
  },
  'admin/integ-calendar': {
    title: 'Viewings in the phone calendar',
    steps: [
      'Copy your personal link and add it to Google Calendar, iPhone or Outlook once (instructions below the link).',
      'Book viewings in the lead card: block “Viewing”, date and time, Save. The viewing appears in the calendar of the agent the lead is assigned to.',
      'The manager can create a team calendar link with the viewings of all agents.',
    ],
    tips: ['Keep the link private: anyone with it sees the client names and phones of your viewings. Make a new link if it got out.'],
  },
  'admin/integ-chat': {
    title: 'Alerts about new leads in team chats',
    steps: [
      'Choose the chat your team uses: Slack, Google Chat, Discord, Microsoft Teams, WeCom, Feishu/Lark or DingTalk.',
      'Open the instructions under its name, create a webhook in that chat (2–3 minutes) and copy its address.',
      'Paste the address, press Save, then Send test. A test message appears in the chat.',
    ],
  },
  'admin/integ-sheets': {
    title: 'Leads in Google Sheets',
    steps: [
      'Press Create link.',
      'Copy the formula and paste it into cell A1 of a new Google table. The leads appear in a few seconds.',
      'Share the Google table with the owner or accountant. Google refreshes it about once an hour.',
    ],
  },
  'admin/integ-canva': {
    title: 'Designs in Canva',
    steps: [
      'Open any listing and press the Canva button at the top, or pick a listing on this page.',
      'Choose the format: post, story, flyer or ad banner. Canva opens; drag the listing photos into a template and copy the caption.',
      'Optional: the admin creates a Canva app once (steps on the right), then every agent presses Connect my Canva and the photos go to Canva by themselves.',
    ],
  },
  'admin/integ-canva-listing': {
    title: 'Make a design for this listing',
    steps: [
      'Press the format you need. Canva opens in a new tab.',
      'Drag the photos from step 2 into the design (or save them and upload to Canva).',
      'Copy the caption in English or Russian for the post.',
    ],
  },
  'admin/integ-international': {
    title: 'Buyers from abroad',
    steps: [
      'Cookies: keep “Only to visitors from Europe and the UK”. This makes analytics and Google/Meta ads legal for European visitors.',
      'Video viewings: choose the apps you use for video calls. Buyers book a time in their own time zone, the lead comes to the CRM.',
      'China: switch on the WeChat button and add your WeChat ID. Baidu needs a Chinese phone number, skip it if you have none.',
    ],
  },
};
