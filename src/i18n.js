// UI strings and dictionaries.
// LANGS = every language the code supports (each gets its own URL prefix: /, /ru/, /th/).
// Which of them are live on the site is chosen in Admin → Settings → Languages (setting site_langs).
// Add a language: key in LANGS + LANG_META, a T block (or let AI fill it), src/locales/<xx>.json, DB columns *_xx.
const LANGS = ['en', 'ru', 'th'];
const LANG_META = {
  en: { name: 'English', native: 'English', locale: 'en_US', flag: '🇬🇧' },
  ru: { name: 'Russian', native: 'Русский', locale: 'ru_RU', flag: '🇷🇺' },
  th: { name: 'Thai', native: 'ไทย', locale: 'th_TH', flag: '🇹🇭' },
};
// Languages switched on for the public site (English is always on: it is the default at "/")
function siteLangs(settings) {
  const on = String((settings && settings.site_langs) || 'en,ru,th').split(',').map(x => x.trim()).filter(l => LANGS.includes(l));
  return LANGS.filter(l => l === 'en' || on.includes(l));
}
// Pick a string for the current language: tr(lang, 'English', 'Русский', 'ไทย'); missing → English
function tr(lang, en, ru, th) {
  const v = { en, ru, th }[lang];
  return v == null || v === '' ? en : v;
}

const T = {
  en: {
    buy: 'Buy', rent: 'Rent', projects: 'New projects', areas: 'Areas', collections: 'Collections',
    list_property: 'List your property', contact: 'Contact', favorites: 'Saved', compare: 'Compare',
    search: 'Search', any: 'Any', type: 'Property type', area: 'Area', price: 'Price', min: 'Min', max: 'Max',
    beds: 'Bedrooms', baths: 'Bathrooms', studio: 'Studio', ownership: 'Ownership', view: 'View',
    more_filters: 'More filters', reset: 'Reset', show_results: 'Show results',
    sort_new: 'Newest', sort_price_asc: 'Price: low to high', sort_price_desc: 'Price: high to low', sort_size: 'Largest',
    results: 'results', showing: 'Showing', of: 'of', no_results: 'Nothing found. Try widening the filters or leave a request and we will find it for you.',
    for_sale: 'For sale', for_rent: 'For rent', per_month: '/mo', sqm: 'm²', floor: 'Floor', land: 'Land',
    featured: 'Featured', hot: 'Hot deal', exclusive: 'Exclusive', price_drop: 'Price drop', new_badge: 'New',
    reserved: 'Reserved', sold: 'Sold', rented: 'Rented',
    details: 'Details', description: 'Description', amenities: 'Amenities & facilities', location: 'Location',
    similar: 'Similar properties', ref: 'Ref', in_project: 'In project', all_units: 'All units in this project',
    enquire: 'Ask about this property', book_viewing: 'Book a viewing', call: 'Call', write_whatsapp: 'WhatsApp', write_line: 'LINE', write_telegram: 'Telegram',
    name: 'Your name', phone: 'Phone / WhatsApp', email: 'Email', message: 'Message', send: 'Send request',
    sent_ok: 'Thank you! An agent will contact you within 15 minutes during office hours.',
    hero_title: 'Your trusted real estate partner in Pattaya', hero_sub: 'Condos, houses and pool villas for sale and rent. Verified listings, legal support and a team that speaks English, Russian and Thai.',
    about: 'About us', guide: 'Buyer\'s guide', faq: 'Frequently asked questions', area_guides: 'Pattaya area guides', since: 'Since', properties_word: 'properties',
    featured_listings: 'Featured listings', latest: 'Latest listings', hot_deals: 'Hot deals', new_projects: 'New developments',
    browse_areas: 'Browse by area', why_us: 'Why Goodwin', view_all: 'View all',
    market_title: 'Pattaya market snapshot', listings_count: 'Listings', median_sale: 'Median sale', median_rent: 'Median rent', gross_yield: 'Gross yield',
    reviews: 'Google reviews', years_on_market: 'years on the market', languages_spoken: 'EN · RU · TH',
    roi_calc: 'Rental yield calculator', purchase_price: 'Purchase price', monthly_rent: 'Monthly rent', occupancy: 'Occupancy, %', yearly_costs: 'Yearly costs (CAM, mgmt)', net_yield: 'Net yield',
    transfer_calc: 'Transfer costs estimate', 
    price_per_sqm: 'per m²', completion: 'Completion', developer: 'Developer', units: 'Units', from: 'from', stage: 'Stage',
    stage_ready: 'Ready', stage_under_construction: 'Under construction', stage_off_plan: 'Off-plan',
    valuation_title: 'Selling or renting out?', valuation_sub: 'Free valuation, professional photos and promotion on all major portals. Commission only on success.',
    get_valuation: 'Get a free valuation',
    fav_empty: 'You have no saved properties yet. Tap the heart on any listing.',
    compare_empty: 'Add up to 4 properties to compare.',
    lead_magnet: 'Didn\'t find what you need? Tell us what you are looking for — we will send a shortlist within 24 hours.',
    seo_more: 'Read more', furnished: 'Furnished', pet_friendly: 'Pet friendly', yes: 'Yes', no: 'No',
    footer_about: 'International real estate agency in Pattaya since 2014. Sales, rentals, new developments and legal support in English, Russian and Thai.',
    privacy: 'Privacy policy', all_rights: 'All rights reserved',
    map: 'Map', list: 'List', home: 'Home', video: 'Video', tour: '360° tour', photos: 'photos',
    agent: 'Your agent', share: 'Share', save: 'Save', page: 'Page', prev: 'Previous', next: 'Next',
  },
  ru: {
    buy: 'Купить', rent: 'Аренда', projects: 'Новостройки', areas: 'Районы', collections: 'Подборки',
    list_property: 'Разместить объект', contact: 'Контакты', favorites: 'Избранное', compare: 'Сравнить',
    search: 'Найти', any: 'Любой', type: 'Тип объекта', area: 'Район', price: 'Цена', min: 'От', max: 'До',
    beds: 'Спальни', baths: 'Санузлы', studio: 'Студия', ownership: 'Собственность', view: 'Вид',
    more_filters: 'Ещё фильтры', reset: 'Сбросить', show_results: 'Показать',
    sort_new: 'Сначала новые', sort_price_asc: 'Сначала дешевле', sort_price_desc: 'Сначала дороже', sort_size: 'По площади',
    results: 'объектов', showing: 'Показано', of: 'из', no_results: 'Ничего не найдено. Расширьте фильтры или оставьте заявку — подберём вручную.',
    for_sale: 'Продажа', for_rent: 'Аренда', per_month: '/мес', sqm: 'м²', floor: 'Этаж', land: 'Участок',
    featured: 'Рекомендуем', hot: 'Горячее', exclusive: 'Эксклюзив', price_drop: 'Снижена цена', new_badge: 'Новое',
    reserved: 'Забронировано', sold: 'Продано', rented: 'Сдано',
    details: 'Характеристики', description: 'Описание', amenities: 'Удобства и инфраструктура', location: 'Расположение',
    similar: 'Похожие объекты', ref: 'ID', in_project: 'Проект', all_units: 'Все объекты в этом проекте',
    enquire: 'Узнать об объекте', book_viewing: 'Записаться на просмотр', call: 'Позвонить', write_whatsapp: 'WhatsApp', write_line: 'LINE', write_telegram: 'Telegram',
    name: 'Ваше имя', phone: 'Телефон / WhatsApp', email: 'Email', message: 'Сообщение', send: 'Отправить заявку',
    sent_ok: 'Спасибо! Агент свяжется с вами в течение 15 минут в рабочее время.',
    hero_title: 'Ваш надёжный партнёр по недвижимости в Паттайе', hero_sub: 'Кондо, дома и виллы с бассейном для покупки и аренды. Проверенные объекты, юридическое сопровождение и команда, которая говорит по-русски, по-английски и по-тайски.',
    about: 'О компании', guide: 'Гид покупателя', faq: 'Частые вопросы', area_guides: 'Районы Паттайи', since: 'С', properties_word: 'объектов',
    featured_listings: 'Рекомендуемые объекты', latest: 'Новые объекты', hot_deals: 'Горячие предложения', new_projects: 'Новостройки',
    browse_areas: 'Районы Паттайи', why_us: 'Почему Goodwin', view_all: 'Смотреть все',
    market_title: 'Рынок Паттайи сейчас', listings_count: 'Объектов', median_sale: 'Медиана продажи', median_rent: 'Медиана аренды', gross_yield: 'Доходность',
    reviews: 'отзывов Google', years_on_market: 'лет на рынке', languages_spoken: 'RU · EN · TH',
    roi_calc: 'Калькулятор доходности', purchase_price: 'Цена покупки', monthly_rent: 'Аренда в месяц', occupancy: 'Заполняемость, %', yearly_costs: 'Расходы в год (CAM, управление)', net_yield: 'Чистая доходность',
    transfer_calc: 'Расходы на переоформление',
    price_per_sqm: 'за м²', completion: 'Сдача', developer: 'Застройщик', units: 'Юнитов', from: 'от', stage: 'Стадия',
    stage_ready: 'Сдан', stage_under_construction: 'Строится', stage_off_plan: 'Котлован',
    valuation_title: 'Продаёте или сдаёте?', valuation_sub: 'Бесплатная оценка, профессиональная съёмка и продвижение на всех порталах. Комиссия только по факту сделки.',
    get_valuation: 'Получить оценку',
    fav_empty: 'В избранном пока пусто. Нажмите на сердечко на карточке объекта.',
    compare_empty: 'Добавьте до 4 объектов для сравнения.',
    lead_magnet: 'Не нашли подходящее? Расскажите, что ищете — пришлём подборку за 24 часа.',
    seo_more: 'Подробнее', furnished: 'Мебель', pet_friendly: 'Можно с питомцами', yes: 'Да', no: 'Нет',
    footer_about: 'Международное агентство недвижимости в Паттайе с 2014 года. Продажа, аренда, новостройки и юридическое сопровождение на русском, английском и тайском.',
    privacy: 'Политика конфиденциальности', all_rights: 'Все права защищены',
    map: 'Карта', list: 'Список', home: 'Главная', video: 'Видео', tour: '3D-тур', photos: 'фото',
    agent: 'Ваш агент', share: 'Поделиться', save: 'Сохранить', page: 'Страница', prev: 'Назад', next: 'Вперёд',
  },
  th: {
    buy: 'ซื้อ', rent: 'เช่า', projects: 'โครงการใหม่', areas: 'ย่าน', collections: 'คอลเลกชัน',
    list_property: 'ฝากขาย/ให้เช่า', contact: 'ติดต่อ', favorites: 'ที่บันทึกไว้', compare: 'เปรียบเทียบ',
    search: 'ค้นหา', any: 'ทั้งหมด', type: 'ประเภททรัพย์', area: 'ย่าน', price: 'ราคา', min: 'ต่ำสุด', max: 'สูงสุด',
    beds: 'ห้องนอน', baths: 'ห้องน้ำ', studio: 'สตูดิโอ', ownership: 'กรรมสิทธิ์', view: 'วิว',
    more_filters: 'ตัวกรองเพิ่มเติม', reset: 'ล้าง', show_results: 'แสดงผล',
    sort_new: 'ใหม่ล่าสุด', sort_price_asc: 'ราคา: ต่ำไปสูง', sort_price_desc: 'ราคา: สูงไปต่ำ', sort_size: 'ขนาดใหญ่สุด',
    results: 'รายการ', showing: 'แสดง', of: 'จาก', no_results: 'ไม่พบรายการ ลองขยายตัวกรอง หรือฝากความต้องการไว้ แล้วเราจะหาให้คุณ',
    for_sale: 'ขาย', for_rent: 'ให้เช่า', per_month: '/เดือน', sqm: 'ตร.ม.', floor: 'ชั้น', land: 'ที่ดิน',
    featured: 'แนะนำ', hot: 'ดีลร้อน', exclusive: 'เอกสิทธิ์', price_drop: 'ลดราคา', new_badge: 'ใหม่',
    reserved: 'จองแล้ว', sold: 'ขายแล้ว', rented: 'เช่าแล้ว',
    details: 'รายละเอียด', description: 'คำอธิบาย', amenities: 'สิ่งอำนวยความสะดวก', location: 'ทำเลที่ตั้ง',
    similar: 'ทรัพย์สินที่คล้ายกัน', ref: 'รหัส', in_project: 'ในโครงการ', all_units: 'ยูนิตทั้งหมดในโครงการนี้',
    enquire: 'สอบถามเกี่ยวกับทรัพย์สินนี้', book_viewing: 'นัดชมทรัพย์สิน', call: 'โทร', write_whatsapp: 'WhatsApp', write_line: 'LINE', write_telegram: 'Telegram',
    name: 'ชื่อของคุณ', phone: 'โทรศัพท์ / WhatsApp', email: 'อีเมล', message: 'ข้อความ', send: 'ส่งคำขอ',
    sent_ok: 'ขอบคุณ! เอเจนต์จะติดต่อกลับภายใน 15 นาทีในเวลาทำการ',
    hero_title: 'พาร์ทเนอร์อสังหาริมทรัพย์ที่คุณไว้ใจได้ในพัทยา', hero_sub: 'คอนโด บ้าน และพูลวิลล่า ขายและให้เช่า ประกาศที่ตรวจสอบแล้ว ดูแลด้านกฎหมาย และทีมงานที่พูดได้ทั้งไทย อังกฤษ และรัสเซีย',
    about: 'เกี่ยวกับเรา', guide: 'คู่มือผู้ซื้อ', faq: 'คำถามที่พบบ่อย', area_guides: 'คู่มือย่านต่างๆ ในพัทยา', since: 'ตั้งแต่', properties_word: 'รายการ',
    featured_listings: 'ประกาศแนะนำ', latest: 'ประกาศล่าสุด', hot_deals: 'ดีลร้อน', new_projects: 'โครงการใหม่',
    browse_areas: 'ค้นหาตามย่าน', why_us: 'ทำไมต้อง Goodwin', view_all: 'ดูทั้งหมด',
    market_title: 'ภาพรวมตลาดพัทยา', listings_count: 'ประกาศ', median_sale: 'ราคาขายกลาง', median_rent: 'ค่าเช่ากลาง', gross_yield: 'ผลตอบแทนรวม',
    reviews: 'รีวิว Google', years_on_market: 'ปีในตลาด', languages_spoken: 'TH · EN · RU',
    roi_calc: 'คำนวณผลตอบแทนค่าเช่า', purchase_price: 'ราคาซื้อ', monthly_rent: 'ค่าเช่าต่อเดือน', occupancy: 'อัตราการเข้าพัก, %', yearly_costs: 'ค่าใช้จ่ายต่อปี (ส่วนกลาง, บริหาร)', net_yield: 'ผลตอบแทนสุทธิ',
    transfer_calc: 'ประมาณค่าโอน',
    price_per_sqm: 'ต่อ ตร.ม.', completion: 'แล้วเสร็จ', developer: 'ผู้พัฒนาโครงการ', units: 'ยูนิต', from: 'เริ่ม', stage: 'สถานะ',
    stage_ready: 'พร้อมอยู่', stage_under_construction: 'กำลังก่อสร้าง', stage_off_plan: 'ขายก่อนสร้าง',
    valuation_title: 'ต้องการขายหรือปล่อยเช่า?', valuation_sub: 'ประเมินราคาฟรี ถ่ายภาพมืออาชีพ และโปรโมตบนพอร์ทัลชั้นนำ จ่ายค่าคอมมิชชันเมื่อปิดดีลเท่านั้น',
    get_valuation: 'ขอประเมินราคาฟรี',
    fav_empty: 'ยังไม่มีทรัพย์สินที่บันทึกไว้ กดรูปหัวใจบนประกาศใดก็ได้',
    compare_empty: 'เพิ่มทรัพย์สินได้สูงสุด 4 รายการเพื่อเปรียบเทียบ',
    lead_magnet: 'ยังไม่เจอที่ใช่? บอกเราว่าคุณกำลังมองหาอะไร เราจะส่งรายการที่คัดมาให้วันนี้',
    seo_more: 'อ่านเพิ่มเติม', furnished: 'เฟอร์นิเจอร์', pet_friendly: 'เลี้ยงสัตว์ได้', yes: 'ใช่', no: 'ไม่',
    footer_about: 'เอเจนซีอสังหาริมทรัพย์นานาชาติในพัทยา ตั้งแต่ปี 2014 ซื้อขาย ให้เช่า โครงการใหม่ และดูแลด้านกฎหมาย ในภาษาไทย อังกฤษ และรัสเซีย',
    privacy: 'นโยบายความเป็นส่วนตัว', all_rights: 'สงวนลิขสิทธิ์',
    map: 'แผนที่', list: 'รายการ', home: 'หน้าแรก', video: 'วิดีโอ', tour: 'ทัวร์ 360°', photos: 'ภาพ',
    agent: 'เอเจนต์ของคุณ', share: 'แชร์', save: 'บันทึก', page: 'หน้า', prev: 'ก่อนหน้า', next: 'ถัดไป',
  },
};

const DICT = {
  type: {
    condo: { en: 'Condo', ru: 'Кондо', plural_en: 'Condos', plural_ru: 'Кондо', th: 'คอนโด', plural_th: 'คอนโด' },
    house: { en: 'House', ru: 'Дом', plural_en: 'Houses', plural_ru: 'Дома', th: 'บ้าน', plural_th: 'บ้าน' },
    villa: { en: 'Pool villa', ru: 'Вилла с бассейном', plural_en: 'Pool villas', plural_ru: 'Виллы', th: 'พูลวิลล่า', plural_th: 'พูลวิลล่า' },
    townhouse: { en: 'Townhouse', ru: 'Таунхаус', plural_en: 'Townhouses', plural_ru: 'Таунхаусы', th: 'ทาวน์เฮาส์', plural_th: 'ทาวน์เฮาส์' },
    land: { en: 'Land', ru: 'Земля', plural_en: 'Land plots', plural_ru: 'Участки', th: 'ที่ดิน', plural_th: 'ที่ดิน' },
    commercial: { en: 'Commercial', ru: 'Коммерция', plural_en: 'Commercial', plural_ru: 'Коммерция', th: 'อาคารพาณิชย์', plural_th: 'อาคารพาณิชย์' },
  },
  ownership: {
    foreign: { en: 'Foreign quota', ru: 'Иностранная квота', th: 'โควตาต่างชาติ' },
    thai: { en: 'Thai quota', ru: 'Тайская квота', th: 'โควตาไทย' },
    company: { en: 'Company name', ru: 'На компанию', th: 'ในนามบริษัท' },
    leasehold: { en: 'Leasehold', ru: 'Лизхолд', th: 'สิทธิการเช่า' },
  },
  view: {
    sea: { en: 'Sea view', ru: 'Вид на море', th: 'วิวทะเล' },
    city: { en: 'City view', ru: 'Вид на город', th: 'วิวเมือง' },
    pool: { en: 'Pool view', ru: 'Вид на бассейн', th: 'วิวสระว่ายน้ำ' },
    garden: { en: 'Garden view', ru: 'Вид на сад', th: 'วิวสวน' },
    mountain: { en: 'Mountain view', ru: 'Вид на горы', th: 'วิวภูเขา' },
  },
  furnished: {
    full: { en: 'Fully furnished', ru: 'Полностью', th: 'เฟอร์นิเจอร์ครบ' },
    partial: { en: 'Partly furnished', ru: 'Частично', th: 'เฟอร์นิเจอร์บางส่วน' },
    none: { en: 'Unfurnished', ru: 'Без мебели', th: 'ไม่มีเฟอร์นิเจอร์' },
  },
  amenity: {
    pool: { en: 'Swimming pool', ru: 'Бассейн', th: 'สระว่ายน้ำ' },
    gym: { en: 'Fitness', ru: 'Фитнес', th: 'ฟิตเนส' },
    security: { en: '24h security', ru: 'Охрана 24/7', th: 'รปภ. 24 ชม.' },
    parking: { en: 'Parking', ru: 'Парковка', th: 'ที่จอดรถ' },
    sauna: { en: 'Sauna', ru: 'Сауна', th: 'ซาวน่า' },
    beach: { en: 'Beachfront', ru: 'У моря', th: 'ติดทะเล' },
    garden: { en: 'Garden', ru: 'Сад', th: 'สวน' },
    kitchen: { en: 'Western kitchen', ru: 'Европейская кухня', th: 'ครัวยุโรป' },
    balcony: { en: 'Balcony', ru: 'Балкон', th: 'ระเบียง' },
    cowork: { en: 'Co-working', ru: 'Коворкинг', th: 'โคเวิร์กกิ้ง' },
    kids: { en: 'Kids club', ru: 'Детский клуб', th: 'คิดส์คลับ' },
    shuttle: { en: 'Shuttle bus', ru: 'Шаттл', th: 'รถรับส่ง' },
    private_pool: { en: 'Private pool', ru: 'Свой бассейн', th: 'สระว่ายน้ำส่วนตัว' },
    jacuzzi: { en: 'Jacuzzi', ru: 'Джакузи', th: 'จากุซซี่' },
    maid: { en: 'Maid room', ru: 'Комната для персонала', th: 'ห้องแม่บ้าน' },
    // added for the realgoodwin.com import
    aircon: { en: 'Air conditioning', ru: 'Кондиционеры', th: 'เครื่องปรับอากาศ' },
    hob: { en: 'Cooker hob', ru: 'Варочная панель', th: 'เตาไฟฟ้า' },
    intercom: { en: 'Intercom', ru: 'Домофон', th: 'อินเตอร์คอม' },
    corner: { en: 'Corner unit', ru: 'Угловая квартира', th: 'ห้องมุม' },
    duplex: { en: 'Duplex', ru: 'Двухуровневая', th: 'ดูเพล็กซ์' },
    covered_parking: { en: 'Covered parking', ru: 'Крытая парковка', th: 'ที่จอดรถในร่ม' },
    cctv: { en: 'CCTV', ru: 'Видеонаблюдение', th: 'กล้องวงจรปิด' },
    keycard: { en: 'Key card access', ru: 'Доступ по ключ-карте', th: 'ระบบคีย์การ์ด' },
    wifi: { en: 'Wi-Fi', ru: 'Wi-Fi', th: 'Wi-Fi' },
    cleaning: { en: 'Cleaning & laundry', ru: 'Уборка и прачечная', th: 'ทำความสะอาดและซักรีด' },
    reception: { en: 'Reception', ru: 'Ресепшн', th: 'แผนกต้อนรับ' },
    restaurant: { en: 'Restaurant / cafe', ru: 'Ресторан / кафе', th: 'ร้านอาหาร / คาเฟ่' },
    tennis: { en: 'Tennis court', ru: 'Теннисный корт', th: 'สนามเทนนิส' },
    game_room: { en: 'Game room', ru: 'Игровая комната', th: 'ห้องเกม' },
    clubhouse: { en: 'Club house', ru: 'Клубный дом', th: 'คลับเฮาส์' },
  },
  collections: {
    hot: { en: 'Hot deals', ru: 'Горячие предложения', th: 'ดีลร้อน' },
    'price-drop': { en: 'Price drops', ru: 'Снижена цена', th: 'ลดราคา' },
    'high-yield': { en: 'High rental yield', ru: 'Высокая доходность', th: 'ผลตอบแทนค่าเช่าสูง' },
    'sea-view': { en: 'Sea view', ru: 'Вид на море', th: 'วิวทะเล' },
    exclusive: { en: 'Exclusive listings', ru: 'Эксклюзивы', th: 'ประกาศเอกสิทธิ์' },
    'under-3m': { en: 'Under ฿3M', ru: 'До 3 млн ฿', th: 'ต่ำกว่า 3 ล้าน ฿' },
  },
};

const CURRENCIES = { THB: '฿', USD: '$', EUR: '€', RUB: '₽', CNY: '¥' };

function d(group, key, lang, plural) {
  const g = DICT[group] && DICT[group][key];
  if (!g) return key || '';
  return (plural && g['plural_' + lang]) || g[lang] || g.en;
}

function loc(obj, field, lang) {
  if (!obj) return '';
  return obj[field + '_' + lang] || obj[field + '_en'] || '';
}

module.exports = { LANGS, LANG_META, siteLangs, tr, T, DICT, CURRENCIES, d, loc };
