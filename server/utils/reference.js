const crypto = require('node:crypto');

// Excludes ambiguous characters: 0, O, 1, I, L (BKG-06)
const UNAMBIGUOUS_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function randomUnambiguousString(length) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += UNAMBIGUOUS_ALPHABET[bytes[i] % UNAMBIGUOUS_ALPHABET.length];
  }
  return out;
}

function generateBookingReference() {
  return `ET-${randomUnambiguousString(4)}-${randomUnambiguousString(4)}`;
}

function generateTicketCode() {
  return `TK-${randomUnambiguousString(5)}-${randomUnambiguousString(5)}`;
}

function generateOtpCode() {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

module.exports = {
  generateBookingReference,
  generateTicketCode,
  generateOtpCode,
};
