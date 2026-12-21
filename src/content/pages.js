// Texts for the About and Buyer's guide pages (EN / RU). Facts taken from realgoodwin.com.
// Figures are general guidance, not legal advice; check current rules before quoting them in ads.
module.exports = {
  about: {
    en: {
      title: 'About Goodwin Properties',
      meta: 'Goodwin Properties is an international real estate agency in Pattaya since 2014: condos, houses and villas for sale and rent, new developments and legal support in English, Russian and Thai.',
      lead: 'An international real estate agency in Pattaya, operating since 2014. We help buyers, tenants and owners from all over the world.',
      body: `<p>Goodwin Properties Co., Ltd. works with developers and private owners across Pattaya, Jomtien, Na Jomtien, Wongamat and Bang Saray. Our team speaks English, Russian and Thai, so every client gets advice in their own language, from the first viewing to the transfer at the Land Office.</p>
<p>We cover the whole deal: selecting properties, viewings in person or by video, negotiation, due diligence of the title and the developer, contracts, money transfer documents (FET), the transfer itself, and help with renting the property out afterwards.</p>`,
      services: [
        ['Buying', 'Resale and new condos, houses and pool villas. Remote purchases by power of attorney.'],
        ['Renting', 'Long-term rentals with a checked contract, inventory and deposit protection.'],
        ['Selling and letting', 'Valuation, photos and video, promotion on Google, Meta and the main portals.'],
        ['Legal support', 'Title and quota checks, contracts, FET, company and lease registration.'],
      ],
    },
    ru: {
      title: 'О компании Goodwin Properties',
      meta: 'Goodwin Properties — международное агентство недвижимости в Паттайе с 2014 года: покупка и аренда кондо, домов и вилл, новостройки и юридическое сопровождение на русском, английском и тайском.',
      lead: 'Международное агентство недвижимости в Паттайе, работаем с 2014 года. Помогаем покупателям, арендаторам и собственникам со всего мира.',
      body: `<p>Goodwin Properties Co., Ltd. работает с застройщиками и частными собственниками в Паттайе, Джомтьене, На Джомтьене, на Вонгамате и в Банг Сарае. Наша команда говорит по-русски, по-английски и по-тайски, поэтому каждый клиент получает консультацию на своём языке, от первого просмотра до переоформления в Земельном департаменте.</p>
<p>Мы ведём сделку целиком: подбор объектов, просмотры вживую или по видео, переговоры, проверку титула и застройщика, договоры, документы о переводе денег (FET), само переоформление и помощь со сдачей объекта в аренду после покупки.</p>`,
      services: [
        ['Покупка', 'Вторичное и новое кондо, дома и виллы с бассейном. Покупка удалённо по доверенности.'],
        ['Аренда', 'Долгосрочная аренда с проверенным договором, описью имущества и защитой депозита.'],
        ['Продажа и сдача', 'Оценка, фото и видео, продвижение в Google, Meta и на основных порталах.'],
        ['Юридическое сопровождение', 'Проверка титула и квоты, договоры, FET, регистрация компании и аренды.'],
      ],
    },
  },
  guide: {
    en: {
      title: 'Buying property in Pattaya: a guide for foreigners',
      meta: 'How foreigners can buy a condo, house or land in Pattaya: foreign quota, leasehold, Thai company, FET form and transfer costs explained by Goodwin Properties.',
      lead: 'What foreigners can own in Thailand, how the money must be transferred and which taxes and fees are paid at the Land Office.',
      sections: [
        ['Condominiums: freehold for foreigners', `<p>A foreigner can own a condominium unit freehold in their own name. Foreign ownership in one building is capped at 49% of the total sellable floor area, so we always check that the foreign quota is still available.</p><p>The purchase money must be brought into Thailand from abroad in foreign currency. The bank then issues a Foreign Exchange Transaction form (FET), which the Land Office requires to register the unit in a foreign name.</p>`],
        ['Houses, villas and land', `<p>Foreigners cannot own land in their own name. The common options are:</p><ul><li><b>Leasehold</b>: a registered 30-year lease of the land, with renewals that can bring the total to about 90 years. The house itself can be owned by the foreigner.</li><li><b>Thai company</b>: a Thai limited company that is at least 51% Thai-owned buys the property. It must be a genuine operating company with proper accounting.</li></ul><p>We explain the costs and risks of each option and work with independent lawyers.</p>`],
        ['Step by step', `<ol class="steps"><li><b>Shortlist and viewings</b> in person or by video call.</li><li><b>Reservation</b> with a deposit and a reservation agreement.</li><li><b>Due diligence</b>: title deed (Chanote), quota, debts, developer licences.</li><li><b>Sale and purchase agreement</b> in English or Russian and Thai.</li><li><b>Money transfer</b> from abroad and FET form.</li><li><b>Transfer at the Land Office</b>, in person or by power of attorney.</li></ol>`],
      ],
      faq: [
        ['What are the transfer fees in Thailand?', 'The transfer fee is 2% of the government-appraised value. It is usually split between buyer and seller, but this is negotiable.'],
        ['What is Specific Business Tax?', 'A 3.3% tax that applies when the seller has owned the property for less than 5 years. When it applies, stamp duty is not charged.'],
        ['What is stamp duty?', '0.5% of the appraised value or the sale price, whichever is higher. It is waived when Specific Business Tax applies.'],
        ['What withholding tax does the seller pay?', 'Individual sellers pay a progressive withholding tax based on the appraised value and years of ownership. Companies pay a flat 1%.'],
        ['Can I buy without coming to Thailand?', 'Yes. Many of our clients buy remotely: we arrange video viewings, and the transfer is done by power of attorney.'],
      ],
    },
    ru: {
      title: 'Покупка недвижимости в Паттайе: гид для иностранцев',
      meta: 'Как иностранцу купить кондо, дом или землю в Паттайе: иностранная квота, лизхолд, тайская компания, форма FET и расходы на переоформление.',
      lead: 'Чем иностранец может владеть в Таиланде, как переводить деньги и какие налоги и сборы платятся в Земельном департаменте.',
      sections: [
        ['Кондо: полная собственность для иностранцев', `<p>Иностранец может владеть квартирой в кондоминиуме в полной собственности на своё имя. Доля иностранцев в одном доме ограничена 49% общей продаваемой площади, поэтому мы всегда проверяем, что иностранная квота ещё есть.</p><p>Деньги на покупку нужно перевести в Таиланд из-за границы в иностранной валюте. Банк выдаёт форму Foreign Exchange Transaction (FET), без которой Земельный департамент не зарегистрирует квартиру на иностранца.</p>`],
        ['Дома, виллы и земля', `<p>Иностранец не может владеть землёй на своё имя. Обычно используют такие варианты:</p><ul><li><b>Лизхолд</b>: зарегистрированная аренда земли на 30 лет с продлениями, в сумме примерно до 90 лет. Сам дом может принадлежать иностранцу.</li><li><b>Тайская компания</b>: объект покупает тайская компания, в которой не менее 51% принадлежит тайцам. Компания должна реально работать и вести бухгалтерию.</li></ul><p>Мы объясняем расходы и риски каждого варианта и работаем с независимыми юристами.</p>`],
        ['Шаг за шагом', `<ol class="steps"><li><b>Подбор и просмотры</b> вживую или по видеосвязи.</li><li><b>Бронирование</b> с депозитом и договором брони.</li><li><b>Проверка объекта</b>: титул (Чанот), квота, долги, лицензии застройщика.</li><li><b>Договор купли-продажи</b> на русском или английском и тайском.</li><li><b>Перевод денег</b> из-за границы и форма FET.</li><li><b>Переоформление в Земельном департаменте</b> лично или по доверенности.</li></ol>`],
      ],
      faq: [
        ['Сколько стоит переоформление в Таиланде?', 'Сбор за переоформление составляет 2% от оценочной стоимости по госреестру. Обычно его делят пополам покупатель и продавец, но это обсуждается.'],
        ['Что такое Specific Business Tax?', 'Налог 3,3%, который платится, если продавец владел объектом меньше 5 лет. В этом случае гербовый сбор не взимается.'],
        ['Что такое гербовый сбор?', '0,5% от оценочной стоимости или цены продажи, смотря что выше. Не взимается, если платится Specific Business Tax.'],
        ['Какой налог у источника платит продавец?', 'Продавец — физическое лицо платит прогрессивный налог в зависимости от оценочной стоимости и срока владения. Компания платит фиксированный 1%.'],
        ['Можно ли купить, не приезжая в Таиланд?', 'Да. Многие наши клиенты покупают удалённо: мы проводим видеопросмотры, а переоформление делаем по доверенности.'],
      ],
    },
  },
};
