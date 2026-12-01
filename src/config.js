require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const crypto = require('crypto');

const isProd = process.env.NODE_ENV === 'production';
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.startsWith('change_me')) {
  if (isProd) {
    console.error('FATAL: задайте JWT_SECRET в переменных окружения');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(48).toString('hex');
  console.warn('[warn] JWT_SECRET не задан — использован временный (токены сбросятся при перезапуске)');
}

const baseUrl = (process.env.BASE_URL || '').replace(/\/+$/, '');
const merchantId = process.env.FREEDOM_PAY_MERCHANT_ID?.trim();
const paymentSecret = process.env.FREEDOM_PAY_SECRET?.trim();
const paymentTestMode = process.env.FREEDOM_PAY_TEST_MODE === 'true';
const validPaymentOrigin = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(baseUrl)
  || (!isProd && /^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl) && paymentTestMode);
const hasWalletProvider = /^\d+$/.test(merchantId || '') && Boolean(paymentSecret) && validPaymentOrigin
  && !(paymentTestMode && process.env.VERCEL_ENV === 'production');
const demoMasterIds = new Set((process.env.CLEANLINK_WALLET_DEMO_MASTER_IDS || '').split(',').map(Number)
  .filter(id => Number.isSafeInteger(id) && id > 0));
const walletMode = process.env.CLEANLINK_WALLET_MODE === 'demo'
  ? (demoMasterIds.size ? 'demo' : null)
  : (process.env.CLEANLINK_WALLET_ENABLED === 'true' && hasWalletProvider ? 'live' : null);

module.exports = {
  isProd,
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL,
  databaseSsl: process.env.DATABASE_SSL === 'true',
  databasePoolMax: Math.max(2, Math.min(20, Math.trunc(Number(process.env.DATABASE_POOL_MAX) || 5))),
  jwtSecret,
  resendApiKey: process.env.RESEND_API_KEY?.trim(),
  emailFrom: process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER?.trim(),
  smtp: {
    host: process.env.SMTP_HOST?.trim(),
    port: Number(process.env.SMTP_PORT) || 465,
    user: process.env.SMTP_USER?.trim(),
    pass: process.env.SMTP_PASSWORD,
  },
  // Render routes traffic to 0.0.0.0; local development remains on localhost.
  host: process.env.HOST || (isProd ? '0.0.0.0' : '127.0.0.1'),
  baseUrl,
  walletEnabled: Boolean(walletMode),
  walletMode,
  demoMasterIds,
  freedomPay: { merchantId, paymentSecret, testMode: paymentTestMode, configured: hasWalletProvider },
  demo: process.env.SEED_DEMO === 'true' && !isProd,
};
