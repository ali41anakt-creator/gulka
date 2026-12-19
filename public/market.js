import {state, $, esc, money, icon, card, empty, simulationFees} from './lib.js';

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
    ['carpets', 'Чистка полушерстяных ковров', '950 ₸/м²']
  ]},
  {name:'ClaudeLux', site:'claudelux.kz', profile:'claudelux', offers:[
    ['general', 'Генеральная уборка', '900 ₸/м²'],
    ['apartment', 'Влажная уборка квартиры', '700 ₸/м²'],
    ['office', 'Уборка офисов', '1 200 ₸/м²'],
    ['renovation', 'Уборка после ремонта', '1 500 ₸/м²'],
    ['windows', 'Мойка окон', 'от 3 000 ₸/створка'],
    ['furniture', 'Химчистка мебели', 'от 2 500 ₸']
  ]},
  {name:'Ocean Cleaning', site:'www.ocean-cleaning.kz', profile:'ocean__cleeaning', offers:[
    ['office', 'Уборка офисов', 'от 18 000 ₸'],
    ['general', 'Генеральная уборка', 'от 25 000 ₸'],
    ['renovation', 'Уборка после ремонта', 'от 30 000 ₸'],
    ['furniture', 'Химчистка дивана', 'от 10 000 ₸'],
    ['carpets', 'Химчистка ковров на месте', 'По запросу']
  ]},
  {name:'Brilliance Cleaning', site:'www.brilliancecleaning.kz', profile:'brilliance_cleaning_almaty', offers:[
    ['apartment', 'Поддерживающая уборка', 'от 550 ₸/м²'],
    ['general', 'Генеральная уборка', 'от 650 ₸/м²'],
    ['renovation', 'Уборка после ремонта', 'от 1 000 ₸/м²']
  ]},
  {name:'Cleanface', site:'cleanface.kz', profile:'cleanface_kz', offers:[
    ['windows', 'Мойка окон и витрин магазинов', 'от 350 ₸/м²'],
    ['apartment', 'Уборка квартир и коттеджей', 'от 500 ₸/м²'],
    ['office', 'Уборка офисов', 'от 500 ₸/м²'],
    ['facades', 'Мойка фасадов', 'от 300 ₸/м²'],
    ['floors', 'Чистка напольных покрытий', 'от 350 ₸/м²']
  ]}
];

export function companyResults({search = '', category, city}) {
  if (city && city !== 'Алматы') return '';
  const normalize = text => text.toLowerCase().replaceAll('ё','е').trim();
  const query = normalize(search);
  const terms = query.split(/\s+/);
  const rows = directory.map(({name, aliases = '', site, offers}) => {
    const matches = offers.filter(([kind, title]) => {
      if (category && category !== kind) return false;
      const text = normalize([name, aliases, title].join(' '));
      return terms.every(term => text.includes(term));
    });
    if (!matches.length) return '';
    const rate = ([, title, price]) => `<span class="company-rate"><span>${esc(title)}</span><strong>${esc(price)}</strong></span>`;
    const main = `<span class="company-name">${esc(name)}</span>${rate(matches[0])}`;
    if (matches.length === 1) return `<div class="company-line">${main}</div>`;
    return `<details ${query || category ? 'open' : ''}>
      <summary class="company-line">${main}<span class="company-more">Ещё ${matches.length - 1} ${icon('chevron')}</span></summary>
      <div class="company-rest">${matches.slice(1).map(rate).join('')}
        <a href="https://${site}/" target="_blank" rel="noopener noreferrer">Сайт ${esc(name)} ${icon('arrow')}</a>
      </div>
    </details>`;
  }).join('');
  if (!rows) return '';
  return `<section class="company-prices" aria-labelledby="company-title">
    <h2 id="company-title">Услуги компаний</h2>
    <p>Алматы · Цены ориентировочные. Условия и заказ согласуйте напрямую с компанией.</p>
    ${rows}
  </section>`;
}

export function contacts() {
  return `<section class="container company-directory">
    <h1>Клининговые компании Алматы</h1>
    <p>Условия и оплату вы согласуете напрямую с компанией. Такие заказы проходят вне CleanLink.</p>
    ${directory.map(({name, site, profile}) => `<article>
      <h3>${esc(name)}</h3>
      <a href="#/services?search=${encodeURIComponent(name)}">Услуги и цены ${icon('arrow')}</a>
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
