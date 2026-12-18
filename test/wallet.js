const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const connectionString = process.env.WALLET_TEST_DATABASE_URL;
if (!connectionString || !['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname)) {
  throw new Error('Set WALLET_TEST_DATABASE_URL to an isolated local PostgreSQL instance.');
}
const schema = 'cleanlink_wallet_test_' + randomUUID().replaceAll('-', '');
const setup = new Pool({ connectionString });
const secret = 'local-wallet-test-key';
const demo = process.argv.includes('--demo');
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: connectionString, DATABASE_SSL: 'false',
  BASE_URL: 'https://cleanlink.test', CLEANLINK_WALLET_ENABLED: 'true',
  FREEDOM_PAY_MERCHANT_ID: '12345', FREEDOM_PAY_SECRET: secret, FREEDOM_PAY_TEST_MODE: 'true',
  JWT_SECRET: 'local-wallet-test-jwt', PGOPTIONS: '-c search_path=' + schema,
  CLEANLINK_WALLET_MODE: demo ? 'demo' : '',
  CLEANLINK_WALLET_DEMO_MASTER_IDS: demo ? '2,4' : '',
});
if (demo) for (const key of ['FREEDOM_PAY_MERCHANT_ID', 'FREEDOM_PAY_SECRET', 'FREEDOM_PAY_TEST_MODE']) delete process.env[key];

// Scripted Freedom Pay HTTPS responses, while the app, routes, and PostgreSQL are real.
const realFetch = global.fetch;
const payments = new Map();
let checkoutCalls = 0;
function sign(script, fields) {
  const values = Object.keys(fields).filter(key => key !== 'pg_sig').sort().map(key => fields[key]);
  return createHash('md5').update([script, ...values, secret].join(';')).digest('hex');
}
function xml(script, fields) {
  const signed = { pg_salt: 'provider-salt', ...fields };
  signed.pg_sig = sign(script, signed);
  const content = Object.entries(signed).map(([key, value]) => `<${key}>${value}</${key}>`).join('');
  return new Response(`<?xml version="1.0"?><response>${content}</response>`);
}
global.fetch = async (url, options) => {
  const target = new URL(url);
  if (target.hostname !== 'api.freedompay.kz') return realFetch(url, options);
  assert(!demo, 'The simulator must never contact Freedom Pay');
  const script = target.pathname.slice(1);
  const fields = Object.fromEntries(options.body);
  assert.equal(fields.pg_sig, sign(script, fields));
  assert.equal(fields.pg_merchant_id, '12345');
  if (script === 'init_payment') {
    assert.equal(fields.pg_testing_mode, '1');
    assert.equal(fields.pg_idempotency_key, fields.pg_order_id);
    assert.equal(fields.pg_result_url, 'https://cleanlink.test/api/wallet/freedom-pay/result');
    assert.equal(fields.pg_currency, 'KZT');
    checkoutCalls++;
    const initial = { id: String(payments.size + 12345600), amount: fields.pg_amount, state: 'waiting' };
    const payment = payments.get(fields.pg_order_id) || initial;
    payments.set(fields.pg_order_id, payment);
    return xml(script, { pg_status: 'ok', pg_payment_id: payment.id,
      pg_redirect_url: `https://pay.freedompay.kz/pay/${payment.id}` });
  }
  assert.equal(script, 'get_status3.php');
  const payment = fields.pg_order_id ? payments.get(fields.pg_order_id)
    : [...payments.values()].find(p => p.id === fields.pg_payment_id);
  assert(payment);
  return xml(script, {
    pg_status: 'ok', pg_payment_id: payment.id, pg_currency: 'KZT', pg_amount: payment.amount,
    pg_payment_status: payment.state, pg_testing_mode: '1', pg_captured: payment.captured ? '1' : '0',
    pg_clearing_amount: payment.captured ? payment.amount : '0', pg_refund_amount: payment.refund || '0',
  });
};

let db, appServer, origin, schemaCreated = false, count = 0;
async function check(label, test) {
  await test();
  console.log('PASS', label);
  count++;
}
async function call(method, route, body, session) {
  const headers = { Origin: 'https://cleanlink.test', 'Content-Type': 'application/json' };
  if (session) Object.assign(headers, { Cookie: session.cookie, 'X-CSRF-Token': session.csrf });
  const response = await fetch(origin + '/api' + route, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function login(name) {
  const response = await call('POST', '/auth/login', { email: name + '@test.local', password: 'Testing2026!' });
  assert.equal(response.status, 200);
  return { cookie: response.cookie, csrf: response.body.csrf };
}
async function notify(script, id, overrides = {}, signed = true) {
  const payment = payments.get(id);
  const fields = { pg_order_id: id, pg_amount: payment.amount, pg_payment_id: payment.id,
    pg_currency: 'KZT', pg_result: '1', pg_salt: 'test-callback', ...overrides };
  fields.pg_sig = signed ? sign(script, fields) : '0'.repeat(32);
  return fetch(origin + '/api/wallet/freedom-pay/' + script, { method: 'POST', body: new URLSearchParams(fields) });
}
const migrate = (file) => db.query(fs.readFileSync(path.join(__dirname, '../db', file), 'utf8'));

async function main() {
  await setup.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  db = require('../src/db');
  assert.equal((await db.query('SELECT current_schema() AS s')).rows[0].s, schema);
  await migrate('schema.sql');
  await migrate('upgrade-v2.sql');
  const password = await bcrypt.hash('Testing2026!', 4);
  const users = {};
  for (const [name, role, verified] of [
    ['client', 'user', false], ['master', 'master', true], ['other', 'master', true],
    ['pending', 'master', false], ['admin', 'admin', false],
  ]) {
    users[name] = (await db.query(`INSERT INTO users(name,email,password_hash,role,verification_status)
      VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [name, name + '@test.local', password, role, verified ? 'verified' : role === 'master' ? 'pending' : 'not_required'])).rows[0].id;
  }
  await db.query("INSERT INTO categories(slug,name) VALUES('apartment','Уборка квартиры')");
  await db.query("INSERT INTO services(master_id,category_id,title,price) VALUES($1,1,'Уборка',5001)", [users.master]);
  const booking = async (status = 'pending', past = false) => (await db.query(`INSERT INTO bookings
    (service_id,user_id,master_id,scheduled_at,address,phone,price,status)
    VALUES(1,$1,$2,now()+$3::interval,'Тестовый адрес','+77001234567',5001,$4) RETURNING id`,
  [users.client, users.master, past ? '-2 days' : '2 days', status])).rows[0].id;
  const oldConfirmed = await booking('confirmed');
  await migrate('upgrade-wallet.sql');
  await migrate('upgrade-wallet.sql');
  const first = await booking();
  const second = await booking();
  const complete = await booking('pending', true);
  const app = require('../src/app');
  appServer = await new Promise(resolve => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); });
  origin = `http://127.0.0.1:${appServer.address().port}`;
  const [client, master, other, pending, admin] = await Promise.all(Object.keys(users).map(login));
  const wallet = async (who = master) => (await call('GET', '/wallet', null, who)).body;
  const change = (id, status, who = master) => call('PATCH', `/bookings/${id}/status`, { status }, who);
  const topup = { id: randomUUID(), amount: 501 };

  if (demo) {
    await check('Only designated master profiles can simulate payment', async () => {
      assert.equal((await call('GET', '/config')).body.wallet, true);
      assert.equal((await wallet()).demo, true);
      assert.deepEqual(await wallet(other), { enabled: false });
      assert.equal((await call('POST', '/wallet/topups', topup, other)).status, 403);
      assert.equal((await call('POST', '/wallet/topups', topup, pending)).status, 403);
      assert.equal((await call('POST', '/wallet/topups', topup, client)).status, 403);
    });
    await db.query('INSERT INTO cleaner_wallets(master_id,balance_minor) VALUES($1,80000)', [users.master]);
    const realTopup = randomUUID();
    await db.query('INSERT INTO wallet_topups(id,master_id,amount_minor) VALUES($1,$2,50100)', [realTopup, users.master]);
    await check('Real balance and real payment cannot be used in the simulator', async () => {
      assert.equal((await wallet()).balanceMinor, 0);
      assert.equal((await change(first, 'confirmed')).status, 409);
      assert.equal((await call('POST', '/wallet/topups/' + realTopup + '/simulate', {}, master)).status, 404);
    });
    await check('Simulated checkout stays pending until confirmation and credits once', async () => {
      const checkout = await call('POST', '/wallet/topups', topup, master);
      assert.deepEqual(checkout.body, { status: 'pending', demoCheckout: { id: topup.id, amountMinor: 50100 } });
      assert.equal((await call('POST', '/wallet/topups/' + topup.id + '/check', {}, master)).body.status, 'pending');
      assert.equal((await wallet()).balanceMinor, 0);
      const simulate = '/wallet/topups/' + topup.id + '/simulate';
      const results = await Promise.all([call('POST', simulate, {}, master), call('POST', simulate, {}, master)]);
      assert.deepEqual(results.map(r => r.body), [{ status: 'paid', demo: true }, { status: 'paid', demo: true }]);
      assert.equal((await wallet()).balanceMinor, 50100);
      assert.equal((await wallet()).entries.length, 1);
    });
    await check('Confirmation charges 10% from test funds and cancellation refunds it', async () => {
      assert.equal((await change(first, 'confirmed')).status, 200);
      assert.equal((await wallet()).balanceMinor, 90);
      assert.equal((await change(second, 'confirmed')).status, 409);
      const report = (await call('GET', '/wallet/summary', null, admin)).body;
      assert.deepEqual(report, { demo: true, balances: 90, topups: 50100, earned: 0, reserved: 50010 });
      assert.equal((await change(first, 'cancelled', client)).status, 200);
      assert.equal((await wallet()).balanceMinor, 50100);
      const { rows: [real] } = await db.query('SELECT balance_minor FROM cleaner_wallets WHERE master_id=$1 AND NOT is_demo', [users.master]);
      assert.equal(Number(real.balance_minor), 80000);
    });
    await check('Undesignated cleaners can still confirm orders without a demo account', async () => {
      await db.query('UPDATE bookings SET master_id=$1 WHERE id=$2', [users.other, second]);
      assert.equal((await change(second, 'confirmed', other)).status, 200);
      assert.equal((await db.query('SELECT commission_minor FROM bookings WHERE id=$1', [second])).rows[0].commission_minor, 0);
    });
    console.log(`${count} demo wallet scenarios passed.`);
    return;
  }

  await check('Legacy confirmed booking can be cancelled without creating balance', async () => {
    assert.equal((await change(oldConfirmed, 'cancelled', client)).status, 200);
    assert.equal((await wallet()).balanceMinor, 0);
  });
  await check('Access limits and client contacts before confirmation', async () => {
    assert.equal((await call('GET', '/wallet', null, client)).status, 403);
    assert.equal((await call('GET', '/wallet/summary', null, master)).status, 403);
    assert.equal((await call('POST', '/wallet/topups', topup, pending)).status, 403);
    const mine = (await call('GET', '/bookings/incoming', null, master)).body.find(item => item.id === first);
    assert.equal(mine.commissionMinor, 50010);
    assert.equal(mine.address, null);
    assert(!('clientPhone' in mine));
  });
  await check('Zero balance blocks confirmation by cleaner and admin', async () => {
    assert.equal((await change(first, 'confirmed')).status, 409);
    assert.equal((await change(first, 'confirmed', admin)).status, 409);
  });
  await check('Checkout retries reuse the same provider payment and protect ownership', async () => {
    const one = await call('POST', '/wallet/topups', topup, master);
    assert.equal(one.status, 200);
    assert.match(one.body.checkoutUrl, /^https:\/\/pay\.freedompay\.kz\//);
    assert.equal((await call('POST', '/wallet/topups', topup, master)).body.checkoutUrl, one.body.checkoutUrl);
    assert.equal(checkoutCalls, 1);
    assert.equal((await call('POST', '/wallet/topups', topup, other)).status, 409);
    assert.equal((await call('POST', '/wallet/topups/' + topup.id + '/check', {}, other)).status, 404);
    assert.equal((await wallet()).balanceMinor, 0);
  });
  await check('Provider check replies in XML and verifies signature and amount', async () => {
    const valid = await notify('check', topup.id);
    assert.equal(valid.status, 200);
    assert.match(valid.headers.get('content-type'), /^application\/xml/);
    assert.match(await valid.text(), /<pg_status>ok<\/pg_status>/);
    assert.equal((await notify('result', topup.id, {}, false)).status, 403);
    assert.equal((await notify('result', topup.id, { pg_amount: '1' })).status, 409);
  });
  await check('Uncaptured and refunded payments cannot fund the balance', async () => {
    const payment = payments.get(topup.id);
    payment.state = 'success';
    assert.equal((await notify('result', topup.id)).status, 503);
    payment.captured = true;
    payment.refund = '-1.00';
    assert.equal((await notify('result', topup.id)).status, 503);
    payment.refund = '0';
    assert.equal((await wallet()).balanceMinor, 0);
  });
  await check('Concurrent duplicate notices credit a captured payment only once', async () => {
    const notices = await Promise.all([notify('result', topup.id), notify('result', topup.id)]);
    assert.deepEqual(notices.map(response => response.status), [200, 200]);
    const result = await wallet();
    assert.equal(result.balanceMinor, 50100);
    assert.equal(result.entries.filter(entry => entry.kind === 'topup').length, 1);
  });
  let accepted;
  await check('One balance cannot cover two concurrent bookings', async () => {
    const confirmations = await Promise.all([change(first, 'confirmed'), change(second, 'confirmed')]);
    assert.deepEqual(confirmations.map(response => response.status).sort(), [200, 409]);
    accepted = confirmations[0].status === 200 ? first : second;
    assert.equal((await wallet()).balanceMinor, 90);
    const booked = (await call('GET', '/bookings/incoming', null, master)).body.find(item => item.id === accepted);
    assert.equal(booked.address, 'Тестовый адрес');
    const report = (await call('GET','/bookings/incoming',null,admin)).body;
    assert.equal(report.find(item=>item.id===accepted).reportFeeMinor,50010);
    assert.equal(booked.reportFeeMinor,undefined);
    assert.equal((await call('GET', '/wallet/summary', null, admin)).body.reserved, 50010);
  });
  await check('Client cancellation returns exactly the deducted commission once', async () => {
    const results = await Promise.all([change(accepted, 'cancelled', client), change(accepted, 'cancelled', client)]);
    assert.deepEqual(results.map(response => response.status).sort(), [200, 400]);
    const report = (await call('GET','/bookings/incoming',null,admin)).body;
    assert.equal(report.find(item=>item.id===accepted).reportFeeMinor,0);
    const result = await wallet();
    assert.equal(result.balanceMinor, 50100);
    assert.equal(result.entries.filter(entry => entry.kind === 'commission_refund').length, 1);
  });
  await check('Completed cleaning appears as earned commission', async () => {
    assert.equal((await change(complete, 'confirmed')).status, 200);
    assert.equal((await change(complete, 'completed')).status, 200);
    assert.deepEqual((await call('GET', '/wallet/summary', null, admin)).body,
      { balances: 90, topups: 50100, earned: 50010, reserved: 0 });
  });
  await check('An owner can reconcile a payment when its notification is missing', async () => {
    const payment = { id: randomUUID(), amount: 100 };
    assert.equal((await call('POST', '/wallet/topups', payment, master)).status, 200);
    Object.assign(payments.get(payment.id), { state: 'success', captured: true });
    assert.equal((await call('POST', '/wallet/topups/' + payment.id + '/check', {}, master)).body.status, 'paid');
    assert.equal((await wallet()).balanceMinor, 10090);
  });
  console.log(`${count} wallet scenarios passed.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (appServer) await new Promise(resolve => appServer.close(resolve));
  if (db) await db.pool.end();
  if (schemaCreated) await setup.query(`DROP SCHEMA "${schema}" CASCADE`);
  await setup.end();
});
