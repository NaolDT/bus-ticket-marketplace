const httpError = require('./httpError');

function requireStrings(body, fields) {
  const invalid = fields.filter(
    (field) => typeof body[field] !== 'string' || body[field].trim() === ''
  );

  if (invalid.length > 0) {
    throw httpError(400, `Missing or invalid field(s): ${invalid.join(', ')} (must be non-empty text)`);
  }
}

module.exports = { requireStrings };