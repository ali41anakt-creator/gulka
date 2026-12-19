import {state,$,esc,icon,money,minutes,dateLabel,statusLabel,api,dialog,closeDialog,toast,formError,empty,confirmAction} from './lib.js';
import { walletMoney, walletPanel, commissionPanel, bindWallet, walletAction } from './wallet.js';
import {analytics} from './market.js';
export let accountData={bookings:[],services:[],users:[],stats:null};
export function openAuth(register=false,master=false,afterLogin){
  const el=dialog(register?'Давайте знакомиться':'С возвращением',register?'Чистый дом начинается с простого шага.':'Войдите, чтобы продолжить заботиться о доме.',`<form id="auth-form" class="auth-form">${register?`<div><label class="field" for="auth-name">Ваше имя</label><input id="auth-name" name="name" minlength="2" maxlength="80" autocomplete="name" required></div>`:''}<div><label class="field" for="auth-email">Email</label><input id="auth-email" name="email" type="email" autocomplete="email" maxlength="160" required></div><div><label class="field" for="auth-password">Пароль</label><input id="auth-password" name="password" type="password" minlength="${register?10:1}" maxlength="72" autocomplete="${register?'new-password':'current-password'}" required>${register?'<p class="field-note">Не менее 10 символов. Используйте уникальный пароль.</p>':''}</div>${register?`<div><label class="field" for="auth-phone">Телефон</label><input id="auth-phone" name="phone" type="tel" autocomplete="tel" placeholder="+7 7XX XXX XX XX" minlength="10" maxlength="30" required></div><div class="role-switch"><label class="role-option"><input type="radio" name="role" value="user" ${!master?'checked':''}>Я клиент</label><label class="role-option"><input type="radio" name="role" value="master" ${master?'checked':''}>Я клинер</label></div><p class="field-note">Профиль клинера проходит проверку администратора перед публикацией услуг.</p>`:''}<div class="form-error" role="alert"></div><button class="btn">${register?'Создать аккаунт':'Войти'} ${icon('arrow')}</button></form><p class="auth-switch">${register?'Уже есть аккаунт?':'Ещё не знакомы?'} <button id="auth-switch">${register?'Войти':'Зарегистрироваться'}</button></p>`);
  $('#auth-switch',el).onclick=()=>openAuth(!register,master,afterLogin);
  const form=$('#auth-form',el);form.onsubmit=async event=>{event.preventDefault();const button=$('button',form);button.disabled=true;try{
    const result=await api('/auth/'+(register?'register':'login'),{method:'POST',body:Object.fromEntries(new FormData(form))});
    state.user=result.user;state.csrf=result.csrf;closeDialog();window.dispatchEvent(new Event('user-changed'));
    if(afterLogin)await afterLogin();
    else if(location.hash.split('?')[0]==='#/account')window.dispatchEvent(new Event('refresh-page'));
    else location.hash='/account';
  }catch(error){formError(form,error);}finally{button.disabled=false;}};
}
function bookingCard(b){const staff=state.user.role!=='user',active=['pending','confirmed'].includes(b.status);
  const commission = b.commissionMinor || 0;
  const admin = state.user.role==='admin';
  const shownFee = admin ? b.reportFeeMinor : commission;
  const comment = b.comment?.replace(/Симуляция без выезда\.$/, 'Пример заказа без выезда.');
  const needsFunds = state.user.role === 'master' && commission > Number(accountData.wallet?.balanceMinor ?? 0);
  const acceptAction = needsFunds
    ? '<a class="btn small" href="#/account?tab=wallet">Пополнить баланс</a>'
    : `<button class="btn small" data-action="status" data-status="confirmed" data-id="${b.id}" data-commission="${commission}" data-demo-commission="${Boolean(b.demoCommission)}">Подтвердить</button>`;
  return `<article class="booking-card"><div class="booking-top"><span class="muted">ЗАКАЗ №${b.id} · ${dateLabel(b.createdAt)}${b.demo && state.user.role==='admin' ? '<span class="simulation-label">Пример заказа</span>' : ''}</span><span class="status ${esc(b.status)}">${statusLabel[b.status]}</span></div><h3>${esc(b.serviceTitle)}</h3><div class="booking-info"><div><span>Дата и время · Алматы</span><strong>${dateLabel(b.scheduledAt)}</strong></div><div><span>Адрес</span><strong>${esc(b.address || 'После подтверждения')}</strong></div><div><span>${staff?'Клиент':'Исполнитель'}</span><strong>${esc(staff?(b.clientName || 'После подтверждения'):b.masterName||'Не назначен')}</strong></div><div><span>Объём и длительность</span><strong>${b.area} м² · ${minutes(b.durationMinutes)}</strong></div><div><span>Итого</span><strong>${money(b.price)}</strong></div>${admin || shownFee ? `<div><span>${b.demo?'Расчётная комиссия':'Комиссия CleanLink'}</span><strong>${shownFee?walletMoney(shownFee):'Без комиссии'}</strong></div>` : ''}<div><span>Оплата после уборки</span><strong>${b.paymentStatus==='paid'?'Оплата отмечена':b.status==='cancelled'?'Не требуется':'Ожидает оплаты'}</strong></div></div>${b.extras?.length?`<p class="small">Дополнительно: ${b.extras.map(e=>esc(e.name)).join(', ')}</p>`:''}${comment?`<p class="small">Пожелания: ${esc(comment)}</p>`:''}<div class="booking-actions">${staff&&b.status==='pending'?acceptAction:''}${staff&&b.status==='confirmed'?`<button class="btn small" data-action="status" data-status="completed" data-id="${b.id}" ${Date.now()<+new Date(b.scheduledAt)+b.durationMinutes*60000?'disabled title="После окончания запланированного времени"':''}>Завершить уборку</button>`:''}${active?`<button class="btn small secondary" data-action="status" data-status="cancelled" data-id="${b.id}" ${!staff&&+new Date(b.scheduledAt)-Date.now()<3*3600000?'disabled title="До начала меньше трёх часов. Обратитесь к исполнителю."':''}>Отменить</button>`:''}${!staff&&b.status==='completed'?`<button class="btn small secondary" data-action="review" data-id="${b.serviceId}">${b.hasReview?'Изменить отзыв':'Оставить отзыв'}</button>`:''}${staff&&b.status==='completed'&&b.paymentStatus!=='paid'?`<button class="btn small secondary" data-action="payment" data-id="${b.id}">Отметить оплату</button>`:''}</div></article>`;}
function orderList(list) {
  return list.map(bookingCard).join('');
}

function orderGroups() {
  return `<div class="order-groups" role="group" aria-label="Фильтр по комиссии">
    <button data-group="without-fee" aria-pressed="false">Без комиссии</button>
    <button data-group="with-fee" aria-pressed="false">С комиссией</button>
  </div>`;
}

function deleteButton(action, record, name) {
  return `<button class="btn small danger" data-action="${action}" data-id="${record.id}"
    aria-label="Удалить ${esc(name)}">Удалить</button>`;
}

function userActions(user) {
  if (user.role === 'admin') return '—';
  const verifyButton = (status, label, secondary = '') =>
    `<button class="btn small${secondary}" data-action="verify" data-id="${user.id}" data-status="${status}">${label}</button>`;
  return `<div class="table-actions">
    ${user.role === 'master' && user.verificationStatus !== 'verified' ? verifyButton('verified', 'Допустить') : ''}
    ${user.role === 'master' && user.verificationStatus !== 'rejected' ? verifyButton('rejected', 'Отклонить', ' secondary') : ''}
    ${deleteButton('delete-user', user, user.name)}
  </div>`;
}

function reviewPreview({catalog, examples}) {
  const blocks = (profiles, heading) => profiles.length ? `<h3>${heading}</h3>
    <div class="review-profiles">${profiles.map(p=>`<article>
      <h4>${esc(p.provider)}</h4>
      ${p.items.map(item=>`<div class="review-item">
        <div class="row between"><strong>${esc(item.name)}</strong>
          <span class="review-stars" role="img" aria-label="${item.rating} из 5">${'★'.repeat(item.rating)}<span>${'★'.repeat(5-item.rating)}</span></span>
        </div>
        ${item.title?`<small>${esc(item.title)}</small>`:''}
        <p>${esc(item.text)}</p>
      </div>`).join('')}
    </article>`).join('')}</div>` : '';
  return `<section class="review-preview"><h2>Примеры отзывов</h2>
    <p>Закрытый просмотр. Все отзывы вымышлены и не влияют на публичный рейтинг.</p>
    ${blocks(catalog,'Услуги из каталога')}
    ${blocks(examples,'Макеты профилей')}
  </section>`;
}

function adminOverview(clients) {
  const { simulated } = clients;
  const active = group => (group.bookings.pending || 0) + (group.bookings.confirmed || 0);
  const metrics = [
    ['Профили клиентов', group => group.users.user || 0],
    ['Активных заказов', active],
    ['Завершено', group => group.bookings.completed || 0],
    ['Отметок об оплате', group => group.paid]
  ];
  const sampleOrders = Object.values(simulated.bookings).reduce((total,n)=>total+n,0);
  const breakdown = sampleOrders || simulated.users.user ? `<details class="stats-detail">
    <summary>В итогах учтены примеры · Профили — ${simulated.users.user||0} · Заказы — ${sampleOrders} · Отметки об оплате — ${simulated.paid}</summary>
    <div>${metrics.map(([label, count])=>`<p>${label} · клиентские — ${count(clients)}, примеры — ${count(simulated)}</p>`).join('')}
      <p>Сумма отмеченных оплат · клиентские — ${money(clients.revenue)}, примеры — ${money(simulated.revenue)}</p>
    </div></details>` : '';
  const fees = simulated.estimateMinor > 0 ? `<div class="overview-fees">
    <span>Расчёт комиссии</span>
    <div>Без комиссии <strong>${walletMoney(simulated.waivedMinor)}</strong></div>
    <div>С комиссией <strong>${walletMoney(simulated.estimateMinor - simulated.waivedMinor)}</strong></div>
  </div>
  <p class="small">Комиссия рассчитана на примерах заказов. Деньги не списывались.</p>` : '';
  return `<section class="admin-overview" aria-label="Сводка за всё время">
    <h2>Сводка за всё время</h2>
    ${breakdown}
    <div class="stats">${metrics.map(([label, count]) => `<div class="stat">
      <p>${label}</p><strong>${count(clients) + count(simulated)}</strong>
    </div>`).join('')}</div>
    ${fees}
  </section>`;
}

function personalOverview(staff) {
  const { bookings, services } = accountData;
  const metrics = [
    ['Всего заказов', bookings.length],
    ['Активных заказов', bookings.filter(b=>['pending','confirmed'].includes(b.status)).length],
    ['Завершено', bookings.filter(b=>b.status==='completed').length],
    staff ? ['Ваших услуг',services.length] : ['Ожидают подтверждения',bookings.filter(b=>b.status==='pending').length]
  ];
  return `<div class="stats">${metrics.map(([label,value])=>`<div class="stat"><p>${label}</p><strong>${value}</strong></div>`).join('')}</div>`;
}

export async function dashboard(tab='orders', day=null) {
  const u=state.user;if(!u)return `<div class="container section">${empty('Ваш дом, ваши заказы','Войдите, чтобы посмотреть заявки и управлять профилем.','<button class="btn" data-action="login">Войти</button>')}</div>`;
  const staff=u.role!=='user',admin=u.role==='admin';
  accountData.bookings=await api(staff?'/bookings/incoming':'/bookings/my');
  if(staff)accountData.services=await api('/services/mine');
  if(admin){[accountData.users,accountData.stats]=await Promise.all([api('/admin/users'),api('/admin/stats')]);}
  accountData.wallet = state.settings.wallet && u.role === 'master' ? await api('/wallet') : null;
  const walletTab = admin || accountData.wallet?.enabled;
  if (tab === 'wallet' && !walletTab) tab = 'orders';
  let body='';
  if (tab === 'reviews' && (u.demo || admin)) body = reviewPreview(await api('/reviews/preview'));
  else if (tab === 'analytics' && admin) body = analytics(await api('/admin/analytics'));
  else if (tab === 'wallet') body = admin
    ? commissionPanel(...await Promise.all([api('/admin/commissions'+(day?'?day='+encodeURIComponent(day):'')), state.settings.wallet ? api('/wallet/summary') : null]))
    : walletPanel(accountData.wallet);
  else if(tab==='profile')body=`<form class="profile-form stack" id="profile-form"><h3>Личная информация</h3><div><label class="field" for="profile-name">Имя</label><input id="profile-name" name="name" value="${esc(u.name)}" minlength="2" maxlength="80" required></div><div><label class="field" for="profile-phone">${u.hasPhone?'Новый номер телефона':'Номер телефона'}</label><input id="profile-phone" name="phone" type="tel" autocomplete="off" placeholder="${u.hasPhone?'Оставьте пустым, чтобы сохранить прежний':'+7 7XX XXX XX XX'}" minlength="10" maxlength="30"${u.hasPhone?'':' required'}></div>${staff?`<div><label class="field" for="profile-bio">О себе</label><textarea id="profile-bio" name="bio" maxlength="500">${esc(u.bio||'')}</textarea></div>`:''}<div class="form-error" role="alert"></div><button class="btn">Сохранить изменения</button></form>`;
  else if(tab==='services'&&staff)body=`<div class="section-head"><div><h3>${admin?'Все услуги':'Ваши услуги'}</h3><p class="small">Цены и состав работ видны клиентам в каталоге.</p></div><button class="btn small" data-action="service-edit">${icon('plus')} Добавить</button></div>${accountData.services.length?`<div class="table-wrap"><table class="manage-table"><thead><tr><th>Услуга</th><th>Цена</th><th>Статус</th><th>Действия</th></tr></thead><tbody>${accountData.services.map(s=>`<tr><td><strong>${esc(s.title)}${s.demo?' · Без выезда':''}</strong><p>${esc(s.provider)} · ${esc(s.city)}</p></td><td>${money(s.price)}</td><td><span class="status ${s.active?'verified':''}">${s.active?'Активна':'Скрыта'}</span></td><td><div class="table-actions"><button class="btn small secondary" data-action="service-edit" data-id="${s.id}">Изменить</button><button class="btn small secondary" data-action="service-active" data-id="${s.id}" data-active="${!s.active}">${s.active?'Скрыть':'Показать'}</button>${admin?deleteButton('delete-service', s, s.title):''}</div></td></tr>`).join('')}</tbody></table></div>`:empty('Пока нет услуг','Создайте первое предложение после проверки профиля.')}`;
  else if(tab==='users'&&admin)body=`<div class="section-head"><h3>Клиенты и исполнители</h3><span class="small muted">${accountData.users.length} пользователей</span></div><div class="table-wrap"><table class="manage-table"><thead><tr><th>Профиль</th><th>Пользователь</th><th>Роль</th><th>Проверка</th><th>Действия</th></tr></thead><tbody>${accountData.users.map(p=>`<tr><td>№${p.id}</td><td><strong>${esc(p.name)}</strong><p>${esc(p.city)}${p.demo?' · Пример профиля':''}</p></td><td>${{user:'Клиент',master:'Клинер',admin:'Администратор'}[p.role]}</td><td>${p.role==='master'?`<span class="status ${esc(p.verificationStatus)}">${statusLabel[p.verificationStatus]||'На проверке'}</span>`:'—'}</td><td>${userActions(p)}</td></tr>`).join('')}</tbody></table></div>`;
  else body=`<div class="row between" style="margin-bottom:22px"><h3>${admin?'Заказы':staff?'Входящие заявки':'Мои заказы'}</h3><select id="order-filter" aria-label="Фильтр заказов" style="width:auto;min-height:36px;font-size:12px"><option value="all">Все статусы</option><option value="pending">Ожидают</option><option value="confirmed">Подтверждены</option><option value="completed">Выполнены</option><option value="cancelled">Отменены</option></select></div>${admin?orderGroups():''}<div id="orders-list">${orderList(accountData.bookings)||empty('Здесь будут ваши заказы',staff?'Новые заявки появятся после оформления клиентом.':'Выберите уборку — и освободите день для себя.',!staff?'<a class="btn" href="#/services">Выбрать услугу</a>':'')}</div>`;
  return `<div class="container dashboard"><div class="page-heading dashboard-top"><div><div class="eyebrow">${admin?'Управление CleanLink':staff?'Кабинет исполнителя':'Кабинет клиента'}</div><h1>Здравствуйте, <span class="serif">${esc(u.name.split(' ')[0])}.</span></h1><p>${staff?'Здесь можно проверить заявки и обновить их статус.':'Здесь хранятся ваши заявки и история уборок.'}</p></div><button class="btn secondary small" data-action="logout">${icon('logout')} Выйти</button></div>${staff&&u.role==='master'&&u.verificationStatus!=='verified'?'<div class="notice">Ваш профиль ожидает допуска администратора. Заполните информацию о себе в профиле; публикация услуг станет доступна после проверки.</div>':''}${admin?adminOverview(accountData.stats):personalOverview(staff)}<nav class="dashboard-tabs" aria-label="Разделы кабинета">${[['orders','Заказы'],...(staff?[['services','Услуги']]:[]),...(admin?[['users','Пользователи'],['analytics','Аналитика']]:[]),...((u.demo||admin)?[['reviews','Отзывы']]:[]),...(walletTab?[['wallet',admin?'Комиссии':'Баланс']]:[]),['profile','Профиль']].map(([key,label])=>`<button data-action="account-tab" data-tab="${key}" class="${tab===key?'active':''}">${label}</button>`).join('')}</nav>${body}</div>`;
}
export function bindDashboard(){
  const reportDay = $('#commission-date');
  if (reportDay) reportDay.onchange = () => {
    if (reportDay.value && reportDay.validity.valid) location.hash = '/account?tab=wallet&day=' + reportDay.value;
  };
  if (state.user?.role === 'master' && accountData.wallet?.enabled) bindWallet();
  const filter=$('#order-filter');
  if (filter) {
    const groups = document.querySelectorAll('.order-groups button');
    let selected = 'all';
    function renderList() {
      const matching = accountData.bookings.filter(b=>filter.value==='all'||b.status===filter.value);
      const list = matching.filter(b=>selected==='all'||(b.reportFeeMinor>0)===(selected==='with-fee'));
      $('#orders-list').innerHTML=orderList(list)||empty('Таких заказов пока нет','Снимите фильтр комиссии или измените статус.');
    }
    filter.onchange=renderList;
    for (const button of groups) button.onclick=()=>{
      selected=selected===button.dataset.group ? 'all' : button.dataset.group;
      for (const item of groups) item.setAttribute('aria-pressed',String(item.dataset.group===selected));
      renderList();
    };
  }
  const form=$('#profile-form');if(form)form.onsubmit=async event=>{event.preventDefault();const button=$('button',form);button.disabled=true;try{const result=await api('/auth/me',{method:'PATCH',body:Object.fromEntries(new FormData(form))});state.user=result.user;form.elements.phone.value='';window.dispatchEvent(new Event('user-changed'));window.dispatchEvent(new Event('refresh-page'));toast('Профиль сохранён');}catch(error){formError(form,error);}finally{button.disabled=false;}};
}
export function openReview(id){const el=dialog('Ваше впечатление','Оценка поможет другим выбрать исполнителя.',`<form id="review-form" class="stack"><div><label class="field" for="review-rating">Оценка</label><select id="review-rating" name="rating">${[5,4,3,2,1].map(n=>`<option value="${n}">${n} из 5</option>`).join('')}</select></div><div><label class="field" for="review-text">Что понравилось или можно улучшить?</label><textarea id="review-text" name="text" minlength="5" maxlength="1000" required></textarea></div><div class="form-error" role="alert"></div><button class="btn">Сохранить отзыв</button></form>`);const form=$('#review-form',el);form.onsubmit=async e=>{e.preventDefault();$('button',form).disabled=true;try{const f=new FormData(form);await api(`/services/${id}/reviews`,{method:'POST',body:{rating:Number(f.get('rating')),text:f.get('text')}});closeDialog();toast('Спасибо! Ваш отзыв сохранён.');window.dispatchEvent(new Event('refresh-page'));}catch(error){formError(form,error);$('button',form).disabled=false;}};}
export function editService(id){
  const s=accountData.services.find(x=>x.id===Number(id))||{};const el=dialog(s.id?'Настройки услуги':'Новая услуга','Чёткий состав работ помогает клиенту сделать выбор.',`<form class="form-grid" id="service-form"><div class="full"><label class="field" for="service-title">Название</label><input id="service-title" name="title" value="${esc(s.title||'')}" minlength="3" maxlength="120" required></div><div><label class="field" for="service-category">Категория</label><select id="service-category" name="category">${state.categories.map(c=>`<option value="${esc(c.slug)}" ${c.slug===s.category?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div><div><label class="field" for="service-city">Город</label><input id="service-city" name="city" value="${esc(s.city||state.user.city||'Алматы')}" required></div>${state.user.role==='admin'&&!s.id?`<div class="full"><label class="field" for="service-master">Исполнитель</label><select id="service-master" name="masterId" required><option value="">Выберите клинера</option>${accountData.users.filter(u=>u.role==='master'&&u.verificationStatus==='verified').map(u=>`<option value="${u.id}">${esc(u.name)}${u.demo?' · Пример профиля':''}</option>`).join('')}</select></div>`:''}<div><label class="field" for="service-price">Цена до 40 м², ₸</label><input id="service-price" name="price" type="number" min="1000" max="1000000" value="${s.price||5000}" required></div><div><label class="field" for="service-extra">Доплата за м² сверх 40, ₸</label><input id="service-extra" name="extraRate" type="number" min="0" max="10000" value="${s.extraRate||0}" required></div><div><label class="field" for="service-duration">Базовая длительность, минуты</label><input id="service-duration" name="durationMinutes" type="number" min="30" max="660" step="30" value="${s.durationMinutes||120}" required></div><div><label class="field" for="service-provider">Название профиля / компании</label><input id="service-provider" name="provider" maxlength="80" value="${esc(s.provider||state.user.name)}"></div><div class="full"><label class="field" for="service-desc">Краткое описание</label><textarea id="service-desc" name="desc" maxlength="300" required>${esc(s.desc||'')}</textarea></div><div class="full"><label class="field" for="service-full">Подробности</label><textarea id="service-full" name="fullDesc" maxlength="4000">${esc(s.fullDesc||'')}</textarea></div><div><label class="field" for="service-included">Что входит · по одному пункту на строку</label><textarea id="service-included" name="included" maxlength="2000">${esc((s.included||[]).join('\n'))}</textarea></div><div><label class="field" for="service-excluded">Что не входит</label><textarea id="service-excluded" name="excluded" maxlength="2000">${esc((s.excluded||[]).join('\n'))}</textarea></div><div class="form-error full" role="alert"></div><button class="btn full">Сохранить услугу</button></form>`,true);const form=$('#service-form',el);form.onsubmit=async e=>{e.preventDefault();const button=$('button',form);button.disabled=true;try{const d=Object.fromEntries(new FormData(form));for(const k of ['price','extraRate','durationMinutes','masterId'])if(d[k]!==undefined)d[k]=Number(d[k]);d.duration=minutes(d.durationMinutes);await api('/services'+(s.id?'/'+s.id:''),{method:s.id?'PUT':'POST',body:d});closeDialog();toast('Услуга сохранена');window.dispatchEvent(new Event('refresh-page'));}catch(error){formError(form,error);button.disabled=false;}};
}
export async function accountAction(action,d){
  if(action==='logout'){await api('/auth/logout',{method:'POST',body:{}});state.user=null;state.csrf='';state.notifications=[];window.dispatchEvent(new Event('user-changed'));location.hash='/';return true;}
  if (action === 'wallet-check' || action === 'wallet-resume') { await walletAction(action, d); return true; }
  if(action==='review'){openReview(d.id);return true;}
  if(action==='service-edit'){editService(d.id);return true;}
  if(action==='account-tab'){location.hash='/account?tab='+d.tab;return true;}
  if (action === 'delete-user' || action === 'delete-service') {
    const deletingUser = action === 'delete-user';
    const item = (deletingUser ? accountData.users : accountData.services).find(entry => entry.id === Number(d.id));
    if (!item || state.user?.role !== 'admin') return false;
    const title = deletingUser ? `Удалить аккаунт «${item.name}»?` : `Удалить услугу «${item.title}»?`;
    let message = 'Услуга исчезнет из каталога и кабинета. Существующие заказы и отзывы сохранятся.';
    if (deletingUser) {
      message = 'Вход в аккаунт будет отключён. История заказов сохранится.';
      if (item.role === 'master') message += ' Услуги клинера исчезнут из каталога.';
    }
    confirmAction(title,message,async()=>{
      await api(deletingUser ? `/admin/users/${item.id}` : `/services/${item.id}`, {method:'DELETE'});
      toast(deletingUser ? 'Аккаунт удалён' : 'Услуга удалена');
      window.dispatchEvent(new Event('refresh-page'));
    }, {danger:true});
    return true;
  }
  const operations={
    status:{title:d.status==='cancelled'?'Отменить заказ?':d.status==='completed'?'Завершить уборку?':'Подтвердить заказ?',message:d.status==='confirmed' && Number(d.commission)>0 ? `С ${d.demoCommission === 'true' ? 'виртуального баланса' : 'баланса клинера'} спишется ${walletMoney(d.commission)}. При отмене заказа комиссия вернётся.` : 'Клиент и исполнитель увидят новый статус в своих кабинетах.',path:`/bookings/${d.id}/status`,body:{status:d.status}},
    payment:{title:'Оплата получена?',message:'Подтвердите, что клиент уже рассчитался за уборку. Это отметка учёта, а не списание денег.',path:`/bookings/${d.id}/payment`,body:{}},
    verify:{title:d.status==='verified'?'Допустить исполнителя?':'Отклонить профиль?',message:d.status==='verified'?'Подтвердите, что проверка профиля завершена. Услуги исполнителя станут доступны клиентам.':'Предложения исполнителя исчезнут из публичного каталога. История заказов сохранится.',path:`/admin/users/${d.id}/verification`,body:{status:d.status}},
    'service-active':{title:d.active==='true'?'Показать услугу?':'Скрыть услугу?',message:'Существующие заказы и отзывы сохранятся.',path:`/services/${d.id}/active`,body:{active:d.active==='true'}},
  };
  const op=operations[action];if(!op)return false;
  confirmAction(op.title,op.message,async()=>{await api(op.path,{method:'PATCH',body:op.body});toast('Изменения сохранены');window.dispatchEvent(new Event('refresh-page'));});return true;
}
