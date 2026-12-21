// "How this page works" boxes for Admin → Marketing (EN + RU), same format as admin-help.js.
module.exports = {
  'marketing-autopost': {
    en: { what: 'Posts every new listing and every price drop to your Telegram channel, Facebook page, Instagram and LINE — with photos, price and a link. Texts are written by AI in the language of each channel.',
      steps: ['Connect at least one channel on the right (each has a “step by step” guide). Press <b>Test</b> after saving — it tells you exactly what is wrong if something is.', 'On the left tick <b>Post automatically</b>, choose what to post (new listings, price drops) and the mode, then <b>Save</b>.', 'Publish a listing as usual. Within a minute a post appears in <b>Posts</b>. In the “Approve first” mode read it, fix the text if needed and press <b>➤ Send</b>.', 'Want to promote an older listing? Use <b>Post a listing by hand</b> at the bottom.'],
      tips: ['Start with “Approve first” for a week; when you like the texts, switch to “Fully automatic”.', 'A post is not made for a listing without photos — you see it as “Skipped”.', 'Links in posts have UTM tags, so leads from Telegram, Facebook or LINE are marked in <a href="/admin/leads">Leads</a>.'] },
    ru: { what: 'Публикует каждый новый объект и каждое снижение цены в ваш Telegram-канал, на страницу Facebook, в Instagram и LINE — с фото, ценой и ссылкой. Тексты пишет AI на языке каждого канала.',
      steps: ['Подключите хотя бы один канал справа (у каждого есть инструкция «по шагам»). После сохранения нажмите <b>Test</b> — он точно скажет, что не так, если что-то не так.', 'Слева отметьте <b>Post automatically</b>, выберите, что публиковать (новые объекты, снижения цен), и режим, затем <b>Save</b>.', 'Публикуйте объекты как обычно. В течение минуты пост появится в списке <b>Posts</b>. В режиме «Approve first» прочитайте его, при необходимости поправьте текст и нажмите <b>➤ Send</b>.', 'Хотите продвинуть старый объект? Используйте <b>Post a listing by hand</b> внизу.'],
      tips: ['Первую неделю работайте в режиме «Approve first»; когда тексты устроят — переключите на «Fully automatic».', 'Для объекта без фото пост не создаётся — вы увидите его со статусом «Skipped».', 'В ссылках постов есть UTM-метки, поэтому заявки из Telegram, Facebook или LINE помечаются в <a href="/admin/leads">Leads</a>.'] },
  },
  'marketing-feeds': {
    en: { what: 'Links to your whole catalogue in the formats Meta (Facebook, Instagram) and Google Ads read. Ads then show each visitor the exact properties they looked at.',
      steps: ['Copy the link you need with the <b>Copy</b> button.', 'Add it to Meta Commerce Manager or Google Ads as a <b>scheduled</b> feed (daily) — follow the steps on the right.', 'Nothing else to do: new listings, prices and sold statuses are picked up automatically every day.'],
      tips: ['IDs in the feeds are the listing refs — the same ids your site sends to the Pixel and Google tag, so retargeting can match them.', 'Use the Russian links for campaigns aimed at Russian-speaking buyers.'] },
    ru: { what: 'Ссылки на весь каталог в форматах, которые читают Meta (Facebook, Instagram) и Google Ads. Реклама показывает каждому посетителю именно те объекты, которые он смотрел.',
      steps: ['Скопируйте нужную ссылку кнопкой <b>Copy</b>.', 'Добавьте её в Meta Commerce Manager или Google Ads как фид <b>по расписанию</b> (ежедневно) — инструкция справа.', 'Больше ничего делать не нужно: новые объекты, цены и статусы «продано» подтягиваются автоматически каждый день.'],
      tips: ['ID в фидах — это ref объектов, те же id, которые сайт отправляет в пиксель и тег Google, поэтому ретаргетинг их сопоставит.', 'Для кампаний на русскоязычных покупателей используйте русские ссылки.'] },
  },
  'marketing-portals': {
    en: { what: 'XML feeds for property portals: DDproperty, FazWaz, Hipflat and others. You keep listings here; portals update themselves from the feed.',
      steps: ['Switch a portal <b>On</b>, choose which listings to send and press <b>Save</b>.', 'Copy the feed link that appears and send it to the portal’s support or your account manager, asking for automatic XML import.', 'When the portal confirms, your listings appear there and stay in sync: price changes and sold listings update automatically.'],
      tips: ['Owner names, phones and internal notes are never sent.', 'Exclusive listings marked in the listing form can be sent alone if your portal package is small.'] },
    ru: { what: 'XML-фиды для порталов недвижимости: DDproperty, FazWaz, Hipflat и других. Объекты ведёте здесь, порталы обновляются из фида сами.',
      steps: ['Включите портал (<b>On</b>), выберите, какие объекты отдавать, и нажмите <b>Save</b>.', 'Скопируйте появившуюся ссылку и отправьте её в поддержку портала или вашему менеджеру с просьбой включить автоматический импорт XML.', 'Когда портал подтвердит, объекты появятся там и будут синхронизироваться: изменения цен и проданные объекты обновятся автоматически.'],
      tips: ['Имена и телефоны собственников и внутренние заметки никогда не передаются.', 'Если пакет на портале маленький, можно отдавать только эксклюзивы (галочка Exclusive в карточке объекта).'] },
  },
  'marketing-share': {
    en: { what: 'How visitors and agents share your listings, and how the link previews look in messengers.',
      steps: ['Nothing to set up — the buttons and previews work on every listing and project page.', 'Check how a preview looks on the left. To use your own picture for one listing, set <b>OG image</b> in the listing’s SEO block.'],
      tips: ['If a messenger still shows an old preview, refresh it with the tools on the right.'] },
    ru: { what: 'Как посетители и агенты делятся объектами и как выглядят превью ссылок в мессенджерах.',
      steps: ['Настраивать ничего не нужно — кнопки и превью работают на каждой странице объекта и проекта.', 'Слева видно, как выглядит превью. Чтобы поставить свою картинку для конкретного объекта, укажите <b>OG image</b> в блоке SEO объекта.'],
      tips: ['Если мессенджер показывает старое превью, обновите его инструментами справа.'] },
  },
};
