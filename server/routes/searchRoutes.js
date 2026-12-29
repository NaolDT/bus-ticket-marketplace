const express = require('express');
const { searchSchedules, getScheduleSeats } = require('../controllers/searchController');
const { searchLimiter } = require('../middleware/rateLimit');

const router = express.Router();

router.get('/schedules', searchLimiter, searchSchedules);
router.get('/schedules/:scheduleId/seats', searchLimiter, getScheduleSeats);

module.exports = router;
