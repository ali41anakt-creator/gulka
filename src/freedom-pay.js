const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { SaxesParser } = require('saxes');
const { freedomPay, baseUrl } = require('./config');
const { HttpError } = require('./utils');

const apiOrigin = 'https://api.freedompay.kz';
const unavailable = () => new HttpError(502, 'Freedom Pay пока не подтвердил запрос. Попробуйте снова.');

function leafValues(nodes) {
  return [...nodes].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .flatMap(([, value]) => Array.isArray(value) ? leafValues(value) : [value]);
}

// Freedom Pay uses MD5 over the ordered values and the shared payment key.
function signature(script, entries) {
  const values = leafValues(entries.filter(([key]) => key !== 'pg_sig'));
  return createHash('md5').update([script, ...values, freedomPay.paymentSecret].join(';')).digest('hex');
}

function validSignature(script, entries) {
  const fields = Object.fromEntries(entries);
  const received = fields.pg_sig;
  return typeof fields.pg_salt === 'string' && fields.pg_salt.length > 0
    && typeof received === 'string' && /^[0-9a-f]{32}$/.test(received)
    && timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(signature(script, entries), 'hex'));
}

function parseXml(xml) {
  const roots = [];
  const stack = [];
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw unavailable(); });
  parser.on('error', () => { throw unavailable(); });
  parser.on('opentag', tag => stack.push({ tag: tag.name, children: [], text: '' }));
  const append = value => { if (stack.length) stack.at(-1).text += value; };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    const node = stack.pop();
    const siblings = stack.at(-1)?.children || roots;
    siblings.push([node.tag, node.children.length || node.tag === 'response' ? node.children : node.text]);
  });
  parser.write(xml).close();
  const entries = roots[0]?.[1];
  if (roots.length !== 1 || roots[0][0] !== 'response' || !Array.isArray(entries)
    || new Set(entries.map(([key]) => key)).size !== entries.length) throw unavailable();
  return entries;
}

async function request(script, params) {
  const fields = { pg_merchant_id: freedomPay.merchantId, pg_salt: randomBytes(16).toString('hex'), ...params };
  fields.pg_sig = signature(script, Object.entries(fields));
  let response;
  let body;
  try {
    response = await fetch(`${apiOrigin}/${script}`, {
      method: 'POST', body: new URLSearchParams(fields), redirect: 'error', signal: AbortSignal.timeout(7000),
    });
    body = await response.text();
  } catch {
    throw unavailable();
  }
  if (!response.ok || body.length > 100000) throw unavailable();
  const entries = parseXml(body);
  const result = Object.fromEntries(entries);
  if (result.pg_status !== 'ok' || !validSignature(script, entries)) throw unavailable();
  return result;
}

function isProviderId(value) {
  return typeof value === 'string' && /^\d{1,24}$/.test(value);
}

function toMinor(value) {
  if (typeof value !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) return NaN;
  const [whole, cents = ''] = value.split('.');
  return Number(whole) * 100 + Number(cents.padEnd(2, '0'));
}

async function openCheckout(id, amountMinor) {
  const returnUrl = `${baseUrl}/api/wallet/return/${id}`;
  const result = await request('init_payment', {
    pg_order_id: id, pg_idempotency_key: id, pg_amount: String(amountMinor / 100), pg_currency: 'KZT',
    pg_description: 'Пополнение баланса CleanLink', pg_request_method: 'POST',
    pg_auto_clearing: '1', pg_language: 'ru',
    pg_result_url: baseUrl + '/api/wallet/freedom-pay/result',
    pg_check_url: baseUrl + '/api/wallet/freedom-pay/check',
    pg_success_url: returnUrl, pg_failure_url: returnUrl,
    pg_success_url_method: 'AUTOGET', pg_failure_url_method: 'AUTOGET',
    ...(freedomPay.testMode && { pg_testing_mode: '1' }),
  });
  let url;
  try { url = new URL(result.pg_redirect_url); } catch { throw unavailable(); }
  if (!isProviderId(result.pg_payment_id) || url.protocol !== 'https:' || url.username || url.password || url.port
    || !(url.hostname === 'freedompay.kz' || url.hostname.endsWith('.freedompay.kz'))) throw unavailable();
  return { providerId: result.pg_payment_id, url: url.href };
}

async function paymentStatus(topup) {
  const response = await request('get_status3.php', topup.provider_payment_id
    ? { pg_payment_id: topup.provider_payment_id } : { pg_order_id: topup.id });
  const state = response.pg_payment_status;
  if (!isProviderId(response.pg_payment_id) || response.pg_currency !== 'KZT'
    || (response.pg_order_id && response.pg_order_id !== topup.id)
    || (topup.provider_payment_id && response.pg_payment_id !== topup.provider_payment_id)
    || toMinor(response.pg_amount) !== topup.amount_minor
    || (freedomPay.testMode ? response.pg_testing_mode !== '1' : ![undefined, '0'].includes(response.pg_testing_mode))) {
    throw unavailable();
  }
  let status = 'pending';
  if (state === 'error') status = 'failed';
  if (state === 'success' && response.pg_captured === '1'
    && toMinor(response.pg_clearing_amount) === topup.amount_minor
    && [response.pg_refund_amount, response.pg_revoked_amount].every(amount => amount === undefined || /^-?0+(?:\.0+)?$/.test(amount))) {
    status = 'paid';
  }
  return { providerId: response.pg_payment_id, status };
}

function callbackFields(script, body) {
  const entries = Object.entries(body || {});
  if (!freedomPay.configured || !entries.every(([, value]) => typeof value === 'string')
    || !validSignature(script, entries)) throw new HttpError(403, 'Подпись Freedom Pay не подтверждена');
  if (!isProviderId(body.pg_payment_id) || body.pg_currency !== 'KZT') {
    throw new HttpError(400, 'В уведомлении не совпадают данные платежа');
  }
  return body;
}

function callbackResponse(script) {
  const fields = { pg_status: 'ok', pg_salt: randomBytes(16).toString('hex') };
  fields.pg_sig = signature(script, Object.entries(fields));
  const body = Object.entries(fields).map(([key, value]) => `<${key}>${value}</${key}>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><response>${body}</response>`;
}

module.exports = { openCheckout, paymentStatus, toMinor, callbackFields, callbackResponse };
