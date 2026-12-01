const config = require('./config');
const { HttpError } = require('./utils');
let transport;

async function sendVerificationCode(email, code) {
  const from = config.emailFrom;
  const message = {
    from, to: email, subject: 'Код подтверждения CleanLink',
    text: `Ваш код CleanLink: ${code}. Он действует 10 минут. Если вы не регистрировались, проигнорируйте это письмо.`,
    html: `<p>Ваш код подтверждения CleanLink:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>Код действует 10 минут. Если вы не регистрировались, проигнорируйте это письмо.</p>`,
  };
  const smtp = config.smtp;
  if (!from || !(config.resendApiKey || (smtp.host && smtp.user && smtp.pass))) {
    throw new HttpError(503, 'Отправка кода временно недоступна. Попробуйте позже.');
  }
  try {
    if (smtp.host && smtp.user && smtp.pass) {
      transport ??= require('nodemailer').createTransport({
        host: smtp.host, port: smtp.port, secure: smtp.port === 465,
        requireTLS: true, auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000,
        disableFileAccess: true, disableUrlAccess: true,
      });
      const result = await transport.sendMail(message);
      if (!result.accepted?.length || result.rejected?.length) throw new Error('Recipient rejected');
    } else {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...message, to: [email] }),
      });
      if (!response.ok) throw new Error('Provider rejected message');
    }
  } catch (error) {
    // Do not log credentials, recipient addresses, or verification codes.
    const knownCodes = ['EAUTH', 'ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'EENVELOPE', 'ETLS'];
    console.error('Email delivery failed', {
      code: knownCodes.includes(error.code) ? error.code : 'PROVIDER_ERROR',
      status: Number.isInteger(error.responseCode) ? error.responseCode : undefined,
    });
    throw new HttpError(502, 'Не получилось отправить код. Проверьте адрес и попробуйте позже.');
  }
}
module.exports = { sendVerificationCode };
