const express = require('express');
const {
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
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');

const router = express.Router();

router.post('/register', authLimiter, registerPassenger);
router.post('/login', authLimiter, login);
router.post('/refresh', authLimiter, refresh);
router.post('/logout', logout);
router.post('/logout-all', protect, logoutAll);

router.get('/me', protect, getMe);
router.patch('/preferences', protect, updatePreferences);

router.post('/verify-phone/request', protect, authLimiter, requestPhoneVerification);
router.post('/verify-phone/confirm', protect, authLimiter, confirmPhoneVerification);

router.post('/password/change', protect, changePassword);
router.post('/password/reset-request', authLimiter, requestPasswordReset);
router.post('/password/reset-confirm', authLimiter, confirmPasswordReset);

module.exports = router;
