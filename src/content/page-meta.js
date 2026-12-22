// Meta descriptions of the fixed pages (EN / RU / TH). Admin → SEO → Pages overrides them per URL.
// {company} = company name from Settings, so a white-label copy of the site needs no edits here.
const { tr } = require('../i18n');
const META = {
  projects: [
    '{count} condo and villa projects in Pattaya, Jomtien and Wongamat: developers, completion dates, facilities and current prices. Compare new builds and finished buildings with {company}.',
    '{count} жилых комплексов в Паттайе, Джомтьене и на Вонгамате: застройщики, сроки сдачи, инфраструктура и актуальные цены. Сравните новостройки и готовые дома с {company}.',
    '{count} โครงการคอนโดและวิลล่าในพัทยา จอมเทียน และวงศ์อมาตย์ พร้อมผู้พัฒนา กำหนดแล้วเสร็จ สิ่งอำนวยความสะดวก และราคาปัจจุบัน เปรียบเทียบโครงการใหม่กับ {company}',
  ],
  contact: [
    'Contact {company} in Pattaya: phone, WhatsApp, LINE and office address. Ask about a property or book a viewing, our team speaks English, Russian and Thai.',
    'Контакты {company} в Паттайе: телефон, WhatsApp, LINE и адрес офиса. Задайте вопрос об объекте или запишитесь на просмотр: говорим по-русски, по-английски и по-тайски.',
    'ติดต่อ {company} ในพัทยา: โทรศัพท์ WhatsApp LINE และที่อยู่สำนักงาน สอบถามข้อมูลทรัพย์สินหรือนัดชมได้ทั้งภาษาไทย อังกฤษ และรัสเซีย',
  ],
  list_property: [
    'Sell or rent out your condo, house or villa in Pattaya. Free valuation, photos and advertising on Google, Meta and property portals. You pay commission only when the deal is done.',
    'Продайте или сдайте кондо, дом или виллу в Паттайе. Бесплатная оценка, съёмка и реклама в Google, Meta и на порталах недвижимости. Комиссия только после сделки.',
    'ฝากขายหรือปล่อยเช่าคอนโด บ้าน หรือวิลล่าในพัทยา ประเมินราคาฟรี ถ่ายภาพ และลงโฆษณาบน Google, Meta และเว็บพอร์ทัลอสังหาฯ จ่ายค่าคอมมิชชันเมื่อปิดการขายเท่านั้น',
  ],
  agents: [
    'Meet the {company} agents in Pattaya: languages they speak, their current listings and direct contacts in WhatsApp and LINE. Choose an agent and message them today.',
    'Агенты {company} в Паттайе: на каких языках говорят, какие объекты ведут и как связаться напрямую в WhatsApp и LINE. Выберите агента и напишите сегодня.',
    'ทีมเอเจนต์ของ {company} ในพัทยา: ภาษาที่พูด รายการทรัพย์สินที่ดูแล และช่องทางติดต่อโดยตรงผ่าน WhatsApp และ LINE เลือกเอเจนต์แล้วทักได้เลย',
  ],
  sold: [
    'Properties we sold and rented out in Pattaya: prices, areas and projects. Want to sell or rent out yours? Free valuation.',
    'Объекты, которые мы продали и сдали в Паттайе: цены, районы и проекты. Хотите продать или сдать своё жильё? Бесплатная оценка.',
    'ทรัพย์สินที่เราขายและปล่อยเช่าแล้วในพัทยา: ราคา ย่าน และโครงการ ต้องการขายหรือปล่อยเช่า? ประเมินราคาฟรี',
  ],
  tools: [
    'Work out the monthly mortgage or instalment payment, the rental yield of a Pattaya property and its price in USD, EUR, GBP and other currencies.',
    'Рассчитайте ежемесячный платёж по ипотеке или рассрочке, доходность сдачи в аренду и цену объекта в рублях, долларах, евро и других валютах.',
    'คำนวณค่างวดสินเชื่อหรือผ่อนชำระรายเดือน ผลตอบแทนค่าเช่าของอสังหาฯ ในพัทยา และราคาเป็นสกุลเงิน USD, EUR, GBP และอื่นๆ',
  ],
  favorites: [
    'Your saved properties in Pattaya in one place: compare prices, areas and photos, and send the list to an agent.',
    'Сохранённые вами объекты в Паттайе: сравните цены, районы и фото и отправьте список агенту.',
    'ทรัพย์สินในพัทยาที่คุณบันทึกไว้ในที่เดียว เปรียบเทียบราคา ย่าน และรูปภาพ แล้วส่งรายการให้เอเจนต์',
  ],
  compare: [
    'Compare up to four Pattaya properties side by side: price per m², size, floor, ownership and view.',
    'Сравните до четырёх объектов в Паттайе: цена за м², площадь, этаж, форма собственности и вид.',
    'เปรียบเทียบทรัพย์สินในพัทยาได้สูงสุด 4 รายการ: ราคาต่อ ตร.ม. ขนาด ชั้น กรรมสิทธิ์ และวิว',
  ],
  privacy: [
    'How {company} collects, uses and protects personal data from enquiry forms, messengers and cookies, and how to ask for your data to be corrected or deleted.',
    'Как {company} собирает, использует и защищает персональные данные из форм, мессенджеров и cookie и как запросить их исправление или удаление.',
    '{company} เก็บ ใช้ และคุ้มครองข้อมูลส่วนบุคคลจากแบบฟอร์ม แอปแชต และคุกกี้อย่างไร และวิธีขอแก้ไขหรือลบข้อมูลของคุณ',
  ],
};
function pageMeta(res, key, vars = {}) {
  const m = META[key];
  return m ? require('../lib/seo').fill(tr(res.locals.lang, ...m), vars) : '';
}
module.exports = { META, pageMeta };
