import {state, $, esc, money, icon, card, empty} from './lib.js';

const directory = [
  ['ClaudeLux', 'claudelux.kz', 'claudelux', '+7 707 410 56 10'],
  ['Ocean Cleaning', 'www.ocean-cleaning.kz', 'ocean__cleeaning', '+7 747 884 68 07'],
  ['Brilliance Cleaning', 'www.brilliancecleaning.kz', 'brilliance_cleaning_almaty', '+7 701 930 33 35'],
  ['Cleanface', 'cleanface.kz', 'cleanface_kz', '+7 708 624 30 05']
];

export function contacts() {
  return `<section class="container company-directory">
    <h1>Клининговые компании Алматы</h1>
    <p>Контакты с сайтов компаний. Условия и оплату вы согласуете напрямую с компанией. Такие заказы проходят вне CleanLink.</p>
    ${directory.map(([name, site, profile, phone]) => `<article>
      <h3>${name}</h3><a href="tel:${phone.replaceAll(' ','')}">${phone}</a>
      <a href="https://www.instagram.com/${profile}/" target="_blank" rel="noopener noreferrer">@${profile}</a>
      <a href="https://${site}/" target="_blank" rel="noopener noreferrer">Сайт ${icon('arrow')}</a>
    </article>`).join('')}
    <a class="btn" href="#/services">Заказать через CleanLink ${icon('arrow')}</a>
  </section>`;
}

export function intro() {
  return `<div class="container">
    <section class="estimate">
      <div class="opening">
        <img class="welcome-photo" src="/assets/welcome-600.webp" srcset="/assets/welcome-600.webp 600w, /assets/welcome-1200.webp 1200w" sizes="(max-width:760px) 92vw, 550px" width="600" height="200" fetchpriority="high" alt="">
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

export function analytics(metrics) {
  const entries = [['Заявки',metrics.orders],['Клиенты с заявками',metrics.customers],
    ['Завершены',metrics.completed],['Отменены',metrics.cancelled],
    ['Отмечены оплаченными',metrics.paid],['Сумма по отметкам об оплате',money(metrics.volume)],
    ['Новые отзывы',metrics.reviews]];
  return `<section class="metrics"><h2>За последние 30 дней</h2>
    <p>Заказы сгруппированы по дате создания. Оплату отмечает исполнитель или администратор. В расчёт входят только рабочие заказы.</p>
    <dl>${entries.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <p>Учебные заказы за всё время — ${metrics.demoOrders}.</p></section>`;
}
