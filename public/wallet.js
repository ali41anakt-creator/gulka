import { $, esc, statusLabel, simulationFees, api, confirmAction, dateLabel, empty, formError, icon, money, toast } from './lib.js';

export const walletMoney = minor => money(Number(minor) / 100);

const labels = {
  topup: 'Пополнение через Freedom Pay',
  commission: 'Комиссия за заказ',
  commission_refund: 'Возврат комиссии',
};

const walletRefresh = () => window.dispatchEvent(new Event('refresh-page'));

export function walletPanel(wallet) {
  const { balanceMinor, topupMin, topupMax, canTopUp, commissionPercent, demo, testMode, topups, entries } = wallet;
  return `
    <div class="wallet-overview">
      <div class="stat"><p>${demo ? 'Виртуальный баланс' : 'Доступно для заказов'}</p><strong>${walletMoney(balanceMinor)}</strong></div>
      <p>При подтверждении заказа списывается ${commissionPercent}% от стоимости уборки. Если заказ отменят, комиссия вернётся на баланс.</p>
    </div>
    ${demo ? '<p class="notice">Здесь можно проверить расчёт комиссии. Деньги с карты не списываются.</p>'
      : testMode ? '<p class="notice">Платёжная система работает в режиме проверки.</p>' : ''}
    ${canTopUp ? `
      <form class="profile-form stack" id="wallet-topup">
        <h3>${demo ? 'Пополнить виртуальный баланс' : 'Пополнить через Freedom Pay'}</h3>
        <div><label class="field" for="wallet-amount">Сумма, ₸</label>
          <input id="wallet-amount" name="amount" type="number" inputmode="numeric" min="${topupMin}" max="${topupMax}" step="1" placeholder="Например, 5 000" required>
        </div>
        <div class="form-error" role="alert"></div>
        <button class="btn">${icon('wallet')} ${demo ? 'Пополнить без списания' : 'Перейти к оплате'}</button>
      </form>` : '<p class="notice">Пополнение станет доступно после проверки профиля.</p>'}
    ${topups.length ? `<section class="wallet-section">
      <h3>Последние попытки пополнения</h3>
      <div class="table-wrap"><table class="manage-table">
        <thead><tr><th scope="col">Дата</th><th scope="col">Сумма</th><th scope="col">Статус</th></tr></thead>
        <tbody>${topups.map(topup => `<tr>
          <td>${dateLabel(topup.createdAt)}</td><td>${walletMoney(topup.amountMinor)}</td>
          <td>${topup.status === 'failed' ? 'Оплата не прошла' : `<span>Ожидает оплаты</span>
            <div class="table-actions">
              ${canTopUp ? `<button class="btn small secondary" data-action="wallet-resume" data-id="${topup.id}">Продолжить оплату</button>` : ''}
              ${demo ? '' : `<button class="btn small secondary" data-action="wallet-check" data-id="${topup.id}">Проверить</button>`}
            </div>`}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>` : ''}
    <section class="wallet-section">
      <h3>Последние операции</h3>
      ${entries.length ? `<div class="table-wrap"><table class="manage-table">
        <thead><tr><th scope="col">Операция</th><th scope="col">Дата</th><th scope="col">Сумма</th></tr></thead>
        <tbody>${entries.map(entry => `<tr><td>${demo && entry.kind === 'topup' ? 'Виртуальное пополнение' : labels[entry.kind]}${entry.bookingId ? ` №${entry.bookingId}` : ''}</td>
          <td>${dateLabel(entry.createdAt)}</td><td>${entry.amountMinor > 0 ? '+' : ''}${walletMoney(entry.amountMinor)}</td></tr>`).join('')}</tbody>
      </table></div>` : empty('Операций пока нет', 'Пополнения и комиссии появятся здесь.')}
    </section>`;
}

function dailyGroup(orders, training, percent) {
  const rows = orders.filter(o => o.demo === training);
  if (!rows.length && training) return '';
  const valid = rows.filter(o => o.status !== 'cancelled');
  const waived = valid.filter(o => o.waived);
  const total = valid.reduce((sum, o) => sum + o.estimateMinor, 0);
  return `<section class="commission-group">
    <h4>${training ? 'Примеры заказов' : 'Заказы клиентов'} · ${rows.length}</h4>
    ${rows.length ? `<div class="commission-total">
      <span>${waived.length ? 'До льгот' : 'Расчёт без отмен'} · ${valid.length} из ${rows.length}</span>
      <strong>${walletMoney(total)}</strong></div>
      ${training ? simulationFees({ orders: valid.length, cancelled: 0, estimateMinor: total,
        waivedCount: waived.length, waivedMinor: waived.reduce((sum, o) => sum + o.estimateMinor, 0) }) : ''}
      <div class="table-wrap"><table class="manage-table commission-table">
        <thead><tr><th>Заказ</th><th>Услуга и клинер</th><th>Статус</th><th>Стоимость</th><th>${percent}%</th></tr></thead>
        <tbody>${rows.map(o => `<tr>
          <td><strong>№${o.id}</strong><p>${esc(o.time)}</p></td>
          <td>${esc(o.title || 'Уборка')}<p>${esc(o.provider || 'Не назначен')}</p><p>Уборка · ${esc(o.appointment)}</p></td>
          <td>${esc(statusLabel[o.status])}</td><td>${money(o.price)}</td>
          <td>${o.status === 'cancelled' ? `<s>${walletMoney(o.estimateMinor)}</s><p>0 ₸</p>`
            : o.waived ? `<strong>0 ₸</strong><p>Без комиссии</p>` : `<strong>${walletMoney(o.estimateMinor)}</strong>`}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<p>За эту дату заказов нет.</p>'}
  </section>`;
}

export function commissionPanel({ day, percent, orders }, summary) {
  return `<section class="daily-report">
    <h3>Комиссии · ${percent}%</h3>
    <div class="commission-date"><label for="commission-date">Дата создания · Алматы</label>
      <input type="date" id="commission-date" value="${esc(day)}">
      <a class="plain-link" href="#/account?tab=wallet">Сегодня</a>
    </div>
    <p>Расчёт предварительный. Отменённые заказы исключены из суммы. Списания с баланса показаны отдельно.</p>
    ${dailyGroup(orders, false, percent)}
    ${dailyGroup(orders, true, percent)}
    ${summary ? walletSummary(summary) : '<p>Списание с баланса отключено.</p>'}
  </section>`;
}

function walletSummary(summary) {
  const metrics = [
    ['Комиссия с выполненных заказов', summary.earned],
    ['Комиссия по активным заказам', summary.reserved],
    ['Всего пополнено', summary.topups],
    ['Доступно на счетах клинеров', summary.balances],
  ];
  return `<section><h3>${summary.demo ? 'Виртуальный баланс · за всё время' : 'Операции по балансу · за всё время'}</h3>
    <div class="stats">${metrics.map(([label, amount]) => `<div class="stat"><p>${label}</p><strong>${walletMoney(amount)}</strong></div>`).join('')}</div>
  </section>`;
}

function handlePayment(result) {
  if (result.demoCheckout) {
    const { id, amountMinor } = result.demoCheckout;
    confirmAction('Пополнить виртуальный баланс?',
      `Зачислим ${walletMoney(amountMinor)} без списания с карты.`, async () => {
        const payment = await api(`/wallet/topups/${encodeURIComponent(id)}/simulate`, { method: 'POST', body: {} });
        handlePayment(payment);
      });
    return;
  }
  if (result.checkoutUrl) {
    location.assign(result.checkoutUrl);
    return;
  }
  if (result.status === 'paid') toast(result.demo ? 'Виртуальный баланс пополнен' : 'Баланс пополнен');
  else if (result.status === 'failed') toast('Оплата не прошла', true);
  else toast('Подтверждение оплаты пока не получено');
  walletRefresh();
}

export function bindWallet() {
  const form = $('#wallet-topup');
  let attempt;
  if (form) form.onsubmit = async event => {
    event.preventDefault();
    const button = $('button', form);
    const amount = Number(new FormData(form).get('amount'));
    if (attempt?.amount !== amount) attempt = { id: crypto.randomUUID(), amount };
    button.disabled = true;
    $('.form-error', form).textContent = '';
    try { handlePayment(await api('/wallet/topups', { method: 'POST', body: attempt })); }
    catch (error) { formError(form, error); }
    finally { button.disabled = false; }
  };

  const params = new URLSearchParams(location.hash.split('?')[1]);
  const topup = params.get('topup');
  if (params.get('tab') === 'wallet' && /^[0-9a-f-]{36}$/.test(topup || '')) {
    history.replaceState(null, '', '#/account?tab=wallet');
    walletAction('wallet-check', { id: topup }).catch(error => toast(error.message, true));
  }
}

export async function walletAction(action, { id }) {
  const method = { 'wallet-check': 'check', 'wallet-resume': 'resume' }[action];
  if (!method) return;
  const button = document.activeElement;
  if (button instanceof HTMLButtonElement) button.disabled = true;
  try { handlePayment(await api(`/wallet/topups/${encodeURIComponent(id)}/${method}`, { method: 'POST', body: {} })); }
  finally { if (button instanceof HTMLButtonElement) button.disabled = false; }
}
