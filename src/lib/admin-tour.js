// Guided tour of the CMS with an animated mascot (like the onboarding in amoCRM / Kommo).
// Starts by itself on a person's first visit to the admin, can be restarted from the account menu
// ("Take the tour"), the help drawer and Help & support. Code: public/js/admin-tour.js + css/admin-tour.css.
//
// Each step:
//   id      unique id
//   path    page the step is shown on; the guide "clicks" the menu item and opens it (optional)
//   nav     key of a section (items in src/lib/admin-nav.js). If the person has no right to
//           that section it isn't in the menu and the step is skipped automatically.
//   target  CSS selectors, the first visible match is highlighted; none → the bubble sits in the centre
//   pose    mascot animation: wave | point | think | cheer
//   text    { en, ru, … } — add a language by adding a key; missing languages fall back to English.
//           {name} = the CMS name (Settings → Brand), {short} = short brand name.
//
// Done / skipped is stored per person in setting tour_done_<userId> (POST /admin/tour).
const { getSettings, setSetting } = require('../db');

const VERSION = 1; // bump to show the tour again to everyone after big changes

const STEPS = [
  { id: 'hello', path: '/admin', pose: 'wave', text: {
    en: ['Hi! I’m {short}, your guide', 'I’ll walk you through {name} in about two minutes: where the listings live, how leads reach the CRM and what the AI does for you. Use the arrows or ← → keys, Esc closes the tour.'],
    ru: ['Привет! Я {short}, ваш гид', 'За пару минут покажу {name}: где объекты, как заявки попадают в CRM и что за вас делает AI. Листайте стрелками или клавишами ← →, Esc закрывает тур.'] } },
  { id: 'menu', target: '.sb nav', pose: 'point', text: {
    en: ['The main menu', 'Six groups on the left. Inside a group its sections are listed in the top bar. You only see what your role allows. On a phone the menu moves to the bottom of the screen.'],
    ru: ['Главное меню', 'Слева всего шесть групп. Разделы внутри группы показаны в верхней панели. Вы видите только то, что разрешено вашей роли. На телефоне меню переезжает вниз экрана.'] } },
  { id: 'brief', path: '/admin', target: '[data-w="brief"]', pose: 'think', text: {
    en: ['AI summary of the day', 'Every morning the dashboard reads yesterday’s numbers and writes in plain words what matters: new leads, who waits for an answer, which listing people view but don’t write about.'],
    ru: ['AI-сводка дня', 'Каждое утро дашборд читает вчерашние цифры и простыми словами пишет главное: новые заявки, кто ждёт ответа, какой объект смотрят, но не пишут.'] } },
  { id: 'todo', path: '/admin', target: '[data-w="todo"], [data-w="kpis"]', pose: 'point', text: {
    en: ['What to do today', 'A ready to-do list: answer new leads first, then follow up quiet clients, then fix listings with old prices or few photos. Click a line and you land on the right page.'],
    ru: ['Что сделать сегодня', 'Готовый список дел: сначала ответить на новые заявки, потом дожать «зависших» клиентов, потом поправить объекты со старой ценой или без фото. Клик по строке — и вы на нужной странице.'] } },
  { id: 'custom', path: '/admin', target: '[data-dash-edit]', pose: 'point', text: {
    en: ['Make it yours', 'Customize hides widgets you don’t need and lets you drag the rest. Everyone keeps their own layout.'],
    ru: ['Под себя', 'Кнопка «Customize» прячет ненужные виджеты, остальные можно перетаскивать. У каждого сотрудника своя раскладка.'] } },
  { id: 'listings', path: '/admin/listings', nav: 'listings', target: '.tabs-u', pose: 'point', text: {
    en: ['Listings', 'Every object for sale or rent. The tabs split them by status; only Published ones are visible on the website. “Needs check” shows listings nobody has confirmed for a while.'],
    ru: ['Объекты', 'Все объекты на продажу и в аренду. Вкладки делят их по статусам, на сайте видны только Published. «Needs check» — объекты, которые давно никто не подтверждал.'] } },
  { id: 'status', path: '/admin/listings', nav: 'listings', target: '.st-sel', pose: 'point', text: {
    en: ['Status in one click', 'Change the status right in the list. Sold or Rented hides the object from search, but its page stays, which is good for Google.'],
    ru: ['Статус в один клик', 'Меняйте статус прямо в списке. Sold или Rented убирает объект из поиска, но страница остаётся — это хорошо для Google.'] } },
  { id: 'add', path: '/admin/listings', nav: 'listings', target: '.tb a[href="/admin/listings/new"]', pose: 'cheer', text: {
    en: ['Add a listing', 'This button is always at the top. Upload photos, fill the basics, and AI writes the description and SEO texts in all site languages. Photos are compressed automatically.'],
    ru: ['Добавить объект', 'Эта кнопка всегда наверху. Загрузите фото, заполните основное — AI напишет описание и SEO-тексты на всех языках сайта. Фото сжимаются автоматически.'] } },
  { id: 'catalog', path: '/admin/listings', nav: 'projects', target: '.gn a[data-s="projects"]', pose: 'point', text: {
    en: ['Projects and areas', 'Projects are buildings and villages; areas are districts. Each one gets its own page on the site with all its listings, so they bring search traffic too.'],
    ru: ['Проекты и районы', 'Проекты — это кондоминиумы и посёлки, районы — части города. У каждого своя страница на сайте со всеми объектами, они тоже приводят трафик из поиска.'] } },
  { id: 'crm', nav: 'pipeline', target: '.sb a[data-k="leads"]', pose: 'cheer', text: {
    en: ['CRM: every lead in one place', 'Requests from the site, the AI bot, calls and messengers land here with their source and ad campaign. The CRM opens as a separate workspace like Kommo: pipeline, tasks, chats, calendar. The big dark button there brings you back.'],
    ru: ['CRM: все заявки в одном месте', 'Заявки с сайта, от AI-бота, звонки и мессенджеры падают сюда вместе с источником и рекламной кампанией. CRM открывается как отдельное рабочее место в стиле Kommo: воронка, задачи, чаты, календарь. Большая тёмная кнопка там возвращает в админку.'] } },
  { id: 'buyers', path: '/admin/buyers', nav: 'buyers', target: '.gn a[data-s="buyers"]', pose: 'point', text: {
    en: ['Reports, buyers, CRM settings', 'The rest of the CRM group. Reports show which ads bring real clients. Buyers are visitors who saved a search and get alerts about new listings. Kommo, channels and Telegram alerts are in CRM settings.'],
    ru: ['Отчёты, покупатели, настройки CRM', 'Остальное в группе CRM. Отчёты показывают, какая реклама приводит реальных клиентов. Покупатели — посетители, которые сохранили поиск и получают уведомления о новых объектах. Kommo, каналы и Telegram-уведомления — в настройках CRM.'] } },
  { id: 'marketing', path: '/admin/marketing', nav: 'marketing', target: '.gn, main.pg h1', pose: 'cheer', text: {
    en: ['Marketing, SEO, analytics', 'Posts & feeds: new listings publish themselves to Telegram, Facebook, Instagram and LINE. SEO: titles, redirects and an audit of what to fix. Analytics: Google, Meta Pixel and Yandex Metrica without touching code.'],
    ru: ['Маркетинг, SEO, аналитика', 'Посты и фиды: новые объекты сами публикуются в Telegram, Facebook, Instagram и LINE. SEO: заголовки, редиректы и аудит того, что поправить. Аналитика: Google, Meta Pixel и Яндекс Метрика без кода.'] } },
  { id: 'ai', path: '/admin/ai', nav: 'ai', target: 'main.pg .phd, main.pg h1', pose: 'think', text: {
    en: ['AI', 'One place for all AI settings: the chat assistant for site visitors, your copilot in the CMS, bulk texts and translations. Add a Claude key once and everything switches on.'],
    ru: ['AI', 'Все настройки AI в одном месте: чат-помощник для посетителей сайта, ваш помощник в CMS, массовые тексты и переводы. Добавьте ключ Claude один раз — и всё включится.'] } },
  { id: 'integrations', path: '/admin/integrations', nav: 'integrations', target: '.in-grid, main.pg .phd', pose: 'point', text: {
    en: ['Integrations', 'Kommo, Google Sheets, a viewings calendar, team chat alerts, Canva and more. Each card says in plain words what it does and how to switch it on.'],
    ru: ['Интеграции', 'Kommo, Google Таблицы, календарь показов, уведомления в чат команды, Canva и другое. На каждой карточке простыми словами: что делает и как включить.'] } },
  { id: 'settings', path: '/admin/settings', nav: 'settings', target: '.gn, .set-nav', pose: 'point', text: {
    en: ['Settings, users, languages', 'General has company details, contacts, brand and currency. Next to it: colleagues and their rights, integrations and site languages.'],
    ru: ['Настройки, сотрудники, языки', 'В общих настройках — данные компании, контакты, бренд и валюта. Рядом: сотрудники и их права, интеграции и языки сайта.'] } },
  { id: 'search', target: '[data-pal]', pose: 'point', text: {
    en: ['Quick search', 'Press ⌘K (Ctrl+K on Windows) anywhere to find a listing by ref or jump to any page.'],
    ru: ['Быстрый поиск', 'Нажмите ⌘K (Ctrl+K на Windows) где угодно — найдёте объект по номеру или перейдёте на любую страницу.'] } },
  { id: 'help', target: '[data-help-toggle], [data-me-btn]', pose: 'think', text: {
    en: ['Stuck? Press “?”', 'Every screen has a short step-by-step guide behind the “?”. Your account menu has the theme, security, support and this tour, if you want to see it again.'],
    ru: ['Не понятно? Жмите «?»', 'На каждом экране за значком «?» есть короткая инструкция по шагам. В меню аккаунта — тема, безопасность, поддержка и этот тур, если захотите пройти его снова.'] } },
  { id: 'bye', pose: 'cheer', final: true, text: {
    en: ['You’re all set!', 'That’s the whole tour. Start with the to-do list on the dashboard, and if something is unclear, press “?” or write to support.'],
    ru: ['Готово!', 'Это весь тур. Начните со списка дел на дашборде, а если что-то непонятно — жмите «?» или пишите в поддержку.'] } },
];

const UI = {
  en: { next: 'Next', back: 'Back', skip: 'Skip tour', done: 'Start working', of: 'of', start: 'Show me around', later: 'Later', never: 'Don’t show again',
        invite: 'New here? I can show you around {name} in two minutes.', opening: 'Opening' },
  ru: { next: 'Дальше', back: 'Назад', skip: 'Пропустить', done: 'Начать работу', of: 'из', start: 'Покажи всё', later: 'Позже', never: 'Больше не показывать',
        invite: 'Впервые здесь? Покажу {name} за две минуты.', opening: 'Открываю' },
};

const key = uid => 'tour_done_' + uid;
const isDone = uid => Number(getSettings()[key(uid)] || 0) >= VERSION;
const markDone = (uid, done = true) => setSetting(key(uid), done ? String(VERSION) : '0');

// What the page needs: steps + texts + whether to start by itself
// lang = the person's admin language (users.ui_lang, Admin → Languages) when it is set
function clientConfig(uid, brand, lang) {
  return { auto: !isDone(uid), lang: UI[lang] ? lang : null, steps: STEPS, ui: UI, name: (brand && brand.cms) || 'the CMS', short: (brand && brand.short) || 'Guide' };
}

module.exports = { STEPS, UI, VERSION, isDone, markDone, clientConfig };
