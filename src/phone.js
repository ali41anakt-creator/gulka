const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const { HttpError, str } = require('./utils');

function contactPhone(value, user = {}) {
  const input = str(value, { max: 30, field: 'Телефон' });
  if (user.is_demo && input === user.phone && /^\+7 7\d{2} ••• \d{2} \d{2}$/.test(input)) return input;

  const digits = input.replace(/[\s()\u200e\u200f\u202a-\u202e\u2066-\u2069-]/g, '');
  const match = /^(?:\+7|7|8)?(7\d{9})$/.exec(digits);
  const phone = match && parsePhoneNumberFromString('+7' + match[1]);
  if (!phone || phone.country !== 'KZ' || !phone.isValid()) {
    throw new HttpError(400, 'Введите номер Казахстана в формате +7 7XX XXX XX XX');
  }
  if (user.is_demo) return phone.number.replace(/^\+7(\d{3})\d{3}(\d{2})(\d{2})$/, '+7 $1 ••• $2 $3');
  return phone.number;
}

module.exports = { contactPhone };
