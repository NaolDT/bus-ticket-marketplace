const express = require('express');
const {
  createBooking,
  listMyBookings,
  lookupBooking,
  getCancelPreview,
  cancelBooking,
} = require('../controllers/bookingController');
const { protect } = require('../middleware/auth');

const router = express.Router();

// Public guest/passenger lookup by reference + phone (BKG-08)
router.get('/lookup', lookupBooking);

// Authenticated passenger/operator booking actions
router.post('/', protect, createBooking);
router.get('/my', protect, listMyBookings);
router.get('/:id/cancel-preview', protect, getCancelPreview);
router.post('/:id/cancel', protect, cancelBooking);

module.exports = router;
