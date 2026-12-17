const router = require('express').Router();
const db = require('../db');
const { HttpError, wrap, id, str } = require('../utils');
const { authRequired, requireRole } = require('../middleware/auth');

router.use(authRequired, requireRole('admin'));

router.get('/stats', wrap(async (_req, res) => {
  const [users, services, bookings, revenue] = await Promise.all([
    db.query('SELECT role, COUNT(*)::int AS n FROM users WHERE deleted_at IS NULL GROUP BY role'),
    db.query(`SELECT COUNT(*)::int AS n FROM services s LEFT JOIN users u ON u.id=s.master_id
              WHERE s.is_active AND s.deleted_at IS NULL AND u.deleted_at IS NULL`),
    db.query('SELECT status, COUNT(*)::int AS n FROM bookings GROUP BY status'),
    db.query(`SELECT COALESCE(SUM(price),0)::bigint AS total FROM bookings WHERE status='completed' AND payment_status='paid'`),
  ]);
  res.json({
    users: Object.fromEntries(users.rows.map((r) => [r.role, r.n])),
    services: services.rows[0].n,
    bookings: Object.fromEntries(bookings.rows.map((r) => [r.status, r.n])),
    revenue: Number(revenue.rows[0].total),
  });
}));

router.get('/users', wrap(async (_req, res) => {
  const { rows } = await db.query(
    `SELECT id, name, email, phone, city, bio, role, verification_status AS "verificationStatus",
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
