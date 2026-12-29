const express = require('express');
const {
  registerTenant,
  listTenants,
  approveTenant,
  rejectTenant,
  suspendTenant,
  reactivateTenant,
  updateCommission,
} = require('../controllers/tenantController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.post('/register', registerTenant);
router.get('/', protect, authorize('SUPER_ADMIN'), listTenants);
router.patch('/:id/approve', protect, authorize('SUPER_ADMIN'), approveTenant);
router.patch('/:id/reject', protect, authorize('SUPER_ADMIN'), rejectTenant);
router.patch('/:id/suspend', protect, authorize('SUPER_ADMIN'), suspendTenant);
router.patch('/:id/reactivate', protect, authorize('SUPER_ADMIN'), reactivateTenant);
router.patch('/:id/commission', protect, authorize('SUPER_ADMIN'), updateCommission);

module.exports = router;
