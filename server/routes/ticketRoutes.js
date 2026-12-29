const express = require('express');
const {
  getTicketsForBooking,
  downloadTicketPdf,
  resendTicket,
} = require('../controllers/ticketController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.get('/booking/:bookingId', getTicketsForBooking);
router.get('/:id/pdf', downloadTicketPdf);
router.post('/:id/resend', resendTicket);

module.exports = router;
