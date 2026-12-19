import {state,$,esc,icon,api,toast,empty,card,dialog,closeDialog} from './lib.js';
import {header,footer,home,catalog,detail,info,how,faq,favorites} from './pages.js';
import {openBooking} from './booking.js';
import {openAuth,dashboard,bindDashboard,accountAction} from './account.js';

import {toggleFavorite, favoriteCount, hasFavorite, syncFavorites, FAVORITES_KEY} from './favorites.js';

import {bindEstimate, priceList, contacts, companyResults} from './market.js';

if (/^\/services\/\d+$/.test(location.pathname)) {
  history.replaceState(null,'','/' + (location.hash || '#' + location.pathname));
}
let routeTicket=0, ready=false, initializing=false, notificationTimer, loadError;
function renderHeader(){ $('#header').innerHTML=header(); const current=(location.hash.slice(1)||'/').split('?')[0]; document.querySelectorAll('.desktop-nav a,.mobile-menu a,.favorites-link').forEach(a=>{const active=a.getAttribute('href')==='#'+current;a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');}); }
function connectionError(){
  $('#main').innerHTML=`<div class="container section" role="alert">${empty('Не удалось подключиться',loadError?.message||'Попробуйте подключиться ещё раз.','<div class="row error-actions"><button class="btn" data-action="retry">Повторить подключение</button><a class="btn secondary" href="#/faq">Вопросы и ответы</a></div>')}</div>`;
}
async function refreshData(){
  const [services,categories,reviews]=await Promise.all([api('/services'),api('/categories'),api('/reviews/latest')]);
  state.services=services;state.categories=categories;state.reviews=state.user?.demo?[]:reviews;
  const banner=$('#demo-banner');
  banner.hidden=!(state.settings.demo || state.user?.demo);
  banner.className='demo-banner';
  banner.textContent='Предпросмотр каталога · Без оплаты и выезда клинера.';
}
function bindCatalog(params){
  const form=$('#filters');$('#min-rating').value=params.get('minRating')||'';
  if (params.get('sort')==='price') $('#sort').value='price';
  const toggle=$('#toggle-filters');
  toggle.onclick=()=>{
    const show=form.classList.toggle('expanded');
    toggle.setAttribute('aria-expanded',String(show));
    toggle.textContent=show?'Скрыть фильтры':'Показать фильтры';
  };
  let timer;
  function update(){
    const values=Object.fromEntries(new FormData(form));const area=Number(values.area||40);
    const companies=companyResults(values);
    $('#company-results').innerHTML=companies;
    $('#cleaner-results').hidden=false;
    if (!Number.isInteger(area) || area<20 || area>300) {
      $('#result-count').textContent='Укажите от 20 до 300 м²';
      $('#catalog-results').innerHTML='';
      return;
    }
    let list=priceList(state.services,area).filter(s=>
      (!values.category||s.category===values.category)&&(!values.city||s.city===values.city)&&
      (!values.search||(s.title+' '+s.provider).toLocaleLowerCase('ru').includes(values.search.trim().toLocaleLowerCase('ru')))&&
      (!values.maxPrice||s.total<=Number(values.maxPrice))&&(!values.minRating||s.rating>=Number(values.minRating)));
    const sort=$('#sort').value;if(sort==='price')values.sort='price';else list.sort((a,b)=>a.id-b.id);if(sort==='rating')list.sort((a,b)=>b.rating-a.rating);
    $('#cleaner-results').hidden=!!companies && !list.length;
    $('#result-count').textContent=`Найдено предложений: ${list.length}`;
    $('#catalog-results').innerHTML=list.map(s=>card(s,area)).join('')||(!companies ? empty('Ничего не нашлось','Измените фильтры или попробуйте другой запрос.') : '');
    const query=new URLSearchParams(Object.entries(values).filter(([,v])=>v));history.replaceState(null,'','#/services'+(query.size?'?'+query:''));
  }
  form.oninput=()=>{clearTimeout(timer);timer=setTimeout(update,120);};form.onchange=update;
  form.onsubmit=e=>e.preventDefault();form.onreset=()=>{setTimeout(()=>{for(const el of form.elements)if(el.name)el.value=el.name==='area'?'40':'';update();},0);};$('#sort').onchange=update;update();
}
async function route(){
  const ticket=++routeTicket;const [path,query='']=(location.hash.slice(1)||'/').split('?');const params=new URLSearchParams(query);
  closeDialog();$('#main').innerHTML='<div class="container loading"><span class="spinner"></span><p>Загружаем…</p></div>';
  if(!ready&&!['/about','/terms','/privacy','/how','/faq'].includes(path)){if(!initializing)connectionError();renderHeader();return;}
  try{
    let html;
    if(path==='/services'||path==='/catalog')html=catalog(params);
    else if(/^\/services\/\d+$/.test(path))html=detail(await api('/services/'+path.split('/')[2]),params);
    else if(path==='/contacts')html=contacts();
    else if(path==='/favorites')html=favorites();
    else if(path==='/account')html=await dashboard(params.get('tab')||'orders',params.get('day'));
    else if(path==='/about'||path==='/terms'||path==='/privacy')html=info(path.slice(1));
    else if(path==='/how')html=`<div class="container section">${how()}</div>`;
    else if(path==='/faq')html=`<div class="container">${faq()}</div>`;
    else if(path==='/')html=home();
    else html=`<div class="container section">${empty('Такой страницы нет','Вернитесь в каталог — там найдётся что-то подходящее.','<a class="btn" href="#/services">Открыть каталог</a>')}</div>`;
    if(ticket!==routeTicket)return;$('#main').innerHTML=html;
    const titles={'/':'Уборка квартир и офисов в Алматы','/contacts':'Контакты клининговых компаний Алматы','/services':'Услуги','/catalog':'Услуги','/favorites':'Избранное','/account':'Личный кабинет','/about':'О площадке','/how':'Как это работает','/faq':'Вопросы и ответы','/terms':'Условия заказа','/privacy':'Данные и конфиденциальность'};
    document.title=(titles[path]||(/^\/services\/\d+$/.test(path)?'Услуга':'Страница не найдена'))+' — CleanLink';
    if(path==='/services'||path==='/catalog')bindCatalog(params);
    if(path==='/account')bindDashboard();
    if(path==='/')bindEstimate();
    window.scrollTo({top:0,behavior:'instant'});renderHeader();$('#main').focus({preventScroll:true});
  }catch(error){if(ticket!==routeTicket)return;$('#main').innerHTML=`<div class="container section">${empty(error.status===404?'Услуга не найдена':'Не удалось загрузить страницу',error.message,'<button class="btn" data-action="retry">Попробовать снова</button>')}</div>`;}
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action]');if(!button)return;const d=button.dataset;
  try{
    if(d.action==='favorite'){const result=toggleFavorite(Number(d.id));updateFavoriteUI();toast(result.saved?(result.active?'Услуга добавлена в избранное':'Услуга удалена из избранного'):'Список изменён, но браузер не разрешил сохранить его после закрытия страницы.',!result.saved);return;}
    if(d.action==='close'){closeDialog();return;}
    if(d.action==='login'){openAuth(false);return;}
    if(d.action==='register'){openAuth(true);return;}
    if(d.action==='join'){if(state.user){location.hash='/account';toast(state.user.role==='user'?'Для работы клинером зарегистрируйте отдельный профиль исполнителя.':'Управляйте услугами в своём кабинете.');}else openAuth(true,true);return;}
    if(d.action==='book'){await openBooking(Number(d.id));return;}
    if(d.action==='menu'){const menu=$('#mobile-menu');menu.hidden=!menu.hidden;button.setAttribute('aria-expanded',String(!menu.hidden));button.setAttribute('aria-label',menu.hidden?'Открыть меню':'Закрыть меню');return;}
    if(d.action==='retry'){button.disabled=true;await init();return;}
    if(d.action==='notifications'){
      state.notifications=await api('/notifications');
      dialog('Что нового', 'Обновления по вашим заказам',state.notifications.length?state.notifications.map(n=>`<div class="notification ${n.isRead?'':'unread'}">${esc(n.message)}<time>${new Date(n.createdAt).toLocaleString('ru-RU',{timeZone:'Asia/Almaty'})}</time></div>`).join(''):empty('Пока без новостей','Подтверждения и изменения заказов появятся здесь.'));
      await api('/notifications/read',{method:'PATCH',body:{}});state.notifications.forEach(n=>n.isRead=true);renderHeader();return;
    }
    await accountAction(d.action,d);
  }catch(error){toast(error.message,true);}
});
$('#dialog').addEventListener('click',event=>{if(event.target===$('#dialog')){const r=event.target.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeDialog();}});
document.addEventListener('keydown',event=>{if(event.key==='Escape'){const menu=$('#mobile-menu');if(menu&&!menu.hidden){menu.hidden=true;const button=$('[data-action="menu"]');button.setAttribute('aria-expanded','false');button.setAttribute('aria-label','Открыть меню');button.focus();}}});
function updateFavoriteUI(){
  document.querySelectorAll('[data-action="favorite"]').forEach(button=>{const active=hasFavorite(Number(button.dataset.id));button.classList.toggle('is-favorite',active);button.setAttribute('aria-pressed',String(active));button.setAttribute('aria-label',active?'Удалить из избранного':'Добавить в избранное');button.title=active?'Удалить из избранного':'Добавить в избранное';});
  document.querySelectorAll('.favorite-count').forEach(el=>{el.textContent=favoriteCount();el.hidden=!favoriteCount();});
  if((location.hash.split('?')[0])==='#/favorites'){const focused=document.activeElement;const id=focused?.dataset?.id;$('#main').innerHTML=favorites();if(id){const next=$('[data-action="favorite"]')||$('.favorites-page .btn');next?.focus();}}
}
window.addEventListener('storage',event=>{if(event.key===FAVORITES_KEY||event.key===null){syncFavorites();updateFavoriteUI();}});
window.addEventListener('hashchange',route);
window.addEventListener('login-needed',event=>openAuth(false,false,()=>openBooking(event.detail)));
window.addEventListener('user-changed',async()=>{renderHeader();try{await refreshData();if(!state.user&&location.hash==='#/')await route();if(state.user)state.notifications=await api('/notifications');renderHeader();}catch{}});
window.addEventListener('refresh-page',async()=>{try{await refreshData();await route();}catch(error){toast(error.message,true);}});
async function notifications(){if(!state.user||document.hidden)return;try{state.notifications=await api('/notifications');renderHeader();}catch(error){if(error.status===401){state.user=null;state.csrf='';await refreshData();await route();}}}
async function init(){
  if(initializing)return;initializing=true;
  renderHeader();$('#footer').innerHTML=footer();
  try{
    state.settings=await api('/config');
    try{const session=await api('/auth/me');state.user=session.user;state.csrf=session.csrf;}catch(error){if(error.status!==401)throw error;state.user=null;state.csrf='';}
    await refreshData();ready=true;loadError=null;await notifications();await route();
    if(!notificationTimer)notificationTimer=setInterval(notifications,30000);
  }catch(error){ready=false;loadError=error;const path=(location.hash.slice(1)||'/').split('?')[0];if(['/about','/terms','/privacy','/how','/faq'].includes(path))await route();else connectionError();}
  finally{initializing=false;}
}
init();
