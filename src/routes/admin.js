const router = require('express').Router();
const db = require('../db');
const { HttpError, wrap, id, str } = require('../utils');
const { authRequired, requireRole } = require('../middleware/auth');

const { COMMISSION_PERCENT, commissionFor } = require('../wallet');
router.use(authRequired, requireRole('admin'));

// A daily estimate is independent of wallet debits, refunds and settlement.
router.get('/commissions', wrap(async (req, res) => {
  const day = req.query.day;
  if (day !== undefined && (typeof day !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)
      || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day)) {
    throw new HttpError(400, 'Некорректная дата');
  }
  const { rows } = await db.query(`
    WITH period AS (SELECT COALESCE($1::date, (now() AT TIME ZONE 'Asia/Almaty')::date) AS day)
    SELECT p.day::text AS day, b.id, b.is_demo AS demo, b.status, b.price,
      b.demo_commission_waived AS waived,
      to_char(b.created_at AT TIME ZONE 'Asia/Almaty','HH24:MI') AS time,
      to_char(b.scheduled_at AT TIME ZONE 'Asia/Almaty','DD.MM.YYYY HH24:MI') AS appointment,
      coalesce(b.service_title, s.title) AS title, m.name AS provider
    FROM period p LEFT JOIN bookings b
      ON b.created_at >= (p.day::timestamp AT TIME ZONE 'Asia/Almaty')
      AND b.created_at < ((p.day + 1)::timestamp AT TIME ZONE 'Asia/Almaty')
    LEFT JOIN services s ON s.id=b.service_id
    LEFT JOIN users m ON m.id=b.master_id
    ORDER BY b.created_at DESC, b.id DESC`, [day || null]);
  const orders = rows.filter(r => r.id != null).map(({day, ...r}) => ({
    ...r, estimateMinor: commissionFor(r.price)
  }));
  res.json({ day: rows[0].day, percent: COMMISSION_PERCENT, orders });
}));

router.get('/stats', wrap(async (_req, res) => {
  const [users, services, bookings] = await Promise.all([
    db.query('SELECT is_demo, role, COUNT(*)::int AS n FROM users WHERE deleted_at IS NULL GROUP BY is_demo, role'),
    db.query(`SELECT COUNT(*)::int AS n FROM services s JOIN users u ON u.id=s.master_id
              WHERE NOT u.is_demo AND s.is_active AND s.deleted_at IS NULL AND u.deleted_at IS NULL`),
    db.query(`SELECT is_demo, status, count(*)::int AS n,
      count(*) FILTER (WHERE status='completed' AND payment_status='paid')::int AS paid,
      coalesce(sum(price) FILTER (WHERE status='completed' AND payment_status='paid'),0) AS revenue,
      coalesce(sum(price) FILTER (WHERE status<>'cancelled'),0) AS subtotal,
      coalesce(sum(price) FILTER (WHERE status<>'cancelled' AND demo_commission_waived),0) AS waived
      FROM bookings GROUP BY is_demo, status`),
  ]);
  function summarize(demo) {
    const rows = bookings.rows.filter(r => r.is_demo === demo);
    const sum = field => rows.reduce((total, row) => total + Number(row[field]), 0);
    return {
      users: Object.fromEntries(users.rows.filter(r => r.is_demo === demo).map(r => [r.role, r.n])),
      bookings: Object.fromEntries(rows.map(r => [r.status, r.n])),
      paid: sum('paid'), revenue: sum('revenue'),
      estimateMinor: commissionFor(sum('subtotal')), waivedMinor: commissionFor(sum('waived'))
    };
  }
  res.json({ ...summarize(false), services: services.rows[0].n, simulated: summarize(true) });
}));

router.get('/analytics', wrap(async (_req, res) => {
  // Use the same rolling window for both columns, including when a group is empty.
  const { rows } = await db.query(`
    SELECT g.simulated, count(b.id)::int AS orders, count(distinct b.user_id)::int AS customers,
      count(*) FILTER (WHERE b.status IN ('pending','confirmed'))::int AS active,
      count(*) FILTER (WHERE b.status='completed')::int AS completed,
      count(*) FILTER (WHERE b.status='cancelled')::int AS cancelled,
      count(*) FILTER (WHERE b.status='completed' AND b.payment_status='paid')::int AS paid,
      coalesce(sum(b.price) FILTER (WHERE b.status='completed' AND b.payment_status='paid'),0) AS volume,
      coalesce(sum(b.price) FILTER (WHERE b.status<>'cancelled'),0) AS subtotal,
      count(*) FILTER (WHERE b.status<>'cancelled' AND b.demo_commission_waived)::int AS "waivedCount",
      coalesce(sum(b.price) FILTER (WHERE b.status<>'cancelled' AND b.demo_commission_waived),0) AS "waivedSubtotal",
      (SELECT count(*)::int FROM reviews r JOIN users u ON r.user_id=u.id
        WHERE u.is_demo=g.simulated AND r.created_at >= now()-interval '30 days' AND r.created_at <= now()) AS reviews
    FROM (VALUES(false),(true)) AS g(simulated)
    LEFT JOIN bookings b ON b.is_demo=g.simulated
      AND b.created_at >= now()-interval '30 days' AND b.created_at <= now()
    GROUP BY g.simulated ORDER BY g.simulated`);
  const [clients, simulated] = rows.map(({simulated, waivedSubtotal, ...group}) => ({
    ...group, volume: Number(group.volume), subtotal: Number(group.subtotal),
    estimateMinor: commissionFor(Number(group.subtotal)), waivedMinor: commissionFor(Number(waivedSubtotal))
  }));
  res.json({ clients, simulated, percent: COMMISSION_PERCENT });
}));

router.get('/users', wrap(async (_req, res) => {
  const { rows } = await db.query(
    `SELECT id, is_demo AS demo, name, city, role, verification_status AS "verificationStatus",
            created_at AS "createdAt" FROM users WHERE deleted_at IS NULL ORDER BY id`);
  res.json(rows);
}));

router.patch('/users/:id/role', wrap(async (req, res) => {
  const uid = id(req.params.id);
  const role = str(req.body.role, { min: 1, max: 10, field: 'Роль' });
  if (!['user', 'master', 'admin'].includes(role)) throw new HttpError(400, 'Неизвестная роль');
  if (uid === req.user.id) throw new HttpError(400, 'Нельзя менять собственную роль');
  await db.transaction(async client => {
    const { rows: [user] } = await client.query('SELECT role FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [uid]);
    if (!user) throw new HttpError(404, 'Пользователь не найден');
    const active = await client.query("SELECT 1 FROM bookings WHERE (master_id=$1 OR user_id=$1) AND status IN ('pending','confirmed') LIMIT 1", [uid]);
    if (active.rowCount) throw new HttpError(409, 'Сначала завершите активные заказы пользователя');
    if (user.role === 'master' && role !== 'master'
      && (await client.query("SELECT to_regclass('wallet_topups') AS wallet")).rows[0].wallet) {
      const funds = await client.query(`SELECT 1 FROM cleaner_wallets WHERE master_id=$1 AND NOT is_demo AND balance_minor>0
        UNION ALL SELECT 1 FROM wallet_topups WHERE master_id=$1 AND NOT is_demo AND status='pending' LIMIT 1`, [uid]);
      if (funds.rowCount) throw new HttpError(409, 'У исполнителя есть остаток на балансе или пополнение в обработке');
    }
    await client.query("UPDATE users SET role=$1,token_version=token_version+1,verification_status=CASE WHEN $1='master' THEN 'pending' ELSE 'not_required' END WHERE id=$2", [role, uid]);
  });
  res.json({ ok: true });
}));

router.patch('/users/:id/verification', wrap(async (req, res) => {
  const uid = id(req.params.id);
  const status = str(req.body.status, { min: 1, max: 16, field: 'Статус проверки' });
  if (!['verified', 'rejected', 'pending'].includes(status)) throw new HttpError(400, 'Некорректный статус проверки');
  const r = await db.query(
    `UPDATE users SET verification_status=$1 WHERE id=$2 AND role='master' AND deleted_at IS NULL RETURNING id`, [status, uid]);
  if (!r.rowCount) throw new HttpError(404, 'Мастер не найден');
  res.json({ ok: true });
}));

router.delete('/users/:id', wrap(async (req, res) => {
  const uid = id(req.params.id);
  await db.transaction(async client => {
    const { rows: [user] } = await client.query('SELECT role FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [uid]);
    if (!user) throw new HttpError(404, 'Пользователь не найден');
    if (user.role === 'admin') throw new HttpError(403, 'Аккаунт администратора удалить нельзя');

    const active = await client.query(`SELECT 1 FROM bookings WHERE (user_id=$1 OR master_id=$1)
      AND status IN ('pending','confirmed') LIMIT 1`, [uid]);
    if (active.rowCount) throw new HttpError(409, 'Сначала завершите или отмените активные заказы пользователя');

    if ((await client.query("SELECT to_regclass('wallet_topups') AS wallet")).rows[0].wallet) {
      const funds = await client.query(`SELECT 1 FROM cleaner_wallets WHERE master_id=$1 AND NOT is_demo AND balance_minor>0
        UNION ALL SELECT 1 FROM wallet_topups WHERE master_id=$1 AND NOT is_demo AND status='pending' LIMIT 1`, [uid]);
      if (funds.rowCount) throw new HttpError(409, 'У клинера есть реальный остаток на балансе или пополнение в обработке');
    }

    // Keep the ID for orders, reviews and balance history. Remove the profile's sign-in details.
    await client.query(`UPDATE users SET deleted_at=now(), token_version=token_version+1,
          name=$2, email='deleted:' || id, password_hash='', phone=NULL, bio='', city='',
          verification_status='not_required' WHERE id=$1`, [uid, user.role === 'master' ? 'Удалённый клинер' : 'Удалённый клиент']);
    await client.query('DELETE FROM notifications WHERE user_id=$1', [uid]);
  });
  res.json({ ok: true });
}));

module.exports = router;
