const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const RefreshToken = require('../models/RefreshToken');
const OtpCode = require('../models/OtpCode');
const generateToken = require('../utils/generateToken');
const httpError = require('../utils/httpError');
const { requireStrings } = require('../utils/validate');
const { generateOtpCode } = require('../utils/reference');

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

async function issueTokenPair(user, familyId = null) {
  const accessToken = generateToken(user);
  const rawRefreshToken = generateToken.generateOpaqueToken();
  const tokenHash = generateToken.hashToken(rawRefreshToken);

  await RefreshToken.create({
    userId: user._id,
    tokenHash,
    familyId: familyId || crypto.randomUUID(),
    expiresAt: generateToken.getRefreshExpiryDate(),
  });

  return { accessToken, refreshToken: rawRefreshToken };
}

function serializeUser(user) {
  return {
    id: user._id,
    fullName: user.fullName,
    phone: user.phone,
    email: user.email || null,
    role: user.role,
    tenantId: user.tenantId || null,
    isPhoneVerified: Boolean(user.isPhoneVerified),
    language: user.language || 'en',
  };
}

async function createOtpForUser(user, purpose) {
  // Invalidate prior unconsumed OTPs for the same purpose
  await OtpCode.updateMany(
    { userId: user._id, purpose, consumedAt: null },
    { $set: { consumedAt: new Date() } }
  );

  const code = generateOtpCode();
  const codeHash = generateToken.hashToken(code);

  await OtpCode.create({
    userId: user._id,
    phone: user.phone,
    purpose,
    codeHash,
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });

  // Free-tier dev/test mode: log/return code when SMS gateway is not configured
  return code;
}

async function registerPassenger(req, res) {
  requireStrings(req.body, ['fullName', 'phone', 'password']);
  const { fullName, phone, email, password, language } = req.body;

  if (password.length < 8) {
    throw httpError(400, 'Password must be at least 8 characters');
  }
  if (email !== undefined && typeof email !== 'string') {
    throw httpError(400, 'Email must be text');
  }

  const existing = await User.findOne({ phone }).setOptions({ skipTenantScope: true });
  if (existing) {
    throw httpError(409, 'A user with this phone number already exists');
  }

  const passwordHash = await bcrypt.hash(password, await bcrypt.genSalt(10));

  const user = await User.create({
    role: 'PASSENGER',
    fullName: fullName.trim(),
    phone: phone.trim(),
    email,
    passwordHash,
    language: language === 'am' ? 'am' : 'en',
  });

  const otp = await createOtpForUser(user, 'PHONE_VERIFY');
  const { accessToken, refreshToken } = await issueTokenPair(user);

  const payload = {
    token: accessToken,
    refreshToken,
    user: serializeUser(user),
  };

  if (process.env.NODE_ENV !== 'production') {
    payload.devOtp = otp;
  }

  res.status(201).json(payload);
}

async function login(req, res) {
  requireStrings(req.body, ['phone', 'password']);
  const { phone, password } = req.body;

  const user = await User.findOne({ phone })
    .setOptions({ skipTenantScope: true })
    .select('+passwordHash +failedLoginAttempts +lockUntil');

  if (!user) {
    throw httpError(401, 'Invalid phone number or password');
  }

  if (user.isActive === false) {
    throw httpError(403, 'Your account has been deactivated');
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    throw httpError(429, 'Account temporarily locked due to repeated failed login attempts. Try again later.');
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    const attempts = (user.failedLoginAttempts || 0) + 1;
    const update = { failedLoginAttempts: attempts };
    if (attempts >= MAX_LOGIN_ATTEMPTS) {
      update.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
    }
    await User.updateOne({ _id: user._id }, { $set: update }).setOptions({ skipTenantScope: true });
    throw httpError(401, 'Invalid phone number or password');
  }

  if (user.failedLoginAttempts > 0 || user.lockUntil) {
    await User.updateOne(
      { _id: user._id },
      { $set: { failedLoginAttempts: 0, lockUntil: null } }
    ).setOptions({ skipTenantScope: true });
  }

  if (user.tenantId) {
    const tenant = await Tenant.findById(user.tenantId);
    if (!tenant || tenant.status !== 'ACTIVE') {
      throw httpError(403, 'Your operator account is awaiting approval or has been suspended');
    }
  }

  const { accessToken, refreshToken } = await issueTokenPair(user);

  res.json({
    token: accessToken,
    refreshToken,
    user: serializeUser(user),
  });
}

async function refresh(req, res) {
  requireStrings(req.body, ['refreshToken']);
  const tokenHash = generateToken.hashToken(req.body.refreshToken);

  const stored = await RefreshToken.findOne({ tokenHash });
  if (!stored) {
    throw httpError(401, 'Invalid refresh token');
  }

  // Reuse detection: if an already-revoked token is presented, revoke its entire family
  if (stored.revokedAt) {
    await RefreshToken.updateMany(
      { familyId: stored.familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    throw httpError(401, 'Refresh token reuse detected. Please sign in again.');
  }

  if (stored.expiresAt <= new Date()) {
    throw httpError(401, 'Refresh token expired');
  }

  const user = await User.findById(stored.userId).setOptions({ skipTenantScope: true });
  if (!user || user.isActive === false) {
    throw httpError(401, 'User account is unavailable');
  }

  if (user.tenantId) {
    const tenant = await Tenant.findById(user.tenantId);
    if (!tenant || tenant.status !== 'ACTIVE') {
      throw httpError(403, 'Operator account is not active');
    }
  }

  const nextRawRefresh = generateToken.generateOpaqueToken();
  const nextHash = generateToken.hashToken(nextRawRefresh);

  stored.revokedAt = new Date();
  stored.replacedByTokenHash = nextHash;
  await stored.save();

  await RefreshToken.create({
    userId: user._id,
    tokenHash: nextHash,
    familyId: stored.familyId,
    expiresAt: generateToken.getRefreshExpiryDate(),
  });

  res.json({
    token: generateToken(user),
    refreshToken: nextRawRefresh,
    user: serializeUser(user),
  });
}

async function logout(req, res) {
  requireStrings(req.body, ['refreshToken']);
  const tokenHash = generateToken.hashToken(req.body.refreshToken);

  await RefreshToken.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  res.json({ message: 'Signed out successfully' });
}

async function logoutAll(req, res) {
  await RefreshToken.updateMany(
    { userId: req.user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  res.json({ message: 'Signed out of all devices' });
}

async function requestPhoneVerification(req, res) {
  if (req.user.isPhoneVerified) {
    return res.json({ message: 'Phone number is already verified' });
  }

  const otp = await createOtpForUser(req.user, 'PHONE_VERIFY');
  const response = { message: 'Verification code sent' };
  if (process.env.NODE_ENV !== 'production') {
    response.devOtp = otp;
  }
  res.json(response);
}

async function confirmPhoneVerification(req, res) {
  requireStrings(req.body, ['code']);
  const codeHash = generateToken.hashToken(req.body.code.trim());

  const otpDoc = await OtpCode.findOne({
    userId: req.user._id,
    purpose: 'PHONE_VERIFY',
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  if (!otpDoc) {
    throw httpError(400, 'Verification code is invalid or expired');
  }

  if (otpDoc.codeHash !== codeHash) {
    otpDoc.attempts += 1;
    if (otpDoc.attempts >= MAX_OTP_ATTEMPTS) {
      otpDoc.consumedAt = new Date();
    }
    await otpDoc.save();
    throw httpError(400, 'Incorrect verification code');
  }

  otpDoc.consumedAt = new Date();
  await otpDoc.save();

  await User.updateOne({ _id: req.user._id }, { $set: { isPhoneVerified: true } }).setOptions({
    skipTenantScope: true,
  });

  res.json({ message: 'Phone number verified successfully' });
}

async function changePassword(req, res) {
  requireStrings(req.body, ['currentPassword', 'newPassword']);
  const { currentPassword, newPassword } = req.body;

  if (newPassword.length < 8) {
    throw httpError(400, 'New password must be at least 8 characters');
  }

  const user = await User.findById(req.user._id)
    .setOptions({ skipTenantScope: true })
    .select('+passwordHash');

  const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isMatch) {
    throw httpError(401, 'Current password is incorrect');
  }

  user.passwordHash = await bcrypt.hash(newPassword, await bcrypt.genSalt(10));
  await user.save();

  await RefreshToken.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  res.json({ message: 'Password updated successfully' });
}

async function requestPasswordReset(req, res) {
  requireStrings(req.body, ['phone']);
  const user = await User.findOne({ phone: req.body.phone.trim() }).setOptions({
    skipTenantScope: true,
  });

  // Always return generic success message to prevent phone enumeration
  const response = { message: 'If an account matches this phone number, a reset code has been sent.' };
  if (user && user.isActive !== false) {
    const otp = await createOtpForUser(user, 'PASSWORD_RESET');
    if (process.env.NODE_ENV !== 'production') {
      response.devOtp = otp;
    }
  }

  res.json(response);
}

async function confirmPasswordReset(req, res) {
  requireStrings(req.body, ['phone', 'code', 'newPassword']);
  const { phone, code, newPassword } = req.body;

  if (newPassword.length < 8) {
    throw httpError(400, 'New password must be at least 8 characters');
  }

  const user = await User.findOne({ phone: phone.trim() }).setOptions({ skipTenantScope: true });
  if (!user) {
    throw httpError(400, 'Invalid reset code or phone number');
  }

  const otpDoc = await OtpCode.findOne({
    userId: user._id,
    purpose: 'PASSWORD_RESET',
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  if (!otpDoc || otpDoc.codeHash !== generateToken.hashToken(code.trim())) {
    if (otpDoc) {
      otpDoc.attempts += 1;
      if (otpDoc.attempts >= MAX_OTP_ATTEMPTS) otpDoc.consumedAt = new Date();
      await otpDoc.save();
    }
    throw httpError(400, 'Invalid or expired reset code');
  }

  otpDoc.consumedAt = new Date();
  await otpDoc.save();

  user.passwordHash = await bcrypt.hash(newPassword, await bcrypt.genSalt(10));
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  await RefreshToken.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  res.json({ message: 'Password has been reset successfully' });
}

async function updatePreferences(req, res) {
  const { language } = req.body;
  if (!['en', 'am'].includes(language)) {
    throw httpError(400, "Language must be 'en' or 'am'");
  }

  await User.updateOne({ _id: req.user._id }, { $set: { language } }).setOptions({
    skipTenantScope: true,
  });

  res.json({ message: 'Preferences updated', language });
}

async function getMe(req, res) {
  res.json({ user: serializeUser(req.user) });
}

module.exports = {
  registerPassenger,
  login,
  refresh,
  logout,
  logoutAll,
  requestPhoneVerification,
  confirmPhoneVerification,
  changePassword,
  requestPasswordReset,
  confirmPasswordReset,
  updatePreferences,
  getMe,
};
