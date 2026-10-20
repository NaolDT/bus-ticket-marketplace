const express = require('express');
const { registerTenant, approveTenant } = require('../controllers/tenantController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.post('/register', registerTenant);
router.patch('/:id/approve', protect, authorize('SUPER_ADMIN'), approveTenant);

module.exports = router;