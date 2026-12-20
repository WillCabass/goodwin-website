// UI strings and dictionaries. Add a language by adding a key to LANGS and a column pair (name_xx) in the DB.
const LANGS = ['en', 'ru'];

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
    lead_magnet: 'Didn\'t find what you need? Tell us what you are looking for — we will send a shortlist today.',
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
    lead_magnet: 'Не нашли подходящее? Расскажите, что ищете — пришлём подборку сегодня.',
    seo_more: 'Подробнее', furnished: 'Мебель', pet_friendly: 'Можно с питомцами', yes: 'Да', no: 'Нет',
    footer_about: 'Международное агентство недвижимости в Паттайе с 2014 года. Продажа, аренда, новостройки и юридическое сопровождение на русском, английском и тайском.',
    privacy: 'Политика конфиденциальности', all_rights: 'Все права защищены',
    map: 'Карта', list: 'Список', home: 'Главная', video: 'Видео', tour: '3D-тур', photos: 'фото',
    agent: 'Ваш агент', share: 'Поделиться', save: 'Сохранить', page: 'Страница', prev: 'Назад', next: 'Вперёд',
  },
};

const DICT = {
  type: {
    condo: { en: 'Condo', ru: 'Кондо', plural_en: 'Condos', plural_ru: 'Кондо' },
    house: { en: 'House', ru: 'Дом', plural_en: 'Houses', plural_ru: 'Дома' },
    villa: { en: 'Pool villa', ru: 'Вилла с бассейном', plural_en: 'Pool villas', plural_ru: 'Виллы' },
    townhouse: { en: 'Townhouse', ru: 'Таунхаус', plural_en: 'Townhouses', plural_ru: 'Таунхаусы' },
    land: { en: 'Land', ru: 'Земля', plural_en: 'Land plots', plural_ru: 'Участки' },
    commercial: { en: 'Commercial', ru: 'Коммерция', plural_en: 'Commercial', plural_ru: 'Коммерция' },
  },
  ownership: {
    foreign: { en: 'Foreign quota', ru: 'Иностранная квота' },
    thai: { en: 'Thai quota', ru: 'Тайская квота' },
    company: { en: 'Company name', ru: 'На компанию' },
    leasehold: { en: 'Leasehold', ru: 'Лизхолд' },
  },
  view: {
    sea: { en: 'Sea view', ru: 'Вид на море' },
    city: { en: 'City view', ru: 'Вид на город' },
    pool: { en: 'Pool view', ru: 'Вид на бассейн' },
    garden: { en: 'Garden view', ru: 'Вид на сад' },
    mountain: { en: 'Mountain view', ru: 'Вид на горы' },
  },
  furnished: {
    full: { en: 'Fully furnished', ru: 'Полностью' },
    partial: { en: 'Partly furnished', ru: 'Частично' },
    none: { en: 'Unfurnished', ru: 'Без мебели' },
  },
  amenity: {
    pool: { en: 'Swimming pool', ru: 'Бассейн' },
    gym: { en: 'Fitness', ru: 'Фитнес' },
    security: { en: '24h security', ru: 'Охрана 24/7' },
    parking: { en: 'Parking', ru: 'Парковка' },
    sauna: { en: 'Sauna', ru: 'Сауна' },
    beach: { en: 'Beachfront', ru: 'У моря' },
    garden: { en: 'Garden', ru: 'Сад' },
    kitchen: { en: 'Western kitchen', ru: 'Европейская кухня' },
    balcony: { en: 'Balcony', ru: 'Балкон' },
    cowork: { en: 'Co-working', ru: 'Коворкинг' },
    kids: { en: 'Kids club', ru: 'Детский клуб' },
    shuttle: { en: 'Shuttle bus', ru: 'Шаттл' },
    private_pool: { en: 'Private pool', ru: 'Свой бассейн' },
    jacuzzi: { en: 'Jacuzzi', ru: 'Джакузи' },
    maid: { en: 'Maid room', ru: 'Комната для персонала' },
    // added for the realgoodwin.com import
    aircon: { en: 'Air conditioning', ru: 'Кондиционеры' },
    hob: { en: 'Cooker hob', ru: 'Варочная панель' },
    intercom: { en: 'Intercom', ru: 'Домофон' },
    corner: { en: 'Corner unit', ru: 'Угловая квартира' },
    duplex: { en: 'Duplex', ru: 'Двухуровневая' },
    covered_parking: { en: 'Covered parking', ru: 'Крытая парковка' },
    cctv: { en: 'CCTV', ru: 'Видеонаблюдение' },
    keycard: { en: 'Key card access', ru: 'Доступ по ключ-карте' },
    wifi: { en: 'Wi-Fi', ru: 'Wi-Fi' },
    cleaning: { en: 'Cleaning & laundry', ru: 'Уборка и прачечная' },
    reception: { en: 'Reception', ru: 'Ресепшн' },
    restaurant: { en: 'Restaurant / cafe', ru: 'Ресторан / кафе' },
    tennis: { en: 'Tennis court', ru: 'Теннисный корт' },
    game_room: { en: 'Game room', ru: 'Игровая комната' },
    clubhouse: { en: 'Club house', ru: 'Клубный дом' },
  },
  collections: {
    hot: { en: 'Hot deals', ru: 'Горячие предложения' },
    'price-drop': { en: 'Price drops', ru: 'Снижена цена' },
    'high-yield': { en: 'High rental yield', ru: 'Высокая доходность' },
    'sea-view': { en: 'Sea view', ru: 'Вид на море' },
    exclusive: { en: 'Exclusive listings', ru: 'Эксклюзивы' },
    'under-3m': { en: 'Under ฿3M', ru: 'До 3 млн ฿' },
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

module.exports = { LANGS, T, DICT, CURRENCIES, d, loc };
