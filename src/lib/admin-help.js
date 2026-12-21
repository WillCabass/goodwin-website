// Plain-language "how this page works" cards for the redesigned CMS (views/v2/admin/_help.ejs).
// Keyed by the view name passed to res.render. Written for a first-time user of the CMS:
// short steps, no jargon, what happens on the website after each action.
module.exports = {
  'admin/dashboard': {
    title: 'Start here',
    steps: [
      'The numbers at the top are live: new leads, listings on the site, drafts and sold objects. Click any of them to open the list.',
      'The chart shows how many requests came from the website each day. A day with zero usually means no traffic or a broken form, so check it.',
      'Answer new leads first. A lead that waits more than an hour is far less likely to buy.',
      'Press Ctrl+K (⌘K on Mac) anywhere to find a listing by its ref or title, or to jump to any page.',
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
    tips: ['Listings without photos get far fewer requests. The dashboard warns you about them.'],
  },
  'admin/listing-form': {
    title: 'How to fill in a listing',
    steps: [
      'Main: choose Sale or Rent, the type and write a clear title, like “2-bedroom sea-view condo in Jomtien”. Russian text is optional but brings Russian-speaking buyers.',
      'Price: enter the price in Thai baht only. The website converts it to USD, EUR and RUB for visitors automatically.',
      'Parameters and Amenities: fill in what you know. Every field you fill becomes a filter buyers can search by.',
      'Photos: drag files into the box. The first photo is the cover in search results; drag photos to change the order.',
      'Map: paste coordinates from Google Maps so the object shows on the map.',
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
    title: 'How to work with leads',
    steps: [
      'Every form on the website lands here, with the source: Google, Facebook, direct and so on.',
      'Drag a card from New to In progress when you start talking to the client, then to Won or Lost.',
      'Click a card to see the full message, the page it came from and the advertising tags, and to add a note.',
      'Leads are also sent to Telegram and your CRM if you set that up in Settings → Forms & leads.',
    ],
    tips: ['Spam goes to the Spam column. It is not counted in the dashboard numbers.'],
  },
  'admin/users': {
    title: 'Team access',
    steps: [
      'Add every agent who should work in the CMS. Each person gets their own login.',
      'Role Agent can edit listings and leads. Role Admin can also change settings and the team.',
      'Turn a person off instead of deleting them, so their listings and leads stay assigned.',
    ],
  },
  'admin/settings': {
    title: 'Site settings',
    steps: [
      'Fill these in once when the site is launched. They are used on every page.',
      'General: your time zone and date format, the default currency for visitors, what a new listing starts with and how long you stay signed in.',
      'Company: company name and slogans. Contacts: phone, WhatsApp, LINE, Telegram, email and social links.',
      'Forms & leads: where new requests are sent (Telegram, CRM webhook).',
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
      'Lost your phone and the backup codes? An admin can reset two-step sign-in for you in Team → Edit.',
      'Admins can make two-step sign-in required for the whole team in Team → Sign-in options.',
    ],
  },
};
