const express = require('express');
const { protect, authorize, requireTenantMember } = require('../middleware/auth');
const { resolveTenant } = require('../middleware/tenantContext');
const { getTenantProfile, updateTenantProfile } = require('../controllers/tenantController');
const {
  createBus,
  listBuses,
  getBus,
  updateBus,
  deactivateBus,
  reactivateBus,
} = require('../controllers/busController');
const {
  createRoute,
  listRoutes,
  getRoute,
  updateRoute,
  toggleRouteStatus,
} = require('../controllers/routeController');
const {
  createSchedule,
  createRecurringSchedules,
  listSchedules,
  getSchedule,
  updateSchedule,
  updateScheduleStatus,
  cancelSchedule,
} = require('../controllers/scheduleController');
const {
  createStaff,
  listStaff,
  deactivateStaff,
  reactivateStaff,
} = require('../controllers/staffController');
const {
  sellCounterTickets,
  collectCashForBooking,
  scanBoardingTicket,
  getScheduleManifest,
  getDailyCashReconciliation,
} = require('../controllers/opsController');
const { listTenantPayouts } = require('../controllers/paymentController');
const { replyToReview } = require('../controllers/reviewController');
const { getTenantDashboardReport } = require('../controllers/reportController');

const router = express.Router({ mergeParams: true });

// All routes here require tenant resolution, authentication, and operator membership
router.use(resolveTenant);
router.use(protect);
router.use(requireTenantMember);

// Operator Profile (TEN-04, TEN-07)
router.get('/profile', authorize('TENANT_ADMIN', 'STAFF'), getTenantProfile);
router.patch('/profile', authorize('TENANT_ADMIN'), updateTenantProfile);

// Staff management (TEN-06)
router.post('/staff', authorize('TENANT_ADMIN'), createStaff);
router.get('/staff', authorize('TENANT_ADMIN'), listStaff);
router.patch('/staff/:id/deactivate', authorize('TENANT_ADMIN'), deactivateStaff);
router.patch('/staff/:id/reactivate', authorize('TENANT_ADMIN'), reactivateStaff);

// Fleet / Buses
router.post('/buses', authorize('TENANT_ADMIN'), createBus);
router.get('/buses', authorize('TENANT_ADMIN', 'STAFF'), listBuses);
router.get('/buses/:id', authorize('TENANT_ADMIN', 'STAFF'), getBus);
router.patch('/buses/:id', authorize('TENANT_ADMIN'), updateBus);
router.patch('/buses/:id/deactivate', authorize('TENANT_ADMIN'), deactivateBus);
router.patch('/buses/:id/reactivate', authorize('TENANT_ADMIN'), reactivateBus);

// Routes
router.post('/routes', authorize('TENANT_ADMIN'), createRoute);
router.get('/routes', authorize('TENANT_ADMIN', 'STAFF'), listRoutes);
router.get('/routes/:id', authorize('TENANT_ADMIN', 'STAFF'), getRoute);
router.patch('/routes/:id', authorize('TENANT_ADMIN'), updateRoute);
router.patch('/routes/:id/toggle-status', authorize('TENANT_ADMIN'), toggleRouteStatus);

// Schedules
router.post('/schedules', authorize('TENANT_ADMIN'), createSchedule);
router.post('/schedules/recurring', authorize('TENANT_ADMIN'), createRecurringSchedules);
router.get('/schedules', authorize('TENANT_ADMIN', 'STAFF'), listSchedules);
router.get('/schedules/:id', authorize('TENANT_ADMIN', 'STAFF'), getSchedule);
router.patch('/schedules/:id', authorize('TENANT_ADMIN'), updateSchedule);
router.patch('/schedules/:id/status', authorize('TENANT_ADMIN', 'STAFF'), updateScheduleStatus);
router.patch('/schedules/:id/cancel', authorize('TENANT_ADMIN'), cancelSchedule);

// Staff & Counter Operations (OPS-01..05, PAY-02)
router.post('/ops/counter-sale', authorize('TENANT_ADMIN', 'STAFF'), sellCounterTickets);
router.post('/ops/bookings/:bookingId/collect-cash', authorize('TENANT_ADMIN', 'STAFF'), collectCashForBooking);
router.post('/ops/boarding/scan', authorize('TENANT_ADMIN', 'STAFF'), scanBoardingTicket);
router.get('/ops/schedules/:scheduleId/manifest', authorize('TENANT_ADMIN', 'STAFF'), getScheduleManifest);
router.get('/ops/cash-reconciliation', authorize('TENANT_ADMIN', 'STAFF'), getDailyCashReconciliation);

// Tenant Settlement Statements (PAY-09)
router.get('/payouts', authorize('TENANT_ADMIN'), listTenantPayouts);

// Tenant Reviews & Dashboard Reports (REV-02, RPT-01, RPT-03)
router.post('/reviews/:id/reply', authorize('TENANT_ADMIN'), replyToReview);
router.get('/reports/dashboard', authorize('TENANT_ADMIN'), getTenantDashboardReport);

module.exports = router;
