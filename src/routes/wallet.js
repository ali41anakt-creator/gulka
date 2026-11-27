const express = require('express');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const config = require('../config');
const { HttpError, int, wrap } = require('../utils');
const { authRequired, requireRole } = require('../middleware/auth');
const provider = require('../freedom-pay');
const { COMMISSION_PERCENT, applyPayment, summary } = require('../wallet');

const router = express.Router();
const MIN_TOPUP = 1;
const MAX_TOPUP = 1000000;
const form = express.urlencoded({ extended: false, limit: '20kb', parameterLimit: 120 });
const gatewayLimit = rateLimit({
  windowMs: 60_000, max: 30, keyGenerator: req => String(req.user.id), standardHeaders: true, legacyHeaders: false,
  message: { error: 'Слишком много запросов по оплате. Попробуйте через минуту.' },
});

function topupId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) {
    throw new HttpError(400, 'Некорректный номер пополнения');
  }
  return value;
}

async function callbackTopup(script, req) {
  if (!req.is('application/x-www-form-urlencoded') || Object.keys(req.query).length) {
    throw new HttpError(400, 'Некорректный формат уведомления');
  }
  const fields = provider.callbackFields(script, req.body);
  const { rows: [topup] } = await db.query('SELECT * FROM wallet_topups WHERE id=$1', [topupId(fields.pg_order_id)]);
  if (!topup || provider.toMinor(fields.pg_amount) !== topup.amount_minor
    || (topup.provider_payment_id && topup.provider_payment_id !== fields.pg_payment_id)) {
    throw new HttpError(409, 'Платёж не соответствует пополнению');
  }
  return { topup, fields };
}

router.get('/return/:id', wrap(async (req, res) => {
  res.redirect(303, '/#/account?tab=wallet&topup=' + topupId(req.params.id));
}));

router.post('/freedom-pay/check', form, wrap(async (req, res) => {
  const { topup } = await callbackTopup('check', req);
  if (topup.status !== 'pending') throw new HttpError(409, 'Пополнение уже обработано');
  res.type('application/xml').send(provider.callbackResponse('check'));
}));

router.post('/freedom-pay/result', form, wrap(async (req, res) => {
  const { topup, fields } = await callbackTopup('result', req);
  if (!['0', '1'].includes(fields.pg_result)) throw new HttpError(400, 'Некорректный результат платежа');
  if (topup.status !== 'paid') {
    if (fields.pg_result === '0') {
      await applyPayment(topup.id, { providerId: fields.pg_payment_id, status: 'failed' });
    } else {
      const payment = await provider.paymentStatus({ ...topup, provider_payment_id: fields.pg_payment_id });
      if (payment.status !== 'paid') throw new HttpError(503, 'Оплата ещё проверяется');
      await applyPayment(topup.id, payment);
    }
  }
  res.type('application/xml').send(provider.callbackResponse('result'));
}));

router.use(authRequired, (_req, _res, next) => {
  if (!config.walletEnabled) return next(new HttpError(503, 'Пополнение баланса пока недоступно'));
  next();
});

router.get('/summary', requireRole('admin'), wrap(async (_req, res) => res.json(await summary())));

router.use(requireRole('master'));

router.get('/', wrap(async (req, res) => {
  const { rows: [data] } = await db.query(`SELECT
    COALESCE((SELECT balance_minor FROM cleaner_wallets WHERE master_id=$1), 0) AS balance,
    COALESCE((SELECT json_agg(entry) FROM (
      SELECT id, kind, amount_minor AS "amountMinor", booking_id AS "bookingId", created_at AS "createdAt"
      FROM wallet_entries WHERE master_id=$1 ORDER BY id DESC LIMIT 50
    ) entry), '[]') AS entries,
    COALESCE((SELECT json_agg(topup) FROM (
      SELECT id, status, amount_minor AS "amountMinor", created_at AS "createdAt"
      FROM wallet_topups WHERE master_id=$1 AND status<>'paid' ORDER BY created_at DESC LIMIT 10
    ) topup), '[]') AS topups`, [req.user.id]);
  res.json({ balanceMinor: Number(data.balance), entries: data.entries, topups: data.topups,
    commissionPercent: COMMISSION_PERCENT, topupMin: MIN_TOPUP, topupMax: MAX_TOPUP,
    canTopUp: req.user.verification_status === 'verified', testMode: config.freedomPay.testMode });
}));

async function startCheckout(topup) {
  if (topup.status !== 'pending') return { status: topup.status };
  if (topup.checkout_url) return { status: topup.status, checkoutUrl: topup.checkout_url };
  const checkout = await provider.openCheckout(topup.id, topup.amount_minor);
  const { rows: [saved] } = await db.query(`UPDATE wallet_topups
    SET provider_payment_id=$2, checkout_url=$3
    WHERE id=$1 AND (provider_payment_id IS NULL OR provider_payment_id=$2)
    RETURNING status, checkout_url`, [topup.id, checkout.providerId, checkout.url]);
  if (!saved) throw new HttpError(409, 'Платёж не соответствует пополнению');
  return { status: saved.status, ...(saved.status === 'pending' && { checkoutUrl: saved.checkout_url }) };
}

router.post('/topups', gatewayLimit, wrap(async (req, res) => {
  if (req.user.verification_status !== 'verified') throw new HttpError(403, 'Пополнение доступно после проверки профиля');
  const id = topupId(req.body?.id);
  const amount = int(req.body?.amount, { min: MIN_TOPUP, max: MAX_TOPUP, field: 'Сумма пополнения' }) * 100;
  const topup = await db.transaction(async client => {
    const locked = await client.query(`SELECT id FROM users WHERE id=$1
      AND role='master' AND verification_status='verified' FOR UPDATE`, [req.user.id]);
    if (!locked.rowCount) throw new HttpError(403, 'Пополнение доступно после проверки профиля');
    await client.query('INSERT INTO wallet_topups(id, master_id, amount_minor) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [id, req.user.id, amount]);
    const { rows: [saved] } = await client.query('SELECT * FROM wallet_topups WHERE id=$1 AND master_id=$2', [id, req.user.id]);
    if (!saved || saved.amount_minor !== amount) throw new HttpError(409, 'Номер пополнения уже использован');
    return saved;
  });
  res.json(await startCheckout(topup));
}));

router.post('/topups/:id/:action', gatewayLimit, wrap(async (req, res) => {
  const { rows: [topup] } = await db.query('SELECT * FROM wallet_topups WHERE id=$1 AND master_id=$2',
    [topupId(req.params.id), req.user.id]);
  if (!topup) throw new HttpError(404, 'Пополнение не найдено');
  if (req.params.action === 'resume') {
    if (req.user.verification_status !== 'verified') throw new HttpError(403, 'Пополнение доступно после проверки профиля');
    return res.json(await startCheckout(topup));
  }
  if (req.params.action !== 'check') throw new HttpError(404, 'Маршрут не найден');
  const status = topup.status === 'pending' ? await applyPayment(topup.id, await provider.paymentStatus(topup)) : topup.status;
  res.json({ status });
}));

module.exports = router;
