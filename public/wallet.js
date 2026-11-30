import { $, api, confirmAction, dateLabel, empty, formError, icon, money, toast } from './lib.js';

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
      <div class="stat"><p>${demo ? 'Тестовый баланс' : 'Доступно для заказов'}</p><strong>${walletMoney(balanceMinor)}</strong></div>
      <p>При подтверждении заказа списывается ${commissionPercent}% от стоимости уборки. Если заказ отменят, комиссия вернётся на баланс.</p>
    </div>
    ${demo ? '<p class="notice">Имитация оплаты. Суммы используются для проверки комиссии.</p>'
      : testMode ? '<p class="notice">Тестовый режим оплаты</p>' : ''}
    ${canTopUp ? `
      <form class="profile-form stack" id="wallet-topup">
        <h3>${demo ? 'Пополнить тестовый баланс' : 'Пополнить через Freedom Pay'}</h3>
        <div><label class="field" for="wallet-amount">Сумма, ₸</label>
          <input id="wallet-amount" name="amount" type="number" inputmode="numeric" min="${topupMin}" max="${topupMax}" step="1" placeholder="Например, 5 000" required>
        </div>
        <div class="form-error" role="alert"></div>
        <button class="btn">${icon('wallet')} ${demo ? 'Имитировать оплату' : 'Перейти к оплате'}</button>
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
        <tbody>${entries.map(entry => `<tr><td>${demo && entry.kind === 'topup' ? 'Тестовое пополнение' : labels[entry.kind]}${entry.bookingId ? ` №${entry.bookingId}` : ''}</td>
          <td>${dateLabel(entry.createdAt)}</td><td>${entry.amountMinor > 0 ? '+' : ''}${walletMoney(entry.amountMinor)}</td></tr>`).join('')}</tbody>
      </table></div>` : empty('Операций пока нет', 'Пополнения и комиссии появятся здесь.')}
    </section>`;
}

export function commissionPanel(summary) {
  const metrics = [
    ['Комиссия с выполненных заказов', summary.earned],
    ['Комиссия по активным заказам', summary.reserved],
    ['Всего пополнено', summary.topups],
    ['Доступно на счетах клинеров', summary.balances],
  ];
  return `<section><h3>${summary.demo ? 'Тестовые комиссии' : 'Комиссии CleanLink'}</h3>
    <div class="stats">${metrics.map(([label, amount]) => `<div class="stat"><p>${label}</p><strong>${walletMoney(amount)}</strong></div>`).join('')}</div>
  </section>`;
}

function handlePayment(result) {
  if (result.demoCheckout) {
    const { id, amountMinor } = result.demoCheckout;
    confirmAction('Подтвердить имитацию оплаты?',
      `На тестовый баланс будет зачислено ${walletMoney(amountMinor)}.`, async () => {
        const payment = await api(`/wallet/topups/${encodeURIComponent(id)}/simulate`, { method: 'POST', body: {} });
        handlePayment(payment);
      });
    return;
  }
  if (result.checkoutUrl) {
    location.assign(result.checkoutUrl);
    return;
  }
  if (result.status === 'paid') toast(result.demo ? 'Тестовый баланс пополнен' : 'Баланс пополнен');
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
