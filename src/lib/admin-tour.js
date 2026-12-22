// Guided tours of the CMS with an animated mascot (like the onboarding in amoCRM / Kommo).
// There are two, because the two menu views are different products for different people:
//   basic — everyday agent work: listings, leads, tasks, chats, the personal link
//   pro   — opens every section of the full menu
// The person gets the tour of the view they are in (src/lib/admin-mode.js). It offers itself on the first
// visit in that view and restarts from the account menu ("Take the tour"), the help drawer and Help & support.
// Code: public/js/admin-tour.js + css/admin-tour.css.
//
// Each step:
//   id      unique id within the tour
//   path    page the step is shown on; the guide "clicks" the menu item and opens it (optional)
//   nav     key of the left menu item (NAV in views/v2/admin/_head.ejs, BASIC_NAV in admin-mode.js). If the
//           person has no right to that section the item isn't in the menu and the step is skipped.
//   target  CSS selectors, the first visible match is highlighted; none → the bubble sits in the centre
//   pose    mascot animation: wave | point | think | cheer
//   text    { en, ru, th }: [title, body]; a missing language falls back to English.
//   phone   { en, ru, th }: body for a phone, where the screen works differently (optional)
// In texts: {name} = the CMS name (Settings → Brand), {short} = short brand name, [[Label]] = a button, tab or
// status exactly as the interface names it. Labels are taken from src/locales, so when a translation changes,
// the tour changes with it. Write the English label of the template there.
//
// A new menu section needs a step with its nav key: test/tour.test.js fails until there is one.
// "Done" is stored per person and tour in settings tour_done_<userId> (pro) and tour_done_<userId>_basic.
const { getSettings, setSetting } = require('../db');
const { text: tr } = require('./ui-i18n');

const VERSION = 2; // bump to offer the tours again to everyone after big changes

// Steps that are the same in both tours
const COMMON = {
  status: { id: 'status', path: '/admin/listings', nav: 'listings', target: '.st-sel', pose: 'point', text: {
    en: ['Status in one click', 'Change the status right in the list. [[Sold]] or [[Rented]] takes the listing out of search, but its page stays, which is good for Google.'],
    ru: ['Статус в один клик', 'Меняйте статус прямо в списке. [[Sold]] или [[Rented]] убирает объект из поиска, но его страница остаётся, и это хорошо для Google.'],
    th: ['เปลี่ยนสถานะในคลิกเดียว', 'เปลี่ยนสถานะได้ในรายการเลย [[Sold]] หรือ [[Rented]] จะนำประกาศออกจากการค้นหา แต่หน้าประกาศยังอยู่ ซึ่งดีต่อ Google'] } },
  add: { id: 'add', path: '/admin/listings', nav: 'listings', target: '.tb a[href="/admin/listings/new"]', pose: 'cheer', text: {
    en: ['Add a listing', 'This button is on every screen. Upload photos and fill in the basics, and AI can write the description in all site languages.'],
    ru: ['Добавить объект', 'Эта кнопка есть на каждом экране. Загрузите фото и заполните основное, а описание на всех языках сайта может написать AI.'],
    th: ['เพิ่มประกาศ', 'ปุ่มนี้อยู่ทุกหน้า อัปโหลดรูปและกรอกข้อมูลหลัก แล้วให้ AI ช่วยเขียนคำอธิบายทุกภาษาของเว็บไซต์ได้'] } },
  crmApp: { id: 'crm-app', path: '/admin/leads', nav: 'leads', target: '.crm-app-big, .tb-crm', pose: 'cheer', text: {
    en: ['The CRM workspace', 'A separate screen just for clients: the pipeline, a card with the whole history, a viewings calendar and chats. [[Back to website admin]] brings you back here.'],
    ru: ['Рабочее место CRM', 'Отдельный экран только для работы с клиентами: воронка, карточка со всей историей, календарь показов и чаты. Кнопка [[Back to website admin]] возвращает сюда.'],
    th: ['พื้นที่ทำงาน CRM', 'หน้าจอแยกสำหรับดูแลลูกค้าโดยเฉพาะ มีไปป์ไลน์ การ์ดลูกค้าพร้อมประวัติทั้งหมด ปฏิทินนัดชม และแชท ปุ่ม [[Back to website admin]] จะพากลับมาที่นี่'] } },
  search: { id: 'search', target: '[data-pal]', pose: 'point', text: {
    en: ['Quick search', 'Press ⌘K (Ctrl+K on Windows) on any screen to find a listing by ref or jump to a page.'],
    ru: ['Быстрый поиск', 'Нажмите ⌘K (Ctrl+K на Windows) на любом экране, чтобы найти объект по номеру или перейти на нужную страницу.'],
    th: ['ค้นหาด่วน', 'กด ⌘K (Ctrl+K บน Windows) ได้ทุกหน้า เพื่อค้นหาประกาศด้วยรหัสหรือไปยังหน้าที่ต้องการ'] }, phone: {
    en: 'The magnifier is on every screen: find a listing by ref or jump to a page.',
    ru: 'Лупа есть на каждом экране: найдите объект по номеру или перейдите на нужную страницу.',
    th: 'แว่นขยายอยู่ทุกหน้า ใช้ค้นหาประกาศด้วยรหัสหรือไปยังหน้าที่ต้องการ' } },
  help: { id: 'help', path: '/admin/listings', nav: 'listings', target: '[data-help-toggle]', pose: 'think', text: {
    en: ['Stuck? Press “?”', 'It opens a short step-by-step guide to the screen you are on. [[Take the tour]] is there too, if you want to see me again.'],
    ru: ['Непонятно? Жмите «?»', 'Откроется короткая инструкция именно к этому экрану. Там же можно снова запустить этот тур.'],
    th: ['ติดตรงไหน? กด “?”', 'จะมีคำแนะนำสั้น ๆ ทีละขั้นของหน้าที่คุณอยู่ และเริ่มทัวร์นี้ใหม่ได้จากที่นั่น'] } },
};

const BASIC = [
  { id: 'hello', path: '/admin', pose: 'wave', text: {
    en: ['Hi! I’m {short}, your guide', 'You are in the Basic view: only what an agent needs every day. In a minute I’ll show you your listings, leads, tasks and chats. Use the ← → keys, Esc closes the tour.'],
    ru: ['Привет! Я {short}, ваш гид', 'Вы в режиме Basic: здесь только то, что нужно агенту каждый день. За минуту покажу объекты, заявки, задачи и чаты. Листайте клавишами ← →, Esc закрывает тур.'],
    th: ['สวัสดี! ฉันคือ {short} ไกด์ของคุณ', 'คุณอยู่ในโหมด Basic ซึ่งมีเฉพาะสิ่งที่เอเจนต์ใช้ทุกวัน ภายในหนึ่งนาทีฉันจะพาดูประกาศ ลีด งาน และแชท ใช้ปุ่ม ← → เพื่อเลื่อน กด Esc เพื่อปิด'] }, phone: {
    en: 'You are in the Basic view: only what an agent needs every day. In a minute I’ll show you your listings, leads, tasks and chats.',
    ru: 'Вы в режиме Basic: здесь только то, что нужно агенту каждый день. За минуту покажу объекты, заявки, задачи и чаты.',
    th: 'คุณอยู่ในโหมด Basic ซึ่งมีเฉพาะสิ่งที่เอเจนต์ใช้ทุกวัน ภายในหนึ่งนาทีฉันจะพาดูประกาศ ลีด งาน และแชท' } },
  { id: 'menu', target: '.sb nav', pose: 'point', text: {
    en: ['Your short menu', 'Everything for the working day is here. The number next to [[Leads]] shows how many clients are waiting for a reply.'],
    ru: ['Ваше короткое меню', 'Здесь всё для рабочего дня. Цифра у раздела [[Leads]] показывает, сколько клиентов ждут ответа.'],
    th: ['เมนูแบบสั้นของคุณ', 'ทุกอย่างสำหรับวันทำงานอยู่ที่นี่ ตัวเลขข้าง [[Leads]] คือจำนวนลูกค้าที่รอคำตอบ'] } },
  { id: 'todo', path: '/admin', nav: 'dash', target: '[data-w="todo"], [data-w="kpis"]', pose: 'point', text: {
    en: ['Start the day here', 'A ready to-do list: new leads first, then overdue tasks, then listings to fix. Click a line and the right page opens.'],
    ru: ['Начинайте день здесь', 'Готовый список дел: сначала новые заявки, потом просроченные задачи, потом объекты, которые надо поправить. Нажмите на строку, и откроется нужная страница.'],
    th: ['เริ่มวันของคุณที่นี่', 'รายการสิ่งที่ต้องทำพร้อมแล้ว เริ่มจากลีดใหม่ งานที่เลยกำหนด แล้วจึงประกาศที่ต้องแก้ไข คลิกที่บรรทัดเพื่อเปิดหน้าที่เกี่ยวข้อง'] } },
  { id: 'listings', path: '/admin/listings', nav: 'listings', target: '.tabs-u', pose: 'point', text: {
    en: ['Listings', 'The tabs split listings by status. Buyers find those marked [[Published]]. [[Needs check]] holds the ones nobody has confirmed for a while.'],
    ru: ['Объекты', 'Вкладки делят объекты по статусам. Покупатели видят на сайте объекты со статусом [[Published]]. Во вкладке [[Needs check]] лежат объекты, которые давно никто не подтверждал.'],
    th: ['ประกาศ', 'แท็บแบ่งประกาศตามสถานะ ผู้ซื้อจะเห็นรายการที่เป็น [[Published]] ส่วน [[Needs check]] คือรายการที่ไม่มีใครยืนยันมาสักพัก'] } },
  COMMON.status,
  COMMON.add,
  COMMON.help,
  { id: 'leads', path: '/admin/leads', nav: 'leads', target: '[data-crm], .kanban', pose: 'point', text: {
    en: ['Your leads', 'Each card is a client. Drag it to the next column as the deal moves: [[New]], [[Contacted]], [[Qualified]], [[Viewing]], [[Won]]. Click a card to see the request, set the agent and leave a note.'],
    ru: ['Ваши заявки', 'Каждая карточка — это клиент. Перетаскивайте её в следующую колонку по ходу сделки: [[New]], [[Contacted]], [[Qualified]], [[Viewing]], [[Won]]. Нажмите на карточку, чтобы увидеть запрос и оставить заметку.'],
    th: ['ลีดของคุณ', 'การ์ดแต่ละใบคือลูกค้าหนึ่งคน ลากไปคอลัมน์ถัดไปเมื่อดีลคืบหน้า: [[New]], [[Contacted]], [[Qualified]], [[Viewing]], [[Won]] คลิกการ์ดเพื่อดูคำขอและเขียนโน้ต'] } },
  COMMON.crmApp,
  { id: 'tasks', path: '/admin/crm/tasks', nav: 'tasks', target: '.tk-grp, main.pg .toolbar', pose: 'point', text: {
    en: ['Tasks', 'Who to call and when. Overdue ones are on top. Tick a task when it is done, and add the next one from the client’s card.'],
    ru: ['Задачи', 'Кому и когда позвонить. Просроченные стоят сверху. Отметьте задачу, когда сделали, а следующую поставьте из карточки клиента.'],
    th: ['งาน', 'ต้องติดต่อใครและเมื่อไร งานที่เลยกำหนดอยู่บนสุด ทำเสร็จแล้วให้ติ๊ก และเพิ่มงานถัดไปได้จากการ์ดลูกค้า'] } },
  { id: 'chats', path: '/admin/crm/inbox', nav: 'inbox', target: '.ib', pose: 'think', text: {
    en: ['Chats', 'Messages that clients send to the company’s messengers. Choose a conversation on the left and answer right here.'],
    ru: ['Чаты', 'Сообщения, которые клиенты пишут в мессенджеры компании. Выберите диалог в списке и отвечайте прямо отсюда.'],
    th: ['แชท', 'ข้อความที่ลูกค้าส่งมาทางแอปแชทของบริษัท เลือกบทสนทนาจากรายการแล้วตอบได้จากที่นี่'] } },
  { id: 'link', path: '/admin/crm/agents', nav: 'leads', target: '.crm-ag, main.pg .phd', pose: 'cheer', text: {
    en: ['Your personal link', 'Send clients this link to the site. Requests from people who opened it go straight to you. Later you’ll find it in the account menu: [[My lead link]].'],
    ru: ['Ваша личная ссылка', 'Отправляйте клиентам эту ссылку на сайт. Заявки от тех, кто по ней пришёл, попадут сразу к вам. Потом она всегда в меню аккаунта: [[My lead link]].'],
    th: ['ลิงก์ส่วนตัวของคุณ', 'ส่งลิงก์เว็บไซต์นี้ให้ลูกค้า คำขอจากคนที่เปิดลิงก์จะมาถึงคุณโดยตรง ครั้งต่อไปเปิดได้จากเมนูบัญชี: [[My lead link]]'] } },
  { id: 'account', target: '[data-me-btn]', pose: 'point', text: {
    en: ['Your account menu', 'Lead notifications, viewings in your own calendar, the language, dark theme and the app for your phone are all here.'],
    ru: ['Меню аккаунта', 'Здесь уведомления о заявках, показы в вашем календаре, язык, тёмная тема и приложение на телефон.'],
    th: ['เมนูบัญชีของคุณ', 'การแจ้งเตือนลีด นัดชมในปฏิทินของคุณ ภาษา ธีมมืด และแอปบนมือถือ อยู่ที่นี่ทั้งหมด'] } },
  COMMON.search,
  { id: 'mode', target: '[data-mode-sw], [data-me-btn]', pose: 'think', text: {
    en: ['Need more? Switch to Pro', 'Pro opens every section your role allows and has its own tour. You can come back to Basic any time, nothing is lost.'],
    ru: ['Нужно больше? Включите Pro', 'Pro открывает все разделы, доступные вашей роли, и у него свой тур. Вернуться в Basic можно в любой момент, ничего не пропадёт.'],
    th: ['ต้องการมากกว่านี้? เปลี่ยนเป็น Pro', 'Pro เปิดทุกส่วนที่บทบาทของคุณเข้าถึงได้และมีทัวร์ของตัวเอง กลับมา Basic ได้ทุกเมื่อ ไม่มีอะไรหาย'] }, phone: {
    en: 'The switch is in the account menu. Pro opens every section your role allows and has its own tour. You can come back to Basic any time.',
    ru: 'Переключатель лежит в меню аккаунта. Pro открывает все разделы, доступные вашей роли, и у него свой тур. Вернуться в Basic можно в любой момент.',
    th: 'ปุ่มสลับอยู่ในเมนูบัญชี Pro เปิดทุกส่วนที่บทบาทของคุณเข้าถึงได้และมีทัวร์ของตัวเอง กลับมา Basic ได้ทุกเมื่อ' } },
  { id: 'bye', pose: 'cheer', final: true, text: {
    en: ['You’re all set!', 'Start with the new leads: the faster the reply, the better the chance of a viewing.'],
    ru: ['Готово!', 'Начните с новых заявок: чем быстрее ответ, тем выше шанс на показ.'],
    th: ['พร้อมแล้ว!', 'เริ่มจากลีดใหม่ก่อน ยิ่งตอบเร็ว โอกาสได้นัดชมยิ่งสูง'] } },
];

const PRO = [
  { id: 'hello', path: '/admin', pose: 'wave', text: {
    en: ['Hi! I’m {short}, your guide', 'You are in the Pro view of {name}, with every section your role allows. I’ll open them one by one and say what each is for. Use the ← → keys, Esc closes the tour.'],
    ru: ['Привет! Я {short}, ваш гид', 'Вы в режиме Pro, здесь все разделы {name}, доступные вашей роли. Открою их по очереди и расскажу, что где. Листайте клавишами ← →, Esc закрывает тур.'],
    th: ['สวัสดี! ฉันคือ {short} ไกด์ของคุณ', 'คุณอยู่ในโหมด Pro ของ {name} ซึ่งมีทุกส่วนที่บทบาทของคุณเข้าถึงได้ ฉันจะเปิดทีละส่วนและบอกว่าใช้ทำอะไร ใช้ปุ่ม ← → เพื่อเลื่อน กด Esc เพื่อปิด'] }, phone: {
    en: 'You are in the Pro view of {name}, with every section your role allows. I’ll open them one by one and say what each is for.',
    ru: 'Вы в режиме Pro, здесь все разделы {name}, доступные вашей роли. Открою их по очереди и расскажу, что где.',
    th: 'คุณอยู่ในโหมด Pro ของ {name} ซึ่งมีทุกส่วนที่บทบาทของคุณเข้าถึงได้ ฉันจะเปิดทีละส่วนและบอกว่าใช้ทำอะไร' } },
  { id: 'menu', target: '.sb nav', pose: 'point', text: {
    en: ['The full menu', 'All sections are in this bar. You see only what your role allows, so a manager’s menu is shorter than an administrator’s.'],
    ru: ['Полное меню', 'Все разделы в этой панели. Вы видите только то, что разрешено вашей роли, поэтому у менеджера меню короче, чем у администратора.'],
    th: ['เมนูแบบเต็ม', 'ทุกส่วนอยู่ในแถบนี้ คุณจะเห็นเฉพาะที่บทบาทของคุณอนุญาต เมนูของผู้จัดการจึงสั้นกว่าของผู้ดูแลระบบ'] }, phone: {
    en: 'All sections are in this bar. Swipe it sideways to see the rest. You see only what your role allows.',
    ru: 'Все разделы в этой панели. Листайте её вбок, чтобы увидеть остальные. Вы видите только то, что разрешено вашей роли.',
    th: 'ทุกส่วนอยู่ในแถบนี้ ปัดไปด้านข้างเพื่อดูส่วนที่เหลือ คุณจะเห็นเฉพาะที่บทบาทของคุณอนุญาต' } },
  { id: 'mode', target: '[data-mode-sw], [data-me-btn]', pose: 'point', text: {
    en: ['Pro and Basic', 'Basic is the short view for agents: listings, leads, tasks and chats. Switch any time, nothing is lost. Basic has its own tour.'],
    ru: ['Pro и Basic', 'Basic — короткий режим для агентов: объекты, заявки, задачи и чаты. Переключайтесь когда угодно, ничего не пропадёт. У Basic свой тур.'],
    th: ['Pro และ Basic', 'Basic คือมุมมองแบบสั้นสำหรับเอเจนต์: ประกาศ ลีด งาน และแชท สลับได้ทุกเมื่อ ไม่มีอะไรหาย และ Basic มีทัวร์ของตัวเอง'] }, phone: {
    en: 'The switch is in the account menu. Basic is the short view for agents: listings, leads, tasks and chats. It has its own tour.',
    ru: 'Переключатель лежит в меню аккаунта. Basic — короткий режим для агентов: объекты, заявки, задачи и чаты. У него свой тур.',
    th: 'ปุ่มสลับอยู่ในเมนูบัญชี Basic คือมุมมองแบบสั้นสำหรับเอเจนต์: ประกาศ ลีด งาน และแชท และมีทัวร์ของตัวเอง' } },
  { id: 'brief', path: '/admin', nav: 'dash', target: '[data-w="brief"]', pose: 'think', text: {
    en: ['AI summary of the day', 'Yesterday’s numbers in plain words: new leads, what changed and what to do first.'],
    ru: ['AI-сводка дня', 'Вчерашние цифры простыми словами: новые заявки, что изменилось и с чего начать.'],
    th: ['สรุปประจำวันจาก AI', 'ตัวเลขของเมื่อวานในภาษาที่เข้าใจง่าย: ลีดใหม่ สิ่งที่เปลี่ยนไป และสิ่งที่ควรทำก่อน'] } },
  { id: 'todo', path: '/admin', nav: 'dash', target: '[data-w="todo"], [data-w="kpis"]', pose: 'point', text: {
    en: ['What to do today', 'New leads first, then overdue tasks, then listings with old prices or few photos. Click a line and the right page opens.'],
    ru: ['Что сделать сегодня', 'Сначала новые заявки, потом просроченные задачи, потом объекты со старой ценой или без фото. Нажмите на строку, и откроется нужная страница.'],
    th: ['สิ่งที่ต้องทำวันนี้', 'เริ่มจากลีดใหม่ งานที่เลยกำหนด แล้วจึงประกาศที่ราคาเก่าหรือรูปน้อย คลิกที่บรรทัดเพื่อเปิดหน้าที่เกี่ยวข้อง'] } },
  { id: 'custom', path: '/admin', nav: 'dash', target: '[data-dash-edit]', pose: 'point', text: {
    en: ['Arrange it your way', '[[Customize]] hides the blocks you don’t need and lets you drag the rest. Everyone has their own layout.'],
    ru: ['Настройте под себя', 'Кнопка [[Customize]] прячет ненужные блоки, остальные можно перетаскивать. У каждого сотрудника своя раскладка.'],
    th: ['จัดตามแบบของคุณ', 'ปุ่ม [[Customize]] ใช้ซ่อนบล็อกที่ไม่ต้องการและลากจัดเรียงที่เหลือ แต่ละคนมีหน้าจอของตัวเอง'] } },
  { id: 'listings', path: '/admin/listings', nav: 'listings', target: '.tabs-u', pose: 'point', text: {
    en: ['Listings', 'Everything for sale and rent, split by status. Buyers find those marked [[Published]]. [[Needs check]] holds the ones nobody has confirmed for a while.'],
    ru: ['Объекты', 'Всё на продажу и в аренду, с делением по статусам. Покупатели видят на сайте объекты со статусом [[Published]]. Во вкладке [[Needs check]] лежат объекты, которые давно никто не подтверждал.'],
    th: ['ประกาศ', 'รายการขายและเช่าทั้งหมด แบ่งตามสถานะ ผู้ซื้อจะเห็นรายการที่เป็น [[Published]] ส่วน [[Needs check]] คือรายการที่ไม่มีใครยืนยันมาสักพัก'] } },
  COMMON.status,
  COMMON.add,
  COMMON.help,
  { id: 'projects', path: '/admin/projects', nav: 'projects', target: 'main.pg .toolbar, main.pg .phd', pose: 'point', text: {
    en: ['Projects', 'Condo buildings and developments. Each one has its own page on the site with all its listings, and brings visitors from search.'],
    ru: ['Проекты', 'Кондоминиумы и жилые комплексы. У каждого своя страница на сайте со всеми его объектами, она приводит посетителей из поиска.'],
    th: ['โครงการ', 'อาคารคอนโดและโครงการต่าง ๆ แต่ละโครงการมีหน้าของตัวเองบนเว็บไซต์พร้อมประกาศทั้งหมด และช่วยดึงผู้เข้าชมจากการค้นหา'] } },
  { id: 'areas', path: '/admin/areas', nav: 'areas', target: 'main.pg .cols .rows, main.pg .phd', pose: 'think', text: {
    en: ['Areas', 'Districts of the city. Choose one in the list to edit its text and photo for the site.'],
    ru: ['Районы', 'Районы города. Выберите район в списке, чтобы изменить его текст и фото на сайте.'],
    th: ['ย่าน', 'ย่านต่าง ๆ ของเมือง เลือกย่านในรายการเพื่อแก้ไขข้อความและรูปบนเว็บไซต์'] } },
  { id: 'leads', path: '/admin/leads', nav: 'leads', target: '[data-crm], .kanban', pose: 'point', text: {
    en: ['CRM: every lead in one place', 'Requests from the site, the AI bot, calls and messengers, each with its source and ad campaign. Drag a card as the deal moves: [[New]], [[Contacted]], [[Qualified]], [[Viewing]], [[Won]].'],
    ru: ['CRM: все заявки в одном месте', 'Заявки с сайта, от AI-бота, звонки и мессенджеры, у каждой виден источник и рекламная кампания. Перетаскивайте карточку по ходу сделки: [[New]], [[Contacted]], [[Qualified]], [[Viewing]], [[Won]].'],
    th: ['CRM: ลีดทั้งหมดในที่เดียว', 'คำขอจากเว็บไซต์ บอต AI โทรศัพท์ และแอปแชท พร้อมแหล่งที่มาและแคมเปญโฆษณา ลากการ์ดเมื่อดีลคืบหน้า: [[New]], [[Contacted]], [[Qualified]], [[Viewing]], [[Won]]'] } },
  { id: 'crm-tabs', path: '/admin/leads', nav: 'leads', target: '.crm-tabs', pose: 'point', text: {
    en: ['Inside the CRM section', '[[Tasks]] remind you to call back. [[Inbox]] collects messages. [[Sources & quality]] shows which ads bring real clients. [[Follow-up plans]] set tasks by themselves.'],
    ru: ['Что внутри раздела CRM', '[[Tasks]]: напоминания перезвонить. [[Inbox]]: вся переписка. [[Sources & quality]]: какая реклама приводит реальных клиентов. [[Follow-up plans]]: задачи, которые ставятся сами.'],
    th: ['ในส่วน CRM มีอะไรบ้าง', '[[Tasks]] เตือนให้โทรกลับ [[Inbox]] รวมข้อความ [[Sources & quality]] บอกว่าโฆษณาใดพาลูกค้าจริงมา และ [[Follow-up plans]] สร้างงานให้อัตโนมัติ'] } },
  COMMON.crmApp,
  { id: 'buyers', path: '/admin/buyers', nav: 'buyers', target: 'main.pg .subnav, main.pg h1', pose: 'point', text: {
    en: ['Buyers', 'Visitors who asked for alerts about new listings. Here you see what they are looking for and connect the channels that send the alerts.'],
    ru: ['Покупатели', 'Посетители, которые подписались на новые объекты. Здесь видно, что они ищут, и подключаются каналы для отправки уведомлений.'],
    th: ['ผู้ซื้อ', 'ผู้เข้าชมที่ขอรับแจ้งเตือนประกาศใหม่ ดูได้ว่าพวกเขามองหาอะไร และเชื่อมต่อช่องทางส่งการแจ้งเตือนได้ที่นี่'] } },
  { id: 'team', path: '/admin/users', nav: 'team', target: 'main.pg .cols .rows, main.pg .phd', pose: 'point', text: {
    en: ['Users and roles', 'Invite colleagues and choose what each role may see. An agent, for example, can get only their own leads and listings.'],
    ru: ['Пользователи и роли', 'Приглашайте коллег и выбирайте, что видит каждая роль. Агенту, например, можно открыть только его заявки и объекты.'],
    th: ['ผู้ใช้และบทบาท', 'เชิญเพื่อนร่วมงานและเลือกว่าแต่ละบทบาทเห็นอะไรได้บ้าง เช่น ให้เอเจนต์เห็นเฉพาะลีดและประกาศของตนเอง'] } },
  { id: 'analytics', path: '/admin/analytics', nav: 'analytics', target: 'main.pg .cols, main.pg h1', pose: 'think', text: {
    en: ['Analytics', 'Google Analytics, Google Ads, Yandex Metrica and Meta connect here without touching code. Each card shows whether it is connected.'],
    ru: ['Аналитика', 'Google Analytics, Google Ads, Яндекс Метрика и Meta подключаются здесь без кода. На каждой карточке видно, подключён ли сервис.'],
    th: ['การวิเคราะห์', 'เชื่อมต่อ Google Analytics, Google Ads, Yandex Metrica และ Meta ได้ที่นี่โดยไม่ต้องเขียนโค้ด แต่ละการ์ดแสดงว่าเชื่อมต่อแล้วหรือยัง'] } },
  { id: 'marketing', path: '/admin/marketing', nav: 'marketing', target: 'main.pg .subnav, main.pg h1', pose: 'cheer', text: {
    en: ['Auto posting', 'New listings can post themselves to Telegram, Facebook, Instagram and LINE. The other tabs hold feeds for ads and property portals.'],
    ru: ['Автопостинг', 'Новые объекты могут сами публиковаться в Telegram, Facebook, Instagram и LINE. На соседних вкладках фиды для рекламы и порталов недвижимости.'],
    th: ['โพสต์อัตโนมัติ', 'ประกาศใหม่โพสต์ไปยัง Telegram, Facebook, Instagram และ LINE ได้เอง แท็บอื่นเป็นฟีดสำหรับโฆษณาและพอร์ทัลอสังหาฯ'] } },
  { id: 'ai', path: '/admin/ai', nav: 'ai', target: 'main.pg .subnav, main.pg h1', pose: 'think', text: {
    en: ['AI', 'The chat assistant for visitors, your own assistant in the CMS, bulk texts and translations. One Claude key switches on the smart features.'],
    ru: ['AI', 'Чат-помощник для посетителей, ваш помощник в админке, массовые тексты и переводы. Умные функции включает один ключ Claude.'],
    th: ['AI', 'ผู้ช่วยแชทสำหรับผู้เข้าชม ผู้ช่วยของคุณในระบบจัดการ ข้อความและการแปลจำนวนมาก ใช้คีย์ Claude เพียงอันเดียวเพื่อเปิดฟีเจอร์อัจฉริยะ'] } },
  { id: 'seo', path: '/admin/seo', nav: 'seo', target: 'main.pg .subnav, main.pg h1', pose: 'think', text: {
    en: ['SEO', 'Titles and descriptions of every page, redirects, Google and Yandex, and an audit that lists what to fix. No programmer needed.'],
    ru: ['SEO', 'Заголовки и описания каждой страницы, редиректы, Google и Яндекс, а ещё аудит со списком того, что поправить. Программист не нужен.'],
    th: ['SEO', 'ชื่อและคำอธิบายของทุกหน้า การเปลี่ยนเส้นทาง Google และ Yandex พร้อมการตรวจสอบที่บอกว่าต้องแก้อะไร โดยไม่ต้องมีโปรแกรมเมอร์'] } },
  { id: 'integrations', path: '/admin/integrations', nav: 'integrations', target: '.in-grid, main.pg .phd', pose: 'point', text: {
    en: ['Integrations', 'Kommo, Google Sheets, a viewings calendar, team chat alerts, Canva and more. Each card says what it does and how to switch it on.'],
    ru: ['Интеграции', 'Kommo, Google Таблицы, календарь показов, уведомления в чат команды, Canva и другое. На каждой карточке написано, что она делает и как её включить.'],
    th: ['การเชื่อมต่อ', 'Kommo, Google Sheets, ปฏิทินนัดชม การแจ้งเตือนในแชททีม Canva และอื่น ๆ แต่ละการ์ดบอกว่าทำอะไรและเปิดใช้อย่างไร'] } },
  { id: 'settings', path: '/admin/settings', nav: 'settings', target: '.set-nav, main.pg .phd', pose: 'point', text: {
    en: ['Settings', 'Company details, contacts, logo and colours, currencies, lead forwarding. The brand colour changes the site, this admin and the CRM together, right after you save.'],
    ru: ['Настройки', 'Данные компании, контакты, логотип и цвета, валюты, пересылка заявок. Цвет бренда меняется сразу на сайте, в админке и в CRM, как только вы сохраните.'],
    th: ['การตั้งค่า', 'ข้อมูลบริษัท ช่องทางติดต่อ โลโก้และสี สกุลเงิน การส่งต่อลีด สีของแบรนด์จะเปลี่ยนพร้อมกันทั้งเว็บไซต์ ระบบจัดการนี้ และ CRM ทันทีที่บันทึก'] } },
  { id: 'account', target: '[data-me-btn]', pose: 'point', text: {
    en: ['Your account menu', 'The language, dark theme, password and two-step sign-in, the app for your phone and support are all here.'],
    ru: ['Меню аккаунта', 'Здесь язык, тёмная тема, пароль и двухэтапный вход, приложение на телефон и поддержка.'],
    th: ['เมนูบัญชีของคุณ', 'ภาษา ธีมมืด รหัสผ่านและการยืนยันสองขั้นตอน แอปบนมือถือ และฝ่ายช่วยเหลือ อยู่ที่นี่ทั้งหมด'] } },
  COMMON.search,
  { id: 'bye', pose: 'cheer', final: true, text: {
    en: ['You’re all set!', 'That is every section. Start with the to-do list on the dashboard, and press “?” if something is unclear.'],
    ru: ['Готово!', 'Это все разделы. Начните со списка дел на главной странице админки, а если что-то непонятно, жмите «?».'],
    th: ['พร้อมแล้ว!', 'ครบทุกส่วนแล้ว เริ่มจากรายการสิ่งที่ต้องทำในหน้าแดชบอร์ด และกด “?” หากมีอะไรไม่ชัดเจน'] } },
];

const TOURS = { basic: BASIC, pro: PRO };

// invite = first visit in this view, again = the person has seen an older version of the tour
const UI = {
  en: { next: 'Next', back: 'Back', skip: 'Skip', done: 'Start working', of: 'of', start: 'Show me', later: 'Later', never: 'Don’t show again', close: 'Close', opening: 'Opening',
        basic: 'You are in the Basic view. Shall I show you the daily essentials? It takes a minute.',
        pro: 'You are in the Pro view. Shall I show you what each section is for? It takes about three minutes.',
        again: 'The interface has changed. Shall I show you what is where now?' },
  ru: { next: 'Дальше', back: 'Назад', skip: 'Пропустить', done: 'Начать работу', of: 'из', start: 'Показать', later: 'Позже', never: 'Больше не показывать', close: 'Закрыть', opening: 'Открываю',
        basic: 'Вы в режиме Basic. Показать главное для ежедневной работы? Это займёт минуту.',
        pro: 'Вы в режиме Pro. Показать, для чего нужен каждый раздел? Это займёт около трёх минут.',
        again: 'Интерфейс обновился. Показать, что где теперь находится?' },
  th: { next: 'ถัดไป', back: 'ย้อนกลับ', skip: 'ข้าม', done: 'เริ่มทำงาน', of: 'จาก', start: 'พาดูเลย', later: 'ไว้ทีหลัง', never: 'ไม่ต้องแสดงอีก', close: 'ปิด', opening: 'กำลังเปิด',
        basic: 'คุณอยู่ในโหมด Basic ให้ฉันพาดูสิ่งที่ใช้ทุกวันไหม? ใช้เวลาหนึ่งนาที',
        pro: 'คุณอยู่ในโหมด Pro ให้ฉันพาดูว่าแต่ละส่วนใช้ทำอะไรไหม? ใช้เวลาประมาณสามนาที',
        again: 'หน้าตาระบบเปลี่ยนไปแล้ว ให้ฉันพาดูว่าอะไรอยู่ตรงไหนไหม?' },
};
const QUOTES = { en: ['“', '”'], ru: ['«', '»'], th: ['“', '”'] };

const tourOf = mode => (TOURS[mode] ? mode : 'pro');
const key = (uid, mode) => 'tour_done_' + uid + (tourOf(mode) === 'basic' ? '_basic' : '');
const seen = (uid, mode) => Number(getSettings()[key(uid, mode)] || 0);
const isDone = (uid, mode) => seen(uid, mode) >= VERSION;
const markDone = (uid, mode, done = true) => setSetting(key(uid, mode), done ? String(VERSION) : '0');

// [[Label]] → the label in the person's language, in quotes
const labels = (s, lang) => s.replace(/\[\[(.+?)\]\]/g, (_, l) => QUOTES[lang][0] + tr(l, lang) + QUOTES[lang][1]);

// What the page needs: the tour of the current view, already in the interface language
function clientConfig(uid, brand, uiLang, mode) {
  const lang = UI[uiLang] ? uiLang : 'en', tour = tourOf(mode);
  const names = { name: (brand && brand.cms) || 'the CMS', short: (brand && brand.short) || 'Guide' };
  const say = s => labels(s, lang).replace(/\{(name|short)\}/g, (_, k) => names[k]);
  const steps = TOURS[tour].map(({ text, phone, ...s }) => ({ ...s, title: say((text[lang] || text.en)[0]), body: say((text[lang] || text.en)[1]), phone: phone ? say(phone[lang] || phone.en) : undefined }));
  const { basic, pro, again, ...ui } = UI[lang];
  return { tour, version: VERSION, auto: !isDone(uid, tour), steps, ui: { ...ui, invite: seen(uid, tour) ? again : UI[lang][tour] }, ...names };
}

module.exports = { TOURS, UI, VERSION, isDone, markDone, clientConfig };
