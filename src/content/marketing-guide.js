// Step-by-step guides for Admin → Marketing (EN + RU), same format as setup-guide.js.
// [[copy:{var}]] renders a value with a Copy button; vars are filled in routes/admin-marketing.js.
module.exports = {
  telegram: {
    icon: '✈️', title: { en: 'Connect a Telegram channel', ru: 'Подключить Telegram-канал' },
    why: { en: 'Every new listing and price drop is posted to your channel with photos, price and a link. About 5 minutes.', ru: 'Каждый новый объект и снижение цены публикуются в вашем канале с фото, ценой и ссылкой. Около 5 минут.' },
    steps: {
      en: ['In Telegram open <a href="https://t.me/BotFather" target="_blank">@BotFather</a>, send <code>/newbot</code>, give it a name and a username that ends with “bot”. Copy the token it sends (looks like <code>123456:ABC…</code>). You can also use the bot that already sends you leads.',
        'Open your channel → <b>Settings → Administrators → Add administrator</b> → find your bot → leave <b>Post messages</b> on → <b>Save</b>.',
        'Below paste the token and the channel: a public channel is <code>@channelname</code>; for a private one open it in <a href="https://web.telegram.org" target="_blank">web.telegram.org</a> and copy the number from the address bar (starts with <code>-100</code>).',
        'Choose the language of posts, tick <b>On</b> and press <b>Save</b>, then <b>Test</b>. You should see “Bot … can post to …”.'],
      ru: ['В Telegram откройте <a href="https://t.me/BotFather" target="_blank">@BotFather</a>, отправьте <code>/newbot</code>, задайте имя и username, который заканчивается на «bot». Скопируйте токен из ответа (вида <code>123456:ABC…</code>). Можно использовать и бота, который уже присылает вам заявки.',
        'Откройте свой канал → <b>Настройки → Администраторы → Добавить администратора</b> → найдите бота → оставьте право <b>Публикация сообщений</b> → <b>Сохранить</b>.',
        'Ниже вставьте токен и канал: публичный канал — <code>@имяканала</code>; для закрытого откройте его в <a href="https://web.telegram.org" target="_blank">web.telegram.org</a> и скопируйте число из адресной строки (начинается с <code>-100</code>).',
        'Выберите язык постов, отметьте <b>On</b>, нажмите <b>Save</b>, затем <b>Test</b>. Должно появиться «Bot … can post to …».'],
    },
  },
  meta: {
    icon: '📘', title: { en: 'Connect a Facebook page and Instagram', ru: 'Подключить страницу Facebook и Instagram' },
    why: { en: 'One connection covers both: posts go to the Facebook page and to the Instagram business account linked to it. About 15 minutes once.', ru: 'Одно подключение для обоих: посты идут на страницу Facebook и в бизнес-аккаунт Instagram, привязанный к ней. Около 15 минут, один раз.' },
    parts: [
      { title: { en: '1. Prepare Instagram (skip if you only need Facebook)', ru: '1. Подготовьте Instagram (пропустите, если нужен только Facebook)' }, steps: {
        en: ['In the Instagram app: <b>Settings → Account type and tools → Switch to professional account</b> (Business).', 'Link it to your Facebook page: on Facebook open the page → <b>Settings → Linked accounts → Instagram → Connect</b>.'],
        ru: ['В приложении Instagram: <b>Настройки → Тип аккаунта и инструменты → Переключиться на профессиональный аккаунт</b> (Бизнес).', 'Привяжите его к странице Facebook: на Facebook откройте страницу → <b>Настройки → Связанные аккаунты → Instagram → Подключить</b>.'] } },
      { title: { en: '2. Set up the Meta app (once)', ru: '2. Настройте приложение Meta (один раз)' }, steps: {
        en: ['You need the same Meta app as for analytics. If you have not created it yet, follow the guide in <a href="/admin/analytics">Analytics → Meta</a> and save the App ID and App secret there.',
          'Open <a href="https://developers.facebook.com/apps/" target="_blank">developers.facebook.com/apps</a> → your app → <b>Use cases → Add use case</b> → add <b>Manage everything on your Page</b> and <b>Manage messaging & content on Instagram</b> (API setup with Facebook login).',
          'Open <b>Facebook Login → Settings → Valid OAuth Redirect URIs</b>, add [[copy:{fbRedirect}]] and press <b>Save changes</b>.',
          'In <b>App settings → Basic</b> fill <b>Privacy Policy URL</b> with [[copy:{privacy}]], pick a category, save, then switch <b>App mode</b> at the top to <b>Live</b>. Otherwise posts are visible only to you.'],
        ru: ['Нужно то же приложение Meta, что и для аналитики. Если вы его ещё не создали, пройдите инструкцию в <a href="/admin/analytics">Analytics → Meta</a> и сохраните там App ID и App secret.',
          'Откройте <a href="https://developers.facebook.com/apps/" target="_blank">developers.facebook.com/apps</a> → ваше приложение → <b>Use cases → Add use case</b> → добавьте <b>Manage everything on your Page</b> и <b>Manage messaging & content on Instagram</b> (вариант с входом через Facebook).',
          'Откройте <b>Facebook Login → Settings → Valid OAuth Redirect URIs</b>, добавьте [[copy:{fbRedirect}]] и нажмите <b>Save changes</b>.',
          'В <b>App settings → Basic</b> укажите <b>Privacy Policy URL</b>: [[copy:{privacy}]], выберите категорию, сохраните и переключите <b>App mode</b> вверху на <b>Live</b>. Иначе посты будут видны только вам.'] } },
      { title: { en: '3. Connect', ru: '3. Подключите' }, steps: {
        en: ['Press <b>Connect with Facebook</b> below. Log in, choose <b>all</b> your pages and the Instagram account, allow everything.', 'Pick the page in the list and press <b>Use this page</b>. The Instagram account linked to it is found automatically.', 'Tick <b>On</b> for Facebook and/or Instagram, choose the language → <b>Save</b> → <b>Test</b>.'],
        ru: ['Нажмите <b>Connect with Facebook</b> ниже. Войдите, выберите <b>все</b> страницы и аккаунт Instagram, разрешите всё.', 'Выберите страницу в списке и нажмите <b>Use this page</b>. Привязанный Instagram найдётся автоматически.', 'Отметьте <b>On</b> для Facebook и/или Instagram, выберите язык → <b>Save</b> → <b>Test</b>.'] } },
    ],
  },
  line: {
    icon: '💚', title: { en: 'Connect LINE Official Account', ru: 'Подключить LINE Official Account' },
    why: { en: 'Posts are sent as a message to all friends of your LINE OA. Thai buyers read LINE more than e-mail.', ru: 'Пост приходит сообщением всем друзьям вашего LINE OA. Тайские покупатели читают LINE чаще, чем почту.' },
    steps: {
      en: ['Open <a href="https://manager.line.biz" target="_blank">LINE Official Account Manager</a> → your account → <b>Settings → Messaging API → Enable Messaging API</b> (choose or create a provider). Skip if it is already on.',
        'Open <a href="https://developers.line.biz/console/" target="_blank">LINE Developers console</a> → your provider → the channel of your OA → tab <b>Messaging API</b>.',
        'At the bottom, <b>Channel access token (long-lived)</b> → <b>Issue</b> → copy.',
        'Paste it below, choose the language, tick <b>On</b> → <b>Save</b> → <b>Test</b>. The test also shows how many messages are left this month.'],
      ru: ['Откройте <a href="https://manager.line.biz" target="_blank">LINE Official Account Manager</a> → ваш аккаунт → <b>Settings → Messaging API → Enable Messaging API</b> (выберите или создайте provider). Пропустите, если уже включено.',
        'Откройте <a href="https://developers.line.biz/console/" target="_blank">LINE Developers console</a> → ваш provider → канал вашего OA → вкладка <b>Messaging API</b>.',
        'Внизу, <b>Channel access token (long-lived)</b> → <b>Issue</b> → скопируйте.',
        'Вставьте его ниже, выберите язык, отметьте <b>On</b> → <b>Save</b> → <b>Test</b>. Тест покажет, сколько сообщений осталось в этом месяце.'],
    },
  },
  meta_catalog: {
    icon: '🎯', title: { en: 'Meta catalogue for dynamic retargeting', ru: 'Каталог Meta для динамического ретаргетинга' },
    why: { en: 'Facebook and Instagram show each visitor the exact properties they looked at, plus similar ones. Usually the cheapest leads in real estate.', ru: 'Facebook и Instagram показывают человеку именно те объекты, которые он смотрел на сайте, и похожие. Обычно это самые дешёвые лиды в недвижимости.' },
    steps: {
      en: ['Open <a href="https://business.facebook.com/commerce" target="_blank">Commerce Manager</a> → <b>Create catalogue</b> → type <b>Property</b> (home listings) → your business → <b>Create</b>. If “Property” is not offered for your account, choose <b>E-commerce</b> and use the <b>Universal product feed</b> link instead.',
        'In the catalogue: <b>Catalogue → Data sources → Add items → Data feed → Scheduled feed</b>.',
        'Paste the feed link (Copy button on the left), schedule <b>Daily</b>, currency <b>THB</b> → <b>Upload</b>. For a Russian-speaking audience create a second catalogue with the RU link.',
        '<b>Events → Connect tracking</b> → choose your Pixel (set up in <a href="/admin/analytics">Analytics</a>). The site already sends the listing ref as content_id — the same id as in the feed, so Meta can match views to properties.',
        'In Ads Manager create a campaign (Leads or Sales) → <b>Advantage+ catalogue ads</b> → choose the catalogue → audience “viewed but did not contact”, 30 days.'],
      ru: ['Откройте <a href="https://business.facebook.com/commerce" target="_blank">Commerce Manager</a> → <b>Создать каталог</b> → тип <b>Недвижимость</b> (home listings) → ваш бизнес → <b>Создать</b>. Если «Недвижимость» для вашего аккаунта недоступна, выберите <b>Электронная коммерция</b> и используйте ссылку <b>Universal product feed</b>.',
        'В каталоге: <b>Каталог → Источники данных → Добавить товары → Фид данных → Фид по расписанию</b>.',
        'Вставьте ссылку на фид (кнопка Copy слева), расписание <b>Ежедневно</b>, валюта <b>THB</b> → <b>Загрузить</b>. Для русскоязычной аудитории создайте второй каталог со ссылкой RU.',
        '<b>События → Подключить отслеживание</b> → выберите пиксель (настраивается в <a href="/admin/analytics">Analytics</a>). Сайт уже передаёт ref объекта как content_id — тот же id, что в фиде, поэтому Meta сопоставит просмотры с объектами.',
        'В Ads Manager создайте кампанию (Лиды или Продажи) → <b>Advantage+ реклама каталога</b> → выберите каталог → аудитория «смотрели, но не обратились», 30 дней.'],
    },
  },
  google_feed: {
    icon: '🟦', title: { en: 'Google Ads: real estate feed for dynamic remarketing', ru: 'Google Ads: фид недвижимости для динамического ремаркетинга' },
    why: { en: 'Display and YouTube ads that show visitors the properties they viewed. Google Merchant Center does not accept real estate (Google policy), so Google uses this “Real estate” business data feed instead.', ru: 'Медийная реклама и YouTube показывают посетителям просмотренные объекты. Google Merchant Center не принимает недвижимость (правила Google), поэтому для Google используется фид бизнес-данных «Недвижимость».' },
    steps: {
      en: ['Google Ads → <b>Tools → Shared library → Business data</b> → <b>＋ → Dynamic ad feed → Real estate</b>.',
        'Choose <b>Schedule uploads → HTTPS URL</b>, paste the CSV link (Copy button on the left), frequency <b>Daily</b> → <b>Save</b>.',
        'Make sure the Google tag runs on the site (<a href="/admin/analytics">Analytics</a> → GA4 linked to Google Ads, or the Google Ads tag). The site sends <code>view_item</code> with the listing ref, the same as <b>Listing ID</b> in the feed.',
        'Create a <b>Display</b> campaign → <b>Dynamic ads</b> → choose this feed → audience “All visitors” (or “Viewed a listing”).'],
      ru: ['Google Ads → <b>Инструменты → Общая библиотека → Бизнес-данные</b> → <b>＋ → Фид для динамических объявлений → Недвижимость</b>.',
        'Выберите <b>Загрузка по расписанию → HTTPS URL</b>, вставьте ссылку на CSV (кнопка Copy слева), частота <b>Ежедневно</b> → <b>Сохранить</b>.',
        'Проверьте, что на сайте работает тег Google (<a href="/admin/analytics">Analytics</a> → GA4, связанный с Google Ads, или тег Google Ads). Сайт отправляет <code>view_item</code> с ref объекта — это тот же <b>Listing ID</b>, что в фиде.',
        'Создайте кампанию <b>КМС (Display)</b> → <b>Динамические объявления</b> → выберите этот фид → аудитория «Все посетители» (или «Смотрели объект»).'],
    },
  },
  portals: {
    icon: '🏘️', title: { en: 'Send your listings to DDproperty, FazWaz, Hipflat', ru: 'Выгрузка объектов на DDproperty, FazWaz, Hipflat' },
    why: { en: 'You add a property once here; portals pick up new listings, price changes and removals from the feed automatically. No more copying by hand.', ru: 'Объект добавляется один раз здесь; порталы сами забирают из фида новые объекты, изменения цен и снятия. Больше никакого ручного копирования.' },
    steps: {
      en: ['Switch the portal <b>On</b>, choose which listings to send (all / only exclusive / featured + exclusive) and enter your agent ID on that portal if you know it → <b>Save</b>.',
        'Copy the portal link and send it to your account manager / support of the portal with the text: “Please set up automatic XML import of our listings from this URL (Kyero v3 format), daily.”',
        'The portal turns on the import for your account (usually 1–5 working days). DDproperty imports only as many listings as your package allows — use “only exclusive” if your package is small.',
        'If the portal asks for its own XML format, send us their specification: a new format is added in the CMS without changing your listings.'],
      ru: ['Включите портал (<b>On</b>), выберите, какие объекты отдавать (все / только эксклюзивы / избранные + эксклюзивы), и укажите свой ID агента на портале, если знаете → <b>Save</b>.',
        'Скопируйте ссылку портала и отправьте её менеджеру / в поддержку портала с текстом: «Please set up automatic XML import of our listings from this URL (Kyero v3 format), daily.»',
        'Портал включает импорт для вашего аккаунта (обычно 1–5 рабочих дней). DDproperty импортирует столько объектов, сколько позволяет ваш пакет — если пакет маленький, выберите «только эксклюзивы».',
        'Если портал попросит свой формат XML, пришлите его спецификацию: новый формат добавляется в CMS без изменения ваших объектов.'],
    },
  },
};
