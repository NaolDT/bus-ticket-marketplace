const crypto = require('node:crypto');
const Ticket = require('../models/Ticket');
const Hold = require('../models/Hold');
const User = require('../models/User');
const { tenantStorage } = require('../middleware/tenantContext');
const { generateTicketCode } = require('../utils/reference');
const ledgerService = require('./ledgerService');
const notificationService = require('./notificationService');

function getSigningSecret() {
  return process.env.QR_SIGNING_SECRET || process.env.JWT_SECRET || 'dev-qr-secret';
}

function signTicketPayload({ ticketCode, scheduleId, seatNumber }) {
  const canonical = `${ticketCode}|${String(scheduleId)}|${Number(seatNumber)}`;
  return crypto.createHmac('sha256', getSigningSecret()).update(canonical).digest('hex');
}

function verifyTicketSignature({ ticketCode, scheduleId, seatNumber, signature }) {
  if (!ticketCode || !scheduleId || !seatNumber || typeof signature !== 'string') {
    return false;
  }
  const expected = signTicketPayload({ ticketCode, scheduleId, seatNumber });
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function buildQrPayload(ticket) {
  return JSON.stringify({
    code: ticket.code,
    scheduleId: String(ticket.scheduleId),
    seatNumber: ticket.seatNumber,
    sig: ticket.qrSignature,
  });
}

async function confirmBookingAndIssueTickets({ booking, payment }) {
  return tenantStorage.run({ tenantId: booking.tenantId }, async () => {
    if (booking.status === 'CONFIRMED') {
      const existingTickets = await Ticket.find({ bookingId: booking._id });
      await ledgerService.recordSaleAndCommission({
        tenantId: booking.tenantId,
        booking,
        paymentId: payment ? payment._id : null,
      });
      return { confirmed: true, idempotent: true, tickets: existingTickets };
    }

    if (['CANCELLED', 'REFUNDED'].includes(booking.status)) {
      return {
        confirmed: false,
        autoRefunded: true,
        reason: `Booking already ${booking.status}`,
      };
    }

    const seatNumbers = booking.passengers.map((p) => p.seatNumber);

    // Check if any seat was already sold after hold expiry (PAY-06)
    const takenTickets = await Ticket.find({
      scheduleId: booking.schedule,
      seatNumber: { $in: seatNumbers },
      status: { $in: ['VALID', 'BOARDED'] },
    }).lean();

    if (takenTickets.length > 0) {
      booking.status = 'REFUNDED';
      booking.refundAmount = booking.totalAmount;
      booking.cancellationReason = 'Seats sold after hold expired (auto-refunded)';
      booking.cancelledAt = new Date();
      await booking.save();

      if (payment) {
        payment.status = 'REFUNDED';
        payment.refundedAmount = payment.amount;
        payment.refundReason = 'Late payment after hold expiry; seats unavailable';
        await payment.save();
      }

      return {
        confirmed: false,
        autoRefunded: true,
        reason: 'Seats are no longer available after hold expiration',
      };
    }

    const ticketDocs = booking.passengers.map((p) => {
      const code = generateTicketCode();
      return {
        tenantId: booking.tenantId,
        bookingId: booking._id,
        scheduleId: booking.schedule,
        seatNumber: p.seatNumber,
        passengerName: p.passengerName,
        code,
        qrSignature: signTicketPayload({
          ticketCode: code,
          scheduleId: booking.schedule,
          seatNumber: p.seatNumber,
        }),
        status: 'VALID',
      };
    });

    let tickets;
    try {
      tickets = await Ticket.insertMany(ticketDocs, { ordered: true });
    } catch (err) {
      // Compensating cleanup if a seat was concurrently claimed
      await Ticket.deleteMany({ bookingId: booking._id });

      if (err && (err.code === 11000 || (err.writeErrors && err.writeErrors.length > 0))) {
        booking.status = 'REFUNDED';
        booking.refundAmount = booking.totalAmount;
        booking.cancellationReason = 'Concurrent seat sale conflict (auto-refunded)';
        booking.cancelledAt = new Date();
        await booking.save();

        if (payment) {
          payment.status = 'REFUNDED';
          payment.refundedAmount = payment.amount;
          payment.refundReason = 'Concurrent seat conflict; automatic refund issued';
          await payment.save();
        }

        return {
          confirmed: false,
          autoRefunded: true,
          reason: 'Seat conflict during confirmation',
        };
      }
      throw err;
    }

    booking.status = 'CONFIRMED';
    booking.expiresAt = null;
    await booking.save();

    if (booking.holdGroupId) {
      await Hold.deleteMany({ holdGroupId: booking.holdGroupId });
    }

    await ledgerService.recordSaleAndCommission({
      tenantId: booking.tenantId,
      booking,
      paymentId: payment ? payment._id : null,
    });

    const user = await User.findById(booking.user)
      .setOptions({ skipTenantScope: true })
      .select('language')
      .lean();
    await notificationService.sendNotification({
      userId: booking.user,
      tenantId: booking.tenantId,
      event: 'BOOKING_CONFIRMED',
      channel: 'IN_APP',
      language: (user && user.language) || 'en',
      data: { reference: booking.reference },
    });

    return {
      confirmed: true,
      idempotent: false,
      tickets,
    };
  });
}

module.exports = {
  signTicketPayload,
  verifyTicketSignature,
  buildQrPayload,
  confirmBookingAndIssueTickets,
};
