const express = require('express');
const { listCities, createCity, addTerminal } = require('../controllers/masterController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// Public: operators & passengers can browse master cities
router.get('/cities', listCities);

// Super Admin: manage cities and terminals
router.post('/cities', protect, authorize('SUPER_ADMIN'), createCity);
router.post('/cities/:cityId/terminals', protect, authorize('SUPER_ADMIN'), addTerminal);

module.exports = router;
