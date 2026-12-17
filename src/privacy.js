// Contact fields are omitted by the routes. Also cover ordinary phone numbers
// and email addresses pasted into descriptions, comments and reviews.
function withoutContacts(text) {
  return text
    .replace(/[^\s<>@]{1,160}@[^\s<>@.]+(?:\.[^\s<>@.]+)+/gu, '[почта скрыта]')
    .replace(/(?<!\d)(?:(?:\+?7|8)[\s()-]*)?7(?:[\s()-]*\d){9}(?!\d)/gu, '[номер скрыт]');
}

const textFields = new Set([
  'name', 'clientName', 'masterName', 'provider', 'city', 'bio', 'serviceTitle',
  'title', 'desc', 'fullDesc', 'text', 'address', 'comment', 'message', 'badge', 'duration'
]);

function privateResponse(key, value) {
  if (typeof value === 'string' && textFields.has(key)) return withoutContacts(value);
  if ((key === 'included' || key === 'excluded') && Array.isArray(value)) {
    return value.map(item => typeof item === 'string' ? withoutContacts(item) : item);
  }
  return value;
}

module.exports = { withoutContacts, privateResponse };
