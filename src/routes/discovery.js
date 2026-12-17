const router = require('express').Router();
const fs = require('node:fs');
const path = require('node:path');
const db = require('../db');
const {wrap, HttpError} = require('../utils');

const origin = 'https://gulka.vercel.app';
const template = fs.readFileSync(path.join(__dirname, '../../public/index.html'), 'utf8');
const visible = `FROM services s JOIN users m ON m.id=s.master_id
  WHERE s.is_active AND s.deleted_at IS NULL AND m.deleted_at IS NULL
    AND m.verification_status='verified' AND NOT m.is_demo`;

const { withoutContacts } = require('../privacy');
const escapeHtml = value => withoutContacts(String(value)).replace(/[&<>"']/g,
  ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));

router.get('/sitemap.xml', wrap(async (_req, res) => {
  const {rows} = await db.query(`SELECT s.id ${visible} ORDER BY s.id`);
  const links = ['/', ...rows.map(s=>'/services/'+s.id)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      ${links.map(url=>`<url><loc>${origin}${url}</loc></url>`).join('')}
    </urlset>`);
}));

router.get('/services/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new HttpError(404,'Услуга не найдена');
  const {rows:[service]} = await db.query(`SELECT s.title,s.city,s.price,s.description,s.duration_minutes
    ${visible} AND s.id=$1`,[id]);
  if (!service) throw new HttpError(404,'Услуга не найдена');
  const title = escapeHtml(`${service.title} в городе ${service.city} | CleanLink`);
  const summary = escapeHtml(`От ${service.price} ₸ за уборку до 40 м². ${service.description}`);
  const html = template.replace(/<title>.*?<\/title>/,()=>`<title>${title}</title>`)
    .replace(/(name="description"|property="og:description") content="[^"]*"/g, (_,attr)=>`${attr} content="${summary}"`)
    .replace(/property="og:title" content="[^"]*"/,()=>`property="og:title" content="${title}"`)
    .replace('href="'+origin+'/"',()=>`href="${origin}/services/${id}"`)
    .replace(/<main[^>]*>.*?<\/main>/,()=>`<main id="main" tabindex="-1"><article class="container prose">
      <h1>${escapeHtml(service.title)}</h1><p>${summary}</p><a href="/#/services/${id}">Рассчитать и заказать</a>
      </article></main>`);
  res.type('html').send(html);
}));

module.exports = router;
