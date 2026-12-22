// Step-by-step setup guide shown in Admin → Setup (EN + RU). Written for the site owner, not a developer.
// {redirect}, {mcp}, {sitemap}, {site} are replaced with real values; [[copy:...]] renders a copy button.
module.exports = [
  {
    id: 'basics', icon: '🏢',
    title: { en: 'Company details & contacts', ru: 'Данные компании и контакты' },
    why: { en: 'Shown in the header, footer, contact buttons and in Google (company card / schema.org).', ru: 'Показываются в шапке, подвале, кнопках связи и в Google (карточка компании, schema.org).' },
    steps: {
      en: ['Open <a href="/admin/settings">Settings</a>.', 'Fill in company name, phone, WhatsApp (digits only, with country code, e.g. 66836333300), LINE, email, address, Facebook and Instagram links.', 'Set your real Google rating and number of reviews (or leave the rating empty).', 'Press <b>Save settings</b>.'],
      ru: ['Откройте <a href="/admin/settings">Settings</a>.', 'Заполните название компании, телефон, WhatsApp (только цифры с кодом страны, например 66836333300), LINE, email, адрес, ссылки на Facebook и Instagram.', 'Укажите реальный рейтинг Google и число отзывов (или оставьте рейтинг пустым).', 'Нажмите <b>Save settings</b>.'],
    },
  },
  {
    id: 'indexing', icon: '🌐',
    title: { en: 'Open the site for search engines', ru: 'Открыть сайт для поисковиков' },
    why: { en: 'A test copy of the site is hidden from Google on purpose. The live site on your main domain must be open.', ru: 'Тестовая копия сайта специально скрыта от Google. Рабочий сайт на основном домене должен быть открыт.' },
    steps: {
      en: ['If this page shows “hidden from search”, the server runs with the setting <code>NOINDEX=1</code>.', 'For the live site, ask your developer/hosting to remove <code>NOINDEX</code> (on Render: service → Environment → delete NOINDEX → Save) and set <code>BASE_URL</code> to your domain, e.g. https://realgoodwin.com.', 'Check <a href="/robots.txt" target="_blank">robots.txt</a>: it must not contain <code>Disallow: /</code>.'],
      ru: ['Если здесь написано «скрыт от поиска», сервер запущен с настройкой <code>NOINDEX=1</code>.', 'Для рабочего сайта попросите разработчика/хостинг убрать <code>NOINDEX</code> (в Render: сервис → Environment → удалить NOINDEX → Save) и указать <code>BASE_URL</code> = ваш домен, например https://realgoodwin.com.', 'Проверьте <a href="/robots.txt" target="_blank">robots.txt</a>: там не должно быть <code>Disallow: /</code>.'],
    },
  },
  {
    id: 'gsc', icon: '🔍',
    title: { en: 'Google Search Console: verify the site and send the sitemap', ru: 'Google Search Console: подтвердить сайт и отправить sitemap' },
    why: { en: 'Google learns about all your pages faster and you see which pages are indexed and which have errors. Takes ~10 minutes once.', ru: 'Google быстрее узнаёт обо всех страницах, а вы видите, какие страницы в индексе и где ошибки. Настраивается один раз, ~10 минут.' },
    parts: [
      { title: { en: '1. Create a Google Cloud project and turn on two APIs', ru: '1. Создайте проект в Google Cloud и включите два API' }, steps: {
        en: ['Open <a href="https://console.cloud.google.com/projectcreate" target="_blank">Google Cloud → New project</a>, name it e.g. “Website”, press <b>Create</b>. (Sign in with the Google account that should own the site.)', 'Open <a href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com" target="_blank">Google Search Console API</a> → <b>Enable</b>.', 'Open <a href="https://console.cloud.google.com/apis/library/siteverification.googleapis.com" target="_blank">Site Verification API</a> → <b>Enable</b>.'],
        ru: ['Откройте <a href="https://console.cloud.google.com/projectcreate" target="_blank">Google Cloud → New project</a>, назовите, например, «Website», нажмите <b>Create</b>. (Войдите в Google-аккаунт, который будет владельцем сайта.)', 'Откройте <a href="https://console.cloud.google.com/apis/library/searchconsole.googleapis.com" target="_blank">Google Search Console API</a> → <b>Enable</b>.', 'Откройте <a href="https://console.cloud.google.com/apis/library/siteverification.googleapis.com" target="_blank">Site Verification API</a> → <b>Enable</b>.'] } },
      { title: { en: '2. Set up the consent screen', ru: '2. Настройте экран согласия' }, steps: {
        en: ['Open <a href="https://console.cloud.google.com/apis/credentials/consent" target="_blank">OAuth consent screen</a> → <b>Get started</b>.', 'App name: your company; support email: yours; Audience: <b>External</b>; contact email: yours → <b>Create</b>.', 'In <b>Audience → Test users</b> press <b>Add users</b> and add your Google email.'],
        ru: ['Откройте <a href="https://console.cloud.google.com/apis/credentials/consent" target="_blank">OAuth consent screen</a> → <b>Get started</b>.', 'App name — название компании; support email — ваш; Audience — <b>External</b>; contact email — ваш → <b>Create</b>.', 'В разделе <b>Audience → Test users</b> нажмите <b>Add users</b> и добавьте свой Google email.'] } },
      { title: { en: '3. Create the OAuth client', ru: '3. Создайте OAuth-клиент' }, steps: {
        en: ['Open <a href="https://console.cloud.google.com/apis/credentials" target="_blank">Credentials</a> → <b>Create credentials → OAuth client ID</b>.', 'Application type: <b>Web application</b>.', 'Authorized redirect URIs → <b>Add URI</b> and paste: [[copy:{redirect}]]', 'If you use “Sign in with Google” for the admin, also add its URI: [[copy:{googleLogin}]]', 'Press <b>Create</b>, copy <b>Client ID</b> and <b>Client secret</b>.', 'Paste them on the <a href="/admin/seo/gsc">Google Search Console</a> page → <b>Save</b>.'],
        ru: ['Откройте <a href="https://console.cloud.google.com/apis/credentials" target="_blank">Credentials</a> → <b>Create credentials → OAuth client ID</b>.', 'Application type: <b>Web application</b>.', 'Authorized redirect URIs → <b>Add URI</b> и вставьте: [[copy:{redirect}]]', 'Если для входа в админку используется «Войти через Google», добавьте и этот адрес: [[copy:{googleLogin}]]', 'Нажмите <b>Create</b>, скопируйте <b>Client ID</b> и <b>Client secret</b>.', 'Вставьте их на странице <a href="/admin/seo/gsc">Google Search Console</a> → <b>Save</b>.'] } },
      { title: { en: '4. Connect and send the sitemap', ru: '4. Подключите и отправьте sitemap' }, steps: {
        en: ['On the <a href="/admin/seo/gsc">Google Search Console</a> page press <b>Connect Google Search Console</b>, choose your Google account, allow access (if Google warns “app isn’t verified”, press <b>Continue</b> — it is your own app).', 'Press <b>Submit sitemap to Google</b>. The site is verified and added to Search Console automatically.', 'Done. In 1–3 days Google shows the status in the “Sitemaps in Google” table. Press the button again after big changes (e.g. many new listings) — Google also re-reads the sitemap by itself.'],
        ru: ['На странице <a href="/admin/seo/gsc">Google Search Console</a> нажмите <b>Connect Google Search Console</b>, выберите Google-аккаунт и разрешите доступ (если Google пишет «приложение не проверено» — нажмите <b>Продолжить</b>, это ваше собственное приложение).', 'Нажмите <b>Submit sitemap to Google</b>. Сайт подтвердится и добавится в Search Console автоматически.', 'Готово. Через 1–3 дня в таблице «Sitemaps in Google» появится статус. После крупных изменений (например, много новых объектов) нажмите кнопку ещё раз — Google и сам периодически перечитывает sitemap.'] } },
    ],
  },
  {
    id: 'yandex', icon: '🟡',
    title: { en: 'Yandex Webmaster (Russian-speaking buyers)', ru: 'Яндекс Вебмастер (русскоязычные покупатели)' },
    why: { en: 'Many Russian-speaking buyers search in Yandex. Without it the /ru/ pages are indexed slowly.', ru: 'Многие русскоязычные покупатели ищут в Яндексе. Без него страницы /ru/ индексируются медленно.' },
    steps: {
      en: ['Open <a href="/admin/seo/yandex">SEO → Yandex</a> and follow the short guide there (one Yandex OAuth app, ~5 minutes; skip it if Yandex Metrica is already connected in Analytics).', 'Press <b>Connect Yandex Webmaster</b> — the site is added and verified automatically.', 'Press <b>📤 Send sitemap to Yandex</b>.', 'Then switch on <a href="/admin/seo/indexnow">IndexNow</a> — new listings get into Yandex and Bing within hours.'],
      ru: ['Откройте <a href="/admin/seo/yandex">SEO → Yandex</a> и пройдите короткую инструкцию (одно OAuth-приложение Яндекса, ~5 минут; пропустите, если Яндекс Метрика уже подключена в Analytics).', 'Нажмите <b>Connect Yandex Webmaster</b> — сайт добавится и подтвердится сам.', 'Нажмите <b>📤 Send sitemap to Yandex</b>.', 'Затем включите <a href="/admin/seo/indexnow">IndexNow</a> — новые объекты будут попадать в Яндекс и Bing за часы.'],
    },
  },
  {
    id: 'domain', icon: '🔒',
    title: { en: 'Your domain and SSL', ru: 'Свой домен и SSL' },
    why: { en: 'The lock 🔒 and one main address are a must for Google. The certificate is free and renewed automatically.', ru: 'Замочек 🔒 и один главный адрес обязательны для Google. Сертификат бесплатный и продлевается сам.' },
    steps: {
      en: ['Connect the domain at the hosting — step-by-step on <a href="/admin/seo/domain">SEO → Domain & SSL</a>.', 'Press <b>Check</b> there: the certificate and http → https must be ✅.', 'Tick <b>Always open over https</b> and <b>One main domain</b> → <b>Save</b>.'],
      ru: ['Подключите домен на хостинге — пошагово на странице <a href="/admin/seo/domain">SEO → Domain & SSL</a>.', 'Нажмите там <b>Check</b>: сертификат и http → https должны быть ✅.', 'Отметьте <b>Always open over https</b> и <b>One main domain</b> → <b>Save</b>.'],
    },
  },
  {
    id: 'bing', icon: '🔷', optional: true,
    title: { en: 'Bing (optional, 2 minutes)', ru: 'Bing (по желанию, 2 минуты)' },
    why: { en: 'Bing also feeds ChatGPT search and Copilot.', ru: 'Данные Bing используются и в поиске ChatGPT, и в Copilot.' },
    steps: {
      en: ['After Google Search Console is set up, open <a href="https://www.bing.com/webmasters" target="_blank">Bing Webmaster Tools</a>.', 'Choose <b>Import from Google Search Console</b> and sign in with the same Google account — sites and sitemaps are copied automatically.'],
      ru: ['После настройки Google Search Console откройте <a href="https://www.bing.com/webmasters" target="_blank">Bing Webmaster Tools</a>.', 'Выберите <b>Import from Google Search Console</b> и войдите тем же Google-аккаунтом — сайты и sitemap перенесутся автоматически.'],
    },
  },
  {
    id: 'analytics', icon: '📈',
    title: { en: 'Analytics and ads tracking', ru: 'Аналитика и рекламные пиксели' },
    why: { en: 'To see where leads come from and optimise ads. Lead forms already send the conversion events.', ru: 'Чтобы видеть, откуда приходят заявки, и оптимизировать рекламу. Формы заявок уже отправляют события конверсий.' },
    steps: {
      en: ['Open <a href="/admin/analytics">📈 Analytics</a>.', 'Connect Google (GA4, Google Ads, Tag Manager), Yandex Metrica and Meta Pixel — each block has its own step-by-step instructions.', 'Press <b>Save</b>, then open the site, send a test lead and check that it appears in GA4 → Realtime.'],
      ru: ['Откройте <a href="/admin/analytics">📈 Analytics</a>.', 'Подключите Google (GA4, Google Ads, Tag Manager), Яндекс Метрику и Meta Pixel — в каждом блоке своя пошаговая инструкция.', 'Нажмите <b>Save</b>, затем откройте сайт, отправьте тестовую заявку и проверьте, что она появилась в GA4 → Realtime.'],
    },
  },
  {
    id: 'ai', icon: '✨',
    title: { en: 'AI assistant: “Generate with AI” and “Translate” buttons', ru: 'AI-помощник: кнопки «Generate with AI» и «Translate»' },
    why: { en: 'Writes SEO titles, descriptions and texts and translates listings EN → RU in one click. You pay Anthropic directly for usage (usually cents per listing).', ru: 'Пишет SEO-заголовки, описания и тексты и переводит объекты EN → RU в один клик. Оплата напрямую Anthropic по факту использования (обычно центы за объект).' },
    steps: {
      en: ['Sign up at <a href="https://platform.claude.com/" target="_blank">Claude Console</a>.', 'In <b>Billing</b> add a payment card and buy credits (e.g. $10 is enough to start).', 'Open <a href="https://platform.claude.com/keys/api-keys" target="_blank">API keys</a> → <b>Create key</b> (if asked, choose “Somewhere else”), name it “Website”, copy the key (starts with sk-ant-). It is shown only once.', 'Paste it in <a href="/admin/ai">AI → AI buttons</a> → <b>Save</b>.', 'Try it: open any listing → SEO block → <b>✨ Generate with AI</b>. Check the text and press <b>Save</b> — nothing is published automatically.'],
      ru: ['Зарегистрируйтесь в <a href="https://platform.claude.com/" target="_blank">Claude Console</a>.', 'В разделе <b>Billing</b> привяжите карту и пополните баланс (для старта хватит $10).', 'Откройте <a href="https://platform.claude.com/keys/api-keys" target="_blank">API keys</a> → <b>Create key</b> (если спросит — выберите «Somewhere else»), назовите «Website», скопируйте ключ (начинается с sk-ant-). Он показывается только один раз.', 'Вставьте его в <a href="/admin/ai">AI → AI buttons</a> → <b>Save</b>.', 'Проверьте: откройте любой объект → блок SEO → <b>✨ Generate with AI</b>. Просмотрите текст и нажмите <b>Save</b> — без этого ничего не публикуется.'],
    },
  },
  {
    id: 'mcp', icon: '🤖',
    title: { en: 'Manage the site by chatting with Claude (MCP)', ru: 'Управление сайтом через чат с Claude (MCP)' },
    why: { en: 'Connect the site to claude.ai and ask in plain words: “run an SEO audit and fix the 10 worst listings”, “write Russian descriptions for villas in Jomtien”, “make a redirect from the old page”. Every change is logged.', ru: 'Подключите сайт к claude.ai и просите обычными словами: «проведи SEO-аудит и исправь 10 худших объектов», «напиши русские описания для вилл в Джомтьене», «сделай редирект со старой страницы». Все изменения записываются в журнал.' },
    steps: {
      en: ['Open <a href="/admin/ai/mcp">AI → Claude chat & MCP</a> → <b>Create token & enable</b>. Choose <b>Read-only</b> if Claude should only advise.', 'In Claude open <a href="https://claude.ai/customize/connectors" target="_blank">Customize → Connectors</a> → <b>Add</b> → <b>Add custom connector</b>.', 'Name: your company; URL: [[copy:{mcp}]] → <b>Continue</b>.', 'Sign-in: choose <b>API key</b> and paste the <b>Token</b> from the MCP page (“Send as” — leave as is). If the dialog has no “API key”, choose <b>No sign-in</b>, open <b>Request headers</b> (under Advanced), header <code>x-api-key</code>, value — the token. Press <b>Add</b>.', 'In a new chat turn the connector on (“+” → Connectors) and write, for example: “Run the SEO audit of our site and suggest fixes”.'],
      ru: ['Откройте <a href="/admin/ai/mcp">AI → Claude chat & MCP</a> → <b>Create token & enable</b>. Выберите <b>Read-only</b>, если Claude должен только советовать.', 'В Claude откройте <a href="https://claude.ai/customize/connectors" target="_blank">Customize → Connectors</a> → <b>Add</b> → <b>Add custom connector</b>.', 'Name — название компании; URL: [[copy:{mcp}]] → <b>Continue</b>.', 'Способ входа: выберите <b>API key</b> и вставьте <b>Token</b> со страницы MCP («Send as» оставьте как есть). Если в окне нет «API key» — выберите <b>No sign-in</b>, откройте <b>Request headers</b> (в Advanced), заголовок <code>x-api-key</code>, значение — токен. Нажмите <b>Add</b>.', 'В новом чате включите коннектор («+» → Connectors) и напишите, например: «Проведи SEO-аудит нашего сайта и предложи исправления».'],
    },
  },
  {
    id: 'bots', icon: '💬', optional: true,
    title: { en: 'Chat bot or live chat on the site', ru: 'Чат-бот или онлайн-чат на сайте' },
    why: { en: 'Answers visitors at night and collects contacts. Works with Chatfuel, Tidio, Jivo, Crisp, Botpress, Voiceflow, Chatbase and others.', ru: 'Отвечает посетителям ночью и собирает контакты. Работает с Chatfuel, Tidio, Jivo, Crisp, Botpress, Voiceflow, Chatbase и другими.' },
    steps: {
      en: ['Open <a href="/admin/ai/bots">AI → Chat bots on the site</a> → <b>＋ Add a bot</b>.', 'Choose the service, paste its install code (the hint shows where to find it), choose pages and languages → <b>Save</b>.', 'Optional: create a token in <b>Leads from bots</b> and add a JSON API step in the bot, so its leads arrive in the CMS.'],
      ru: ['Откройте <a href="/admin/ai/bots">AI → Chat bots on the site</a> → <b>＋ Add a bot</b>.', 'Выберите сервис, вставьте его код установки (подсказка покажет, где его взять), выберите страницы и языки → <b>Save</b>.', 'По желанию: создайте токен в блоке <b>Leads from bots</b> и добавьте в бота шаг JSON API, чтобы заявки из бота приходили в CMS.'],
    },
  },
  {
    id: 'autopost', icon: '📣', optional: true,
    title: { en: 'Autoposting to Telegram, Facebook, Instagram, LINE', ru: 'Автопостинг в Telegram, Facebook, Instagram, LINE' },
    why: { en: 'New listings and price drops are posted to your channels by themselves, with photos and an AI-written text.', ru: 'Новые объекты и снижения цен сами публикуются в ваших каналах — с фото и текстом от AI.' },
    steps: {
      en: ['Open <a href="/admin/marketing">Auto posting → Autoposting</a>.', 'Connect a channel on the right — each one has its own “step by step” guide and a <b>Test</b> button.', 'Tick <b>Post automatically</b> on the left and press <b>Save</b>. Keep the mode “Approve first” at the start.'],
      ru: ['Откройте <a href="/admin/marketing">Auto posting → Autoposting</a>.', 'Подключите канал справа — у каждого своя инструкция «по шагам» и кнопка <b>Test</b>.', 'Слева отметьте <b>Post automatically</b> и нажмите <b>Save</b>. На старте оставьте режим «Approve first».'],
    },
  },
  {
    id: 'feeds', icon: '🎯', optional: true,
    title: { en: 'Ad feeds and portals: Meta, Google, DDproperty, FazWaz, Hipflat', ru: 'Фиды для рекламы и порталов: Meta, Google, DDproperty, FazWaz, Hipflat' },
    why: { en: 'Dynamic retargeting shows visitors the exact properties they viewed; portals take your listings automatically.', ru: 'Динамический ретаргетинг показывает посетителям именно те объекты, которые они смотрели; порталы забирают объекты автоматически.' },
    steps: {
      en: ['Meta and Google: open <a href="/admin/marketing/feeds">Auto posting → Ad feeds</a>, copy the link and follow the steps on the right.', 'Portals: open <a href="/admin/marketing/portals">Auto posting → Portals</a>, switch a portal on and send its link to the portal’s support.', 'When done, mark this step as done.'],
      ru: ['Meta и Google: откройте <a href="/admin/marketing/feeds">Auto posting → Ad feeds</a>, скопируйте ссылку и пройдите шаги справа.', 'Порталы: откройте <a href="/admin/marketing/portals">Auto posting → Portals</a>, включите портал и отправьте его ссылку в поддержку портала.', 'Когда всё готово, отметьте шаг как выполненный.'],
    },
  },
  {
    id: 'routine', icon: '🗓️', optional: true,
    title: { en: 'Everyday SEO: what to do and where', ru: 'SEO каждый день: что и где делать' },
    why: { en: 'A short cheat sheet for the team.', ru: 'Короткая памятка для команды.' },
    steps: {
      en: ['<b>New listing</b>: write a unique title (type + area + feature, e.g. “2-bed sea-view condo, Wongamat”), at least 600 characters of description, 10+ photos. Meta is filled automatically; press ✨ for a better one.', '<b>Sold / rented</b>: change the status, don’t delete — the page stays with “Sold” and keeps its Google traffic. If you do delete, add a redirect to a similar search page in <a href="/admin/seo/redirects">Redirects</a>.', '<b>Landing pages</b> (/buy/condo/jomtien etc.): edit title, H1 and text in <a href="/admin/seo">SEO → Pages</a>. Areas: texts and FAQ in <a href="/admin/areas">Areas & SEO</a>.', '<b>Once a week</b>: open <a href="/admin/seo/audit">SEO → Audit</a> and fix the biggest groups first.', '<b>Changing a URL</b> is safe: the redirect from the old address is created automatically.'],
      ru: ['<b>Новый объект</b>: уникальный заголовок (тип + район + особенность, например «Кондо 2 спальни с видом на море, Вонгамат»), описание от 600 символов, 10+ фото. Мета заполняются автоматически; ✨ — чтобы сделать лучше.', '<b>Продан / сдан</b>: меняйте статус, не удаляйте — страница остаётся с пометкой «Продано» и сохраняет трафик из Google. Если всё же удаляете — добавьте редирект на похожую страницу поиска в <a href="/admin/seo/redirects">Redirects</a>.', '<b>Посадочные страницы</b> (/buy/condo/jomtien и т.п.): title, H1 и текст — в <a href="/admin/seo">SEO → Pages</a>. Районы: тексты и FAQ — в <a href="/admin/areas">Areas & SEO</a>.', '<b>Раз в неделю</b>: откройте <a href="/admin/seo/audit">SEO → Audit</a> и исправляйте сначала самые большие группы.', '<b>Смена адреса страницы</b> безопасна: редирект со старого адреса создаётся автоматически.'],
    },
  },
];
// Buyer tools (alerts, PDF, calculators): src/content/buyers-guide.js, shown before the everyday cheat sheet
module.exports.splice(module.exports.findIndex(g => g.id === 'routine'), 0, ...require('./buyers-guide'));
