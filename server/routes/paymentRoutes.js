const express = require('express');
const {
  initiatePayment,
  handleWebhook,
  getBookingPaymentStatus,
  generatePayoutStatement,
  listPayoutsAdmin,
  markPayoutPaid,
  getReconciliationReport,
} = require('../controllers/paymentController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// Provider callbacks (verified by HMAC signature + server-side status check)
router.post('/webhook/:provider', handleWebhook);

// Passenger payment initiation & status polling
router.post('/initiate', protect, initiatePayment);
router.get('/booking/:bookingId/status', protect, getBookingPaymentStatus);

// Super Admin settlements & reconciliation
router.post('/payouts/generate', protect, authorize('SUPER_ADMIN'), generatePayoutStatement);
router.get('/payouts', protect, authorize('SUPER_ADMIN'), listPayoutsAdmin);
router.patch('/payouts/:id/mark-paid', protect, authorize('SUPER_ADMIN'), markPayoutPaid);
router.get('/reconciliation', protect, authorize('SUPER_ADMIN'), getReconciliationReport);

module.exports = router;
