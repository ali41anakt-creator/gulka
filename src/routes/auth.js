const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('../config');
const db = require('../db');
const { HttpError, wrap, str, EMAIL_RE } = require('../utils');
const { authRequired, csrfFor, cookieFor } = require('../middleware/auth');

const sign = (user) =>
  jwt.sign({ sub: user.id, role: user.role, ver: user.token_version || 0 }, config.jwtSecret, { expiresIn: '12h' });
function sessionResponse(res, user, status = 200) {
  const token = sign(user);
  res.setHeader('Set-Cookie', cookieFor(token));
  res.status(status).json({ token, csrf: csrfFor(token), user: publicUser(user) });
}

const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, phone: u.phone, city: u.city,
  bio: u.bio, role: u.role, verificationStatus: u.verification_status,
});

// Заглушка-хэш, чтобы время ответа не выдавало существование email
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

function verificationHash(email, code) {
  return crypto.createHmac('sha256', config.jwtSecret).update(`${email}:${code}`).digest('hex');
}

const { sendVerificationCode } = require('../email');

router.post('/register', wrap(async (req, res) => {
  const name = str(req.body.name, { min: 2, max: 80, field: 'Имя' });
  const email = str(req.body.email, { min: 5, max: 160, field: 'Email' }).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Некорректный email');
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (password.length < 10 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new HttpError(400, 'Пароль: минимум 10 символов, максимум 72 байта');
  }
  const phone = str(req.body.phone ?? '', { max: 30, field: 'Телефон' }) || null;
  const city = str(req.body.city || 'Алматы', { min: 2, max: 60, field: 'Город' });
  // Администратором при регистрации стать нельзя
  const role = req.body.role === 'master' ? 'master' : 'user';

  const hash = await bcrypt.hash(password, 10);
  await db.transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    if ((await client.query('SELECT 1 FROM users WHERE email=$1', [email])).rowCount) {
      throw new HttpError(409, 'Пользователь с таким email уже существует');
    }
    const previous = await client.query('SELECT last_sent_at FROM email_verifications WHERE email=$1', [email]);
    if (previous.rowCount && Date.now() - new Date(previous.rows[0].last_sent_at).getTime() < 60_000) {
      throw new HttpError(429, 'Подождите минуту перед повторной отправкой кода');
    }
    const code = String(crypto.randomInt(100000, 1000000));
    await client.query(
      `INSERT INTO email_verifications(email,code_hash,name,password_hash,phone,city,role,expires_at,last_sent_at,attempts)
       VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '10 minutes',now(),0)
       ON CONFLICT(email) DO UPDATE SET code_hash=EXCLUDED.code_hash,name=EXCLUDED.name,password_hash=EXCLUDED.password_hash,
         phone=EXCLUDED.phone,city=EXCLUDED.city,role=EXCLUDED.role,expires_at=EXCLUDED.expires_at,last_sent_at=now(),attempts=0`,
      [email, verificationHash(email, code), name, hash, phone, city, role]);
    await sendVerificationCode(email, code);
  });
  res.status(202).json({ verificationRequired: true, email });
}));

router.post('/resend-email-code', wrap(async (req, res) => {
  const email = str(req.body.email, { min: 5, max: 160, field: 'Email' }).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Некорректный email');
  await db.transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    const pending = await client.query('SELECT last_sent_at FROM email_verifications WHERE email=$1', [email]);
    if (!pending.rowCount) throw new HttpError(400, 'Начните регистрацию заново, чтобы запросить код');
    if (Date.now() - new Date(pending.rows[0].last_sent_at).getTime() < 60_000) {
      throw new HttpError(429, 'Подождите минуту перед повторной отправкой кода');
    }
    const code = String(crypto.randomInt(100000, 1000000));
    await client.query(`UPDATE email_verifications SET code_hash=$1,expires_at=now()+interval '10 minutes',last_sent_at=now(),attempts=0 WHERE email=$2`, [verificationHash(email, code), email]);
    await sendVerificationCode(email, code);
  });
  res.json({ sent: true });
}));

router.post('/verify-email', wrap(async (req, res) => {
  const email = str(req.body.email, { min: 5, max: 160, field: 'Email' }).toLowerCase();
  const code = str(req.body.code, { min: 6, max: 6, field: 'Код' });
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'Введите шестизначный код из письма');
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    const pending = await client.query('SELECT * FROM email_verifications WHERE email=$1 FOR UPDATE', [email]);
    const record = pending.rows[0];
    if (!record || new Date(record.expires_at) < new Date()) {
      await client.query('COMMIT');
      throw new HttpError(400, 'Код истёк. Запросите новый код.');
    }
    const expected = Buffer.from(record.code_hash, 'hex');
    const actual = Buffer.from(verificationHash(email, code), 'hex');
    if (record.attempts >= 5 || !crypto.timingSafeEqual(expected, actual)) {
      await client.query('UPDATE email_verifications SET attempts=LEAST(attempts+1,5) WHERE email=$1', [email]);
      await client.query('COMMIT');
      throw new HttpError(400, record.attempts >= 4 ? 'Слишком много неверных кодов. Начните регистрацию заново.' : 'Неверный код подтверждения.');
    }
    const inserted = await client.query(
      `INSERT INTO users(name,email,phone,city,password_hash,role,verification_status)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,email,phone,city,bio,role,verification_status,token_version`,
      [record.name, email, record.phone, record.city, record.password_hash, record.role,
        record.role === 'master' ? 'pending' : 'not_required']);
    await client.query('DELETE FROM email_verifications WHERE email=$1', [email]);
    await client.query('COMMIT');
    sessionResponse(res, inserted.rows[0], 201);
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* transaction may already be committed */ }
    if (error.code === '23505') throw new HttpError(409, 'Пользователь с таким email уже существует');
    throw error;
  } finally { client.release(); }
}));

router.post('/login', wrap(async (req, res) => {
  const email = str(req.body.email, { min: 1, max: 160, field: 'Email' }).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const { rows } = await db.query('SELECT * FROM users WHERE email=$1 AND deleted_at IS NULL', [email]);
  const user = rows[0];
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Неверный email или пароль');
  sessionResponse(res, user);
}));

router.get('/me', authRequired, (req, res) => res.json({ user: publicUser(req.user), csrf: req.csrf }));
router.post('/logout', authRequired, wrap(async (req, res) => {
  await db.query('UPDATE users SET token_version=token_version+1 WHERE id=$1', [req.user.id]);
  res.setHeader('Set-Cookie', cookieFor(''));
  res.json({ ok: true });
}));
router.patch('/me', authRequired, wrap(async (req, res) => {
  const name = str(req.body.name, { min: 2, max: 80, field: 'Имя' });
  const phone = str(req.body.phone, { min: 10, max: 30, field: 'Телефон' });
  if (!/^[+\d ()-]+$/.test(phone)) throw new HttpError(400, 'Некорректный телефон');
  const bio = str(req.body.bio || '', { max: 500, field: 'О себе' });
  const { rows } = await db.query(
    'UPDATE users SET name=$1,phone=$2,bio=$3 WHERE id=$4 AND deleted_at IS NULL RETURNING *', [name,phone,bio,req.user.id]);
  if (!rows[0]) throw new HttpError(401, 'Пользователь не найден');
  res.json({ user: publicUser(rows[0]) });
}));

module.exports = router;
