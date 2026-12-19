import {state, $, esc, money, icon, card, serviceCover, empty, simulationFees} from './lib.js';

// Directory rates are quoted by each company, outside the CleanLink booking flow.
export const companyCategories = [
  {slug:'carpets', name:'Чистка ковров'},
  {slug:'renovation', name:'Уборка после ремонта'},
  {slug:'furniture', name:'Химчистка мебели'},
  {slug:'facades', name:'Мойка фасадов'},
  {slug:'floors', name:'Чистка напольных покрытий'}
];

const directory = [
  {name:'TUMAR CLEANING', aliases:'Тумар Тұмар Клининг кілем тазалау', offers:[
    ['carpets','Чистка полушерстяных ковров','rug',950,'surface',false,'Стоимость зависит от площади ковра. Например, чистка ковра 2 × 3 м стоит 5 700 ₸.']
  ]},
  {name:'ClaudeLux', site:'claudelux.kz', profile:'claudelux', offers:[
    ['general','Генеральная уборка','kitchen',900,'room',false,'Кухня, санузел и комнаты. Клинеры убирают пыль, моют полы и протирают плинтусы.'],
    ['apartment','Влажная уборка квартиры','floor',700,'room',false,'Мытьё полов, протирка поверхностей и лёгкая уборка кухни и санузла.'],
    ['office','Уборка офисов','workspace',1200,'room',false,'Уборка рабочих мест, переговорных, кухни и санузлов по графику.'],
    ['renovation','Уборка после ремонта','move',1500,'room',false,'Удаление строительной пыли, следов краски и скотча перед заселением.'],
    ['windows','Мойка окон','windows',3000,'sash',true,'Мойка стёкол, рам и подоконников. Стоимость зависит от числа створок.'],
    ['furniture','Химчистка мебели','lounge',2500,'fixed',true,'Чистка мягкой мебели и матрасов. Цена зависит от размера и типа изделия.']
  ]},
  {name:'Ocean Cleaning', site:'www.ocean-cleaning.kz', profile:'ocean__cleeaning', offers:[
    ['office','Уборка офисов','office',18000,'fixed',true,'Разовая или регулярная уборка офиса. Время работ можно согласовать с компанией.'],
    ['general','Генеральная уборка','apartment',25000,'fixed',true,'Глубокая уборка квартир, частных домов и коттеджей с оборудованием компании.'],
    ['renovation','Уборка после ремонта','studio',30000,'fixed',true,'Очистка поверхностей от пыли, затирки и следов ремонта перед переездом.'],
    ['furniture','Химчистка дивана','daylight',10000,'fixed',true,'Прямые, угловые и модульные диваны. Способ чистки подбирают под обивку.'],
    ['carpets','Химчистка ковров на месте','vacuum',null,'quote',false,'Чистка ковров на объекте. Стоимость зависит от материала и загрязнений.']
  ]},
  {name:'Brilliance Cleaning', site:'www.brilliancecleaning.kz', profile:'brilliance_cleaning_almaty', offers:[
    ['apartment','Поддерживающая уборка','vacuum',550,'room',true,'Уборка пылесосом, мытьё полов, протирка поверхностей и чистка санузла.'],
    ['general','Генеральная уборка','bath',650,'room',true,'Тщательная уборка кухни, чистка плитки и швов, мойка окон изнутри.'],
    ['renovation','Уборка после ремонта','move',1000,'room',true,'Удаление пыли со стен и потолков, очистка плитки и окон от следов ремонта.']
  ]},
  {name:'Cleanface', site:'cleanface.kz', profile:'cleanface_kz', offers:[
    ['windows','Мойка окон и витрин магазинов','windows',350,'surface',true,'Мытьё окон и витрин магазинов и бутиков. Расчёт по площади остекления.'],
    ['apartment','Уборка квартир и коттеджей','studio',500,'room',true,'Уборка жилых помещений. Объём работ и время выезда согласуйте с компанией.'],
    ['office','Уборка офисов','workspace',500,'room',true,'Клининг офисных помещений с расчётом по площади. График согласуйте заранее.'],
    ['facades','Мойка фасадов','daylight',300,'surface',true,'Мытьё фасадов зданий и коттеджей. Цена за квадратный метр фасада.'],
    ['floors','Чистка напольных покрытий','cleaner',350,'surface',true,'Чистка напольных покрытий. Уточните материал и площадь перед заказом.']
  ]}
];

// Keep browser favorites distinct from the database's positive SERIAL keys.
const companyIds = {'TUMAR CLEANING':1, 'ClaudeLux':2, 'Ocean Cleaning':3, 'Brilliance Cleaning':4, Cleanface:5};
const normalize = text => text.toLowerCase().replaceAll('ё','е').trim();

function formatOffer([category, title, cover, rate, unit, from, description], area) {
  const prefix = from ? 'от ' : '';
  const total = unit === 'room' ? rate * area : rate;
  const suffix = unit === 'surface' ? '/м²' : '';
  const label = rate == null ? 'По запросу' : prefix + money(total) + suffix;
  const note = {room:area + ' м²', surface:'За 1 м²', sash:'За створку', fixed:'Цена компании', quote:'По запросу'}[unit];
  const desc = unit === 'room' ? (from ? 'От ' : '') + money(rate) + '/м². ' + description : description;
  return {category, title, cover, desc, total, label, note};
}

function matchesFilters(s, filters, terms) {
  const text = normalize([s.title, s.provider, s.aliases].join(' '));
  return (!filters.category || s.category === filters.category) && (!filters.city || s.city === filters.city)
    && terms.every(term => text.includes(term))
    && (!filters.maxPrice || (s.total != null && s.total <= Number(filters.maxPrice)))
    && (!filters.minRating || s.rating >= Number(filters.minRating));
}

export function companyCards(area = 40, filters = {}, sort = 'default') {
  const terms = normalize(filters.search || '').split(/\s+/);
  return directory.flatMap(({name, site, aliases, offers}) => {
    const company = {id:2 ** 31 + companyIds[name], company:true, provider:name, site, aliases, city:'Алматы', rating:0};
    const services = offers.map(offer => formatOffer(offer, area));
    const matches = services.filter(s => matchesFilters({...company, ...s}, filters, terms));
    if (!matches.length) return [];
    if (sort === 'price') matches.sort((a,b) => (a.total ?? Infinity) - (b.total ?? Infinity));
    const featured = matches[0];
    const count = services.length;
    const serviceCount = count === 1 ? '1 услуга' : count + (count < 5 ? ' услуги' : ' услуг');
    return [{...company, ...featured, services, serviceCount}];
  });
}

export function catalogOffers(services, area, filters, sort) {
  const terms = normalize(filters.search || '').split(/\s+/);
  const cleaners = priceList(services, area).filter(s => matchesFilters(s, filters, terms)).sort((a,b)=>a.id-b.id);
  const companies = companyCards(area, filters, sort);
  const list = [...companies, ...cleaners];
  if (sort === 'price') list.sort((a,b) => (a.total ?? Infinity) - (b.total ?? Infinity));
  if (sort === 'rating') list.sort((a,b) => b.rating - a.rating);
  return list;
}

export function contacts() {
  return `<section class="container company-directory">
    <h1>Клининговые компании Алматы</h1>
    <p>Условия и оплату вы согласуете напрямую с компанией. Такие заказы проходят вне CleanLink.</p>
    ${directory.map(({name, site, profile, offers}) => `<article>
      <a class="company-preview" href="#/services?search=${encodeURIComponent(name)}">
        ${serviceCover({...formatOffer(offers[0], 40), company:true})}
        <div><h3>${esc(name)}</h3><span>Услуги и цены ${icon('arrow')}</span></div>
      </a>
      ${site ? `<div class="company-links"><a href="https://www.instagram.com/${profile}/" target="_blank" rel="noopener noreferrer">@${profile}</a>
      <a href="https://${site}/" target="_blank" rel="noopener noreferrer">Сайт ${icon('arrow')}</a></div>` : ''}
    </article>`).join('')}
    <a class="btn" href="#/services">Заказать через CleanLink ${icon('arrow')}</a>
  </section>`;
}

export function intro() {
  return `<div class="container">
    <section class="estimate">
      <div class="opening">
        <img class="welcome-photo" src="/assets/photos/welcome-600.webp" srcset="/assets/photos/welcome-600.webp 600w, /assets/photos/welcome-1200.webp 1200w" sizes="(max-width:760px) 92vw, 550px" width="600" height="200" fetchpriority="high" alt="">
        <p class="locality">${icon('pin')} ${esc([...new Set(state.services.map(s=>s.city))].join(', ') || 'Алматы')}</p>
        <h1>Сколько стоит<br>ваша <em>уборка?</em></h1>
        <p>Сравните предложения независимых клинеров и выберите свободное время. Оплата исполнителю после уборки.</p>
        <a class="plain-link" href="#/services">Все услуги ${icon('arrow')}</a>
      </div>
      <form id="estimate-form">
        <h2>Расчёт стоимости</h2>
        <label for="kind">Что нужно убрать?</label>
        <select id="kind">${state.categories.filter(c=>state.services.some(s=>s.category===c.slug)).map(c=>`<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('')}</select>
        <div class="area-row"><label for="size">Площадь, м²</label>
          <input type="number" required min="20" max="300" value="40" id="size"></div>
        <input type="range" id="area-slider" aria-label="Площадь в квадратных метрах" min="20" max="300" value="40">
        <div id="estimate-output" aria-live="polite"></div>
        <button class="btn">Сравнить предложения ${icon('arrow')}</button>
      </form>
    </section>
    <section class="picks"><div class="section-head"><h2>Предложения клинеров</h2>
    <a class="plain-link" href="#/services">В каталог ${icon('arrow')}</a></div><div id="picks-list"></div></section>
  </div>`;
}

export function bindEstimate() {
  const form = $('#estimate-form');
  if (!form) return;
  const size = $('#size'), slider = $('#area-slider'), kind = $('#kind');
  function update() {
    if (!size.validity.valid) {
      $('#estimate-output').textContent = 'Укажите от 20 до 300 м².';
      $('#picks-list').innerHTML = '';
      return;
    }
    const area = Number(size.value);
    slider.value = area;
    const matches = priceList(state.services.filter(s=>s.category===kind.value), area);
    $('#estimate-output').innerHTML = matches.length
      ? `<strong>от ${money(matches[0].total)}</strong><span>за ${area} м²<br>без дополнительных работ</span>`
      : 'Для этой площади нет доступных предложений';
    $('#picks-list').innerHTML = matches.slice(0,3).map(s=>card(s,area)).join('') ||
      empty('Нет предложений','Измените площадь или вид уборки.');
  }
  slider.oninput = () => { size.value = slider.value; update(); };
  kind.onchange = size.oninput = update;
  form.onsubmit = event => {
    event.preventDefault();
    location.hash = '/services?' + new URLSearchParams({ category:kind.value, area:size.value, sort:'price' });
  };
  update();
}

export function priceList(services, area) {
  const extra = Math.max(0,area - 40);
  return services.map(s => ({ ...s, total:s.price + extra*s.extraRate,
    lengthMinutes:s.durationMinutes + Math.ceil(extra/20)*30 }))
    .filter(s => s.lengthMinutes <= 660).sort((a,b)=>a.total-b.total);
}

export function analytics({clients, simulated, percent}) {
  const rows = [
    ['Заявки','orders'],['Клиенты с заявками','customers'],['Активные','active'],
    ['Завершены','completed'],['Отменены','cancelled'],['Сумма без отмен','subtotal',money],
    [`Расчёт по ставке ${percent}%`,'estimateMinor',minor=>money(minor/100)],
    ['Отмечены оплаченными','paid'],['Сумма по отметкам об оплате','volume',money],
    ['Новые отзывы','reviews']
  ];
  const split = simulationFees(simulated);
  return `<section class="metrics"><h2>За последние 30 дней</h2>
    <p>Всего заявок по дате создания — <strong>${clients.orders+simulated.orders}</strong>.
    Заявки клиентов — ${clients.orders}, примеры — ${simulated.orders}.</p>
    <table class="metric-table">
      <thead><tr><th scope="col">Показатель</th><th scope="col">Клиенты</th><th scope="col">Примеры</th></tr></thead>
      <tbody>${rows.map(([label,key,format=v=>v])=>`<tr><th scope="row">${label}</th>
        <td>${format(clients[key])}</td><td>${format(simulated[key])}</td></tr>
        ${key==='estimateMinor' && split ? `<tr><td colspan="3" class="fee-detail">
          <div>Расчёт комиссии на примерах</div>${split}</td></tr>` : ''}`).join('')}</tbody>
    </table>
    <p>Комиссия рассчитана по заявкам без отмен. Примеры не учитываются в выручке.</p>
  </section>`;
}
