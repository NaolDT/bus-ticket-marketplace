const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const ACCESS_TOKEN_TTL = process.env.JWT_ACCESS_EXPIRES_IN || '15m';
const REFRESH_TOKEN_TTL_DAYS = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);

function generateToken(user) {
  return jwt.sign(
    {
      userId: user._id,
      role: user.role,
      tenantId: user.tenantId || null,
    },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
}

function generateOpaqueToken() {
  return crypto.randomBytes(40).toString('hex');
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function getRefreshExpiryDate() {
  return new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

generateToken.generateOpaqueToken = generateOpaqueToken;
generateToken.hashToken = hashToken;
generateToken.getRefreshExpiryDate = getRefreshExpiryDate;
generateToken.ACCESS_TOKEN_TTL = ACCESS_TOKEN_TTL;

module.exports = generateToken;
