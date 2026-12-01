// Integration tests use an isolated local schema and capture outbound mail.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
if (!process.env.DATABASE_URL || !['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)) {
  throw new Error('Email integration checks require an isolated local PostgreSQL instance.');
}
const schema = 'cleanlink_email_test_' + Date.now();
const admin = new Pool({ connectionString: process.env.DATABASE_URL });
let server, db, base, checks = 0, failDelivery = false;
const sent = [];
async function check(label, work) { await work(); checks++; console.log('PASS ' + label); }
async function call(route, body) {
  const r = await fetch(base + '/api/auth/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body),
  });
  return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie') };
}
const signup = { name: 'New User', email: 'new@example.com', password: 'Testing2026!', role: 'admin' };
async function main() {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  process.env.PGOPTIONS = '-c search_path=' + schema;
  db = require('../src/db');
  assert.equal((await db.query('SELECT current_schema() AS s')).rows[0].s, schema);
  for (const sql of ['schema.sql', 'upgrade-v2.sql', 'upgrade-v3.sql']) {
    await db.query(fs.readFileSync(path.join(__dirname, '../db', sql), 'utf8'));
  }
  await db.query("INSERT INTO users(name,email,password_hash) VALUES('Existing Demo','demo@cleanlink.example',$1)", [await bcrypt.hash(signup.password, 10)]);
  const original = (await db.query("SELECT row_to_json(u) AS u FROM users u WHERE email='demo@cleanlink.example'")).rows[0].u;
  require('../src/email').sendVerificationCode = async (email, code) => {
    if (failDelivery) throw new (require('../src/utils').HttpError)(502, 'Mail unavailable');
    sent.push({ email, code });
  };
  server = require('../src/app').listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  await check('Existing demo account still signs in', async () => assert.equal((await call('login', { email: original.email, password: signup.password })).status, 200));
  await check('Registration returns no session until email confirmation', async () => {
    const r = await call('register', signup);
    assert.equal(r.status, 202); assert.equal(r.cookie, null); assert.equal(r.data.verificationRequired, true);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 1);
    assert.equal(sent[0].email, signup.email); assert.match(sent[0].code, /^\d{6}$/);
    assert.equal(sent.length, 1);
  });
  await check('Pending passwords and codes are hashed', async () => {
    const row = (await db.query('SELECT * FROM email_verifications')).rows[0];
    assert.notEqual(row.code_hash, sent[0].code); assert.notEqual(row.password_hash, signup.password);
  });
  await check('Pending account cannot sign in', async () => assert.equal((await call('login', signup)).status, 401));
  await check('Immediate resend is throttled', async () => assert.equal((await call('resend-email-code', { email: signup.email })).status, 429));
  await check('Wrong code does not create a user', async () => {
    const wrong = sent[0].code === '000000' ? '000001' : '000000';
    assert.equal((await call('verify-email', { email: signup.email, code: wrong })).status, 400);
    assert.equal((await db.query('SELECT attempts FROM email_verifications')).rows[0].attempts, 1);
  });
  await check('Concurrent confirmation creates exactly one ordinary user', async () => {
    const body = { email: signup.email, code: sent[0].code };
    const result = await Promise.all([call('verify-email', body), call('verify-email', body)]);
    assert.deepEqual(result.map(r => r.status).sort(), [201, 400]);
    assert.equal(result.find(r => r.status === 201).data.user.role, 'user');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM email_verifications')).rows[0].n, 0);
  });
  await check('Confirmed account signs in and duplicate signup is rejected', async () => {
    assert.equal((await call('login', signup)).status, 200);
    assert.equal((await call('register', signup)).status, 409);
  });
  const other = { ...signup, email: 'other@example.org', role: 'master' };
  await call('register', other);
  await check('Expired code is rejected and can be resent', async () => {
    await db.query("UPDATE email_verifications SET expires_at=now()-interval '1 minute',last_sent_at=now()-interval '2 minutes'");
    assert.equal((await call('verify-email', { email: other.email, code: sent.at(-1).code })).status, 400);
    assert.equal((await call('resend-email-code', { email: other.email })).status, 200);
  });
  await check('Five failed attempts lock even a correct code', async () => {
    const good = sent.at(-1).code;
    for (let i = 0; i < 5; i++) assert.equal((await call('verify-email', { email: other.email, code: '000000' })).status, 400);
    assert.equal((await call('verify-email', { email: other.email, code: good })).status, 400);
  });
  await check('Delivery failure rolls back pending registration', async () => {
    failDelivery = true;
    assert.equal((await call('register', { ...signup, email: 'failure@example.org' })).status, 502);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM email_verifications WHERE email='failure@example.org'")).rows[0].n, 0);
    failDelivery = false;
  });
  await check('Existing demo account fields are unchanged', async () => {
    assert.deepEqual((await db.query("SELECT row_to_json(u) AS u FROM users u WHERE id=$1", [original.id])).rows[0].u, original);
  });
  console.log(checks + ' email verification checks passed.');
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (db) await db.pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.end();
});
