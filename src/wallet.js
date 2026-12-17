const db = require('./db');
const { HttpError } = require('./utils');
const { walletMode, demoMasterIds } = require('./config');

const COMMISSION_PERCENT = 10;
const commissionFor = price => Math.max(0, price) * COMMISSION_PERCENT;

function modeFor(masterId, isDemo = false) {
  if (isDemo) return walletMode ? 'demo' : null;
  if (!masterId || (walletMode === 'demo' && !demoMasterIds.has(masterId))) return null;
  return walletMode;
}

async function recordEntry(client, { masterId, isDemo, amount, kind, bookingId = null, topupId = null }) {
  await client.query('INSERT INTO cleaner_wallets(master_id, is_demo) VALUES($1,$2) ON CONFLICT DO NOTHING', [masterId, isDemo]);
  const result = await client.query(`UPDATE cleaner_wallets SET balance_minor = balance_minor + $2::bigint
    WHERE master_id = $1 AND is_demo = $3 AND balance_minor + $2::bigint >= 0 RETURNING balance_minor`, [masterId, amount, isDemo]);
  if (!result.rowCount) {
    const commission = (Math.abs(amount) / 100).toLocaleString('ru-RU');
    throw new HttpError(409, `Для подтверждения заказа нужно ${commission} ₸. Пополните баланс и попробуйте снова.`);
  }
  await client.query(`INSERT INTO wallet_entries(master_id, is_demo, amount_minor, kind, booking_id, topup_id)
    VALUES ($1, $2, $3, $4, $5, $6)`, [masterId, isDemo, amount, kind, bookingId, topupId]);
}

async function applyPayment(id, payment, { isDemo = false, masterId = null } = {}) {
  return db.transaction(async client => {
    const { rows: [topup] } = await client.query(`SELECT * FROM wallet_topups
      WHERE id=$1 AND is_demo=$2 AND ($3::int IS NULL OR master_id=$3) FOR UPDATE`, [id, isDemo, masterId]);
    if (!topup || (topup.provider_payment_id && topup.provider_payment_id !== payment.providerId)) {
      throw new HttpError(409, 'Платёж не соответствует пополнению');
    }
    if (topup.status === 'paid' || payment.status === 'pending') return topup.status;
    await client.query('UPDATE wallet_topups SET status=$2, provider_payment_id=$3 WHERE id=$1',
      [id, payment.status, payment.providerId]);
    if (payment.status === 'paid') {
      await recordEntry(client, { masterId: topup.master_id, isDemo, amount: topup.amount_minor, kind: 'topup', topupId: id });
    }
    return payment.status;
  });
}

async function summary(isDemo) {
  const { rows: [result] } = await db.query(`SELECT
    COALESCE((SELECT SUM(balance_minor) FROM cleaner_wallets WHERE is_demo=$1), 0) AS "balances",
    COALESCE((SELECT SUM(amount_minor) FROM wallet_topups WHERE status='paid' AND is_demo=$1), 0) AS "topups",
    COALESCE(SUM(commission_minor) FILTER (WHERE status='completed'), 0) AS "earned",
    COALESCE(SUM(commission_minor) FILTER (WHERE status='confirmed'), 0) AS "reserved"
    FROM bookings WHERE commission_is_demo=$1`, [isDemo]);
  return Object.fromEntries(Object.entries(result).map(([key, value]) => [key, Number(value)]));
}

module.exports = { COMMISSION_PERCENT, commissionFor, modeFor, recordEntry, applyPayment, summary };
