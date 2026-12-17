const router = require('express').Router();
const db = require('../db');
const { wrap } = require('../utils');

// Последние отзывы для главной страницы
router.get('/latest', wrap(async (_req, res) => {
  const { rows } = await db.query(
    `SELECT u.name, r.rating, r.text, s.title AS "serviceTitle"
     FROM reviews r JOIN users u ON u.id = r.user_id JOIN services s ON s.id = r.service_id
     WHERE NOT u.is_demo AND s.is_active AND s.deleted_at IS NULL AND r.text <> ''
       AND NOT EXISTS (SELECT 1 FROM users m WHERE m.id=s.master_id AND m.deleted_at IS NOT NULL)
     ORDER BY r.created_at DESC LIMIT 3`);
  res.json(rows);
}));

module.exports = router;
