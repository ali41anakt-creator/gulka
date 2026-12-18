const router = require('express').Router();
const db = require('../db');
const { wrap, HttpError } = require('../utils');
const { authRequired } = require('../middleware/auth');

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

// Fictional display examples have no service IDs and never enter ratings or sales.
const examples = [
  { provider:'Мадия', items:[
    { name:'Алина', rating:5, text:'У нас два кота, шерсть обычно даже после пылесоса остаётся на кресле. А тут села в чёрных брюках и первый раз не пришлось искать ролик.' },
    { name:'Тимур', rating:4, text:'Ванную отмыла отлично. Про зеркало в коридоре пришлось напомнить, но поправила сразу.' }
  ]},
  { provider:'Аружан', items:[
    { name:'Дана', rating:3, text:'Попросила в первую очередь убрать балкон. На комнаты времени хватило, а на балконе только пол помыли. Подоконник и полки я потом сама протёрла.' }
  ]},
  { provider:'Лаура', items:[
    { name:'Руслан', rating:5, text:'Я был на созвоне почти всё утро. Лаура сначала занялась кухней, а в кабинет зашла уже после звонка. Очень удобно.' },
    { name:'Мира', rating:5, text:'Спасибо за детскую! Книжки все на месте, мелкие игрушки сложены в коробки. Дочь сразу нашла любимого зайца.' }
  ]},
  { provider:'Qonaq Home Care', items:[
    { name:'Арман', rating:4, text:'Заказывал уборку перед переездом. Внутри шкафов чисто, можно было сразу разложить вещи. Ключи забрал на полчаса позже, чем договаривались.' }
  ]}
];

router.get('/preview', authRequired, wrap(async (req, res) => {
  if (!req.user.is_demo && req.user.role !== 'admin') throw new HttpError(403, 'Нет доступа');
  const { rows } = await db.query(`
    SELECT m.id, m.name AS provider, split_part(u.name,' ',1) AS name, r.rating, r.text, s.title
    FROM reviews r JOIN users u ON u.id=r.user_id JOIN services s ON s.id=r.service_id
    JOIN users m ON m.id=s.master_id
    WHERE u.is_demo AND m.is_demo AND u.deleted_at IS NULL AND m.deleted_at IS NULL
      AND s.is_active AND s.deleted_at IS NULL AND m.verification_status='verified'
    ORDER BY m.id,s.id,r.id`);
  const groups = new Map();
  for (const {id,provider,...item} of rows) {
    if (!groups.has(id)) groups.set(id, {provider, items:[]});
    groups.get(id).items.push(item);
  }
  res.json({catalog:[...groups.values()], examples});
}));

module.exports = router;
