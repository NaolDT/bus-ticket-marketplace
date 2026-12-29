const express = require('express');
const {
  getPlatformSettings,
  updatePlatformSettings,
  listAuditLogs,
  listBookingsAdmin,
  issueManualRefundAdmin,
  searchUsersAdmin,
  updateUserStatusAdmin,
  createAnnouncement,
} = require('../controllers/adminController');
const { getSuperAdminDashboardReport } = require('../controllers/reportController');
const { removeReviewAdmin } = require('../controllers/reviewController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect, authorize('SUPER_ADMIN'));

// ADM-01: Settings
router.get('/settings', getPlatformSettings);
router.patch('/settings', updatePlatformSettings);

// ADM-02: Audit log
router.get('/audit-logs', listAuditLogs);

// ADM-03: Bookings & manual refund
router.get('/bookings', listBookingsAdmin);
router.post('/bookings/:id/refund', issueManualRefundAdmin);

// ADM-04: User search & deactivation
router.get('/users', searchUsersAdmin);
router.patch('/users/:id/status', updateUserStatusAdmin);

// REV-02: Moderation
router.patch('/reviews/:id/remove', removeReviewAdmin);

// ADM-05: Announcements
router.post('/announcements', createAnnouncement);

// RPT-02 & RPT-03: Super Admin dashboard & CSV export
router.get('/reports/dashboard', getSuperAdminDashboardReport);

module.exports = router;
