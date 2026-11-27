const db = require('./db');
const { HttpError } = require('./utils');

const COMMISSION_PERCENT = 10;
const commissionFor = price => Math.max(0, price) * COMMISSION_PERCENT;

async function recordEntry(client, { masterId, amount, kind, bookingId = null, topupId = null }) {
  await client.query('INSERT INTO cleaner_wallets(master_id) VALUES($1) ON CONFLICT DO NOTHING', [masterId]);
  const result = await client.query(`UPDATE cleaner_wallets SET balance_minor = balance_minor + $2::bigint
    WHERE master_id = $1 AND balance_minor + $2::bigint >= 0 RETURNING balance_minor`, [masterId, amount]);
  if (!result.rowCount) {
    const commission = (Math.abs(amount) / 100).toLocaleString('ru-RU');
    throw new HttpError(409, `Для подтверждения заказа нужно ${commission} ₸. Пополните баланс и попробуйте снова.`);
  }
  await client.query(`INSERT INTO wallet_entries(master_id, amount_minor, kind, booking_id, topup_id)
    VALUES ($1, $2, $3, $4, $5)`, [masterId, amount, kind, bookingId, topupId]);
}

async function applyPayment(id, payment) {
  return db.transaction(async client => {
    const { rows: [topup] } = await client.query('SELECT * FROM wallet_topups WHERE id=$1 FOR UPDATE', [id]);
    if (!topup || (topup.provider_payment_id && topup.provider_payment_id !== payment.providerId)) {
      throw new HttpError(409, 'Платёж не соответствует пополнению');
    }
    if (topup.status === 'paid' || payment.status === 'pending') return topup.status;
    await client.query('UPDATE wallet_topups SET status=$2, provider_payment_id=$3 WHERE id=$1',
      [id, payment.status, payment.providerId]);
    if (payment.status === 'paid') {
      await recordEntry(client, { masterId: topup.master_id, amount: topup.amount_minor, kind: 'topup', topupId: id });
    }
    return payment.status;
  });
}

async function summary() {
  const { rows: [result] } = await db.query(`SELECT
    COALESCE((SELECT SUM(balance_minor) FROM cleaner_wallets), 0) AS "balances",
    COALESCE((SELECT SUM(amount_minor) FROM wallet_topups WHERE status='paid'), 0) AS "topups",
    COALESCE(SUM(commission_minor) FILTER (WHERE status='completed'), 0) AS "earned",
    COALESCE(SUM(commission_minor) FILTER (WHERE status='confirmed'), 0) AS "reserved"
    FROM bookings`);
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, Number(value)]));
}

module.exports = { COMMISSION_PERCENT, commissionFor, recordEntry, applyPayment, summary };
