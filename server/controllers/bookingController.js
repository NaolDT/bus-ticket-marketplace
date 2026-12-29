const Schedule = require('../models/Schedule');
const Tenant = require('../models/Tenant');
const Hold = require('../models/Hold');
const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Payment = require('../models/Payment');
const { tenantStorage } = require('../middleware/tenantContext');
const { generateBookingReference } = require('../utils/reference');
const ledgerService = require('../services/ledgerService');
const httpError = require('../utils/httpError');

function computeRefundByPolicy(booking, schedule, tenant, now = new Date()) {
  if (booking.status !== 'CONFIRMED') {
    return { refundPercent: 0, refundAmount: 0 };
  }

  const hoursBefore = (new Date(schedule.departureAt) - now) / (60 * 60 * 1000);
  const tiers =
    tenant && tenant.cancellationPolicy && Array.isArray(tenant.cancellationPolicy.tiers)
      ? [...tenant.cancellationPolicy.tiers]
      : [
          { minHoursBeforeDeparture: 24, refundPercent: 90 },
          { minHoursBeforeDeparture: 6, refundPercent: 50 },
          { minHoursBeforeDeparture: 0, refundPercent: 0 },
        ];

  tiers.sort((a, b) => b.minHoursBeforeDeparture - a.minHoursBeforeDeparture);
  const matchedTier = tiers.find((t) => hoursBefore >= t.minHoursBeforeDeparture) || { refundPercent: 0 };

  const refundAmount = Math.round((booking.totalAmount * matchedTier.refundPercent) / 100);
  return { refundPercent: matchedTier.refundPercent, refundAmount };
}

async function createBooking(req, res) {
  const { holdGroupId, passengers, paymentMethod = 'CHAPA' } = req.body;
  const idempotencyKey = req.headers['idempotency-key'] || req.body.idempotencyKey;

  if (idempotencyKey) {
    const existing = await Booking.findOne({
      user: req.user._id,
      idempotencyKey: String(idempotencyKey),
    }).setOptions({ skipTenantScope: true });

    if (existing) {
      return res.status(200).json({ booking: existing, idempotentReplay: true });
    }
  }

  if (!holdGroupId || !Array.isArray(passengers) || passengers.length === 0) {
    throw httpError(400, 'holdGroupId and passengers array are required');
  }

  const normalizedMethod = String(paymentMethod).toUpperCase();
  if (!['CHAPA', 'TELEBIRR', 'CASH'].includes(normalizedMethod)) {
    throw httpError(400, "paymentMethod must be 'CHAPA', 'TELEBIRR', or 'CASH'");
  }

  const now = new Date();
  const holds = await Hold.find({
    holdGroupId: String(holdGroupId),
    userId: req.user._id,
    expiresAt: { $gt: now },
  }).setOptions({ skipTenantScope: true });

  if (holds.length === 0) {
    throw httpError(409, 'Seat hold not found or has expired. Please select seats again.');
  }

  const heldSeats = holds.map((h) => h.seatNumber).sort((a, b) => a - b);
  const passengerSeats = passengers.map((p) => Number(p.seatNumber)).sort((a, b) => a - b);

  if (
    heldSeats.length !== passengerSeats.length ||
    heldSeats.some((seat, idx) => seat !== passengerSeats[idx])
  ) {
    throw httpError(400, 'Passengers list must match the exact seats in your hold');
  }

  for (const p of passengers) {
    if (typeof p.passengerName !== 'string' || p.passengerName.trim() === '') {
      throw httpError(400, `Passenger name is required for seat ${p.seatNumber}`);
    }
  }

  const scheduleId = holds[0].scheduleId;
  const tenantId = holds[0].tenantId;

  const [schedule, tenant] = await Promise.all([
    Schedule.findById(scheduleId).setOptions({ skipTenantScope: true }),
    Tenant.findById(tenantId),
  ]);

  if (!schedule || schedule.status !== 'SCHEDULED' || schedule.departureAt <= now) {
    throw httpError(400, 'Schedule is no longer available for booking');
  }

  if (!tenant || tenant.status !== 'ACTIVE' || !tenant.isActive) {
    throw httpError(404, 'Operator is no longer active');
  }

  const existingForHold = await Booking.findOne({
    holdGroupId: String(holdGroupId),
    status: { $in: ['PENDING_PAYMENT', 'PENDING_CASH', 'CONFIRMED'] },
  }).setOptions({ skipTenantScope: true });

  if (existingForHold) {
    return res.status(200).json({ booking: existingForHold, idempotentReplay: true });
  }

  // Server-side financial calculations in integer santim (PAY-05, PAY-07, BR-02)
  const totalAmount = schedule.price * holds.length;
  const commissionRateSnapshot = tenant.commissionRate;
  const commissionAmount = Math.round((totalAmount * commissionRateSnapshot) / 100);
  const netToTenant = totalAmount - commissionAmount;

  let bookingStatus = 'PENDING_PAYMENT';
  let bookingExpiresAt = holds[0].expiresAt;

  if (normalizedMethod === 'CASH') {
    const twentyFourHoursLater = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const threeHoursBeforeDeparture = new Date(schedule.departureAt.getTime() - 3 * 60 * 60 * 1000);
    const counterExpiry =
      twentyFourHoursLater < threeHoursBeforeDeparture
        ? twentyFourHoursLater
        : threeHoursBeforeDeparture;

    if (counterExpiry <= now) {
      throw httpError(400, 'Pay at counter is not available within 3 hours of departure');
    }

    bookingStatus = 'PENDING_CASH';
    bookingExpiresAt = counterExpiry;

    await Hold.updateMany(
      { holdGroupId: String(holdGroupId) },
      { $set: { expiresAt: counterExpiry } }
    ).setOptions({ skipTenantScope: true });
  }

  const booking = await tenantStorage.run({ tenantId }, async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await Booking.create({
          tenantId,
          user: req.user._id,
          schedule: schedule._id,
          reference: generateBookingReference(),
          status: bookingStatus,
          boardingPoint: holds[0].boardingPoint || '',
          passengers: passengers.map((p) => ({
            seatNumber: Number(p.seatNumber),
            passengerName: p.passengerName.trim(),
          })),
          seatCount: holds.length,
          totalAmount,
          commissionRateSnapshot,
          commissionAmount,
          netToTenant,
          paymentMethod: normalizedMethod,
          holdGroupId: String(holdGroupId),
          ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey) } : {}),
          expiresAt: bookingExpiresAt,
        });
      } catch (err) {
        if (err && err.code === 11000 && err.keyPattern && err.keyPattern.reference) {
          continue;
        }
        throw err;
      }
    }
    throw httpError(500, 'Could not generate a unique booking reference');
  });

  res.status(201).json({ booking });
}

async function listMyBookings(req, res) {
  const { filter } = req.query;
  const now = new Date();

  const bookings = await Booking.find({ user: req.user._id })
    .setOptions({ skipTenantScope: true })
    .populate({
      path: 'schedule',
      select: 'originCity destinationCity departureAt arrivalAt price status',
      options: { skipTenantScope: true },
    })
    .populate({
      path: 'tenantId',
      select: 'name slug logoUrl supportPhone',
    })
    .sort({ createdAt: -1 });

  let filtered = bookings;
  if (filter === 'upcoming') {
    filtered = bookings.filter(
      (b) =>
        b.schedule &&
        new Date(b.schedule.departureAt) >= now &&
        ['HELD', 'PENDING_PAYMENT', 'PENDING_CASH', 'CONFIRMED'].includes(b.status)
    );
  } else if (filter === 'past') {
    filtered = bookings.filter(
      (b) =>
        !b.schedule ||
        new Date(b.schedule.departureAt) < now ||
        ['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(b.status)
    );
  }

  res.json({ count: filtered.length, bookings: filtered });
}

// BKG-08: Retrieve a booking with reference and phone
async function lookupBooking(req, res) {
  const { reference, phone } = req.query;
  if (!reference || !phone) {
    throw httpError(400, 'reference and phone query parameters are required');
  }

  const booking = await Booking.findOne({ reference: String(reference).trim().toUpperCase() })
    .setOptions({ skipTenantScope: true })
    .populate({ path: 'user', select: 'fullName phone', options: { skipTenantScope: true } })
    .populate({
      path: 'schedule',
      select: 'originCity destinationCity departureAt arrivalAt price status',
      options: { skipTenantScope: true },
    })
    .populate('tenantId', 'name slug supportPhone');

  if (!booking || !booking.user || booking.user.phone !== String(phone).trim()) {
    throw httpError(404, 'Booking not found for this reference and phone number');
  }

  const tickets = await Ticket.find({ bookingId: booking._id }).setOptions({
    skipTenantScope: true,
  });

  res.json({ booking, tickets });
}

async function loadAuthorizedBooking(bookingId, user) {
  const booking = await Booking.findById(bookingId).setOptions({ skipTenantScope: true });
  if (!booking) {
    throw httpError(404, 'Booking not found');
  }

  const isOwner = booking.user.toString() === user._id.toString();
  const isTenantOperator =
    user.tenantId &&
    booking.tenantId.toString() === user.tenantId.toString() &&
    ['TENANT_ADMIN', 'STAFF'].includes(user.role);
  const isSuperAdmin = user.role === 'SUPER_ADMIN';

  if (!isOwner && !isTenantOperator && !isSuperAdmin) {
    throw httpError(404, 'Booking not found');
  }

  return booking;
}

async function getCancelPreview(req, res) {
  const booking = await loadAuthorizedBooking(req.params.id, req.user);
  const [schedule, tenant] = await Promise.all([
    Schedule.findById(booking.schedule).setOptions({ skipTenantScope: true }),
    Tenant.findById(booking.tenantId),
  ]);

  const { refundPercent, refundAmount } = computeRefundByPolicy(booking, schedule, tenant);

  res.json({
    bookingId: booking._id,
    reference: booking.reference,
    status: booking.status,
    totalAmount: booking.totalAmount,
    refundPercent,
    refundAmount,
  });
}

async function cancelBooking(req, res) {
  const booking = await loadAuthorizedBooking(req.params.id, req.user);

  if (['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(booking.status)) {
    throw httpError(400, `Booking is already ${booking.status}`);
  }

  const boardedTicket = await Ticket.findOne({
    bookingId: booking._id,
    status: 'BOARDED',
  }).setOptions({ skipTenantScope: true });

  if (boardedTicket) {
    throw httpError(400, 'A BOARDED ticket cannot be cancelled or refunded (BR-08)');
  }

  const [schedule, tenant] = await Promise.all([
    Schedule.findById(booking.schedule).setOptions({ skipTenantScope: true }),
    Tenant.findById(booking.tenantId),
  ]);

  const { refundPercent, refundAmount } = computeRefundByPolicy(booking, schedule, tenant);
  const reason = (req.body && req.body.reason) ? String(req.body.reason).trim() : 'Cancelled by user';

  const wasConfirmed = booking.status === 'CONFIRMED';

  await tenantStorage.run({ tenantId: booking.tenantId }, async () => {
    booking.status = refundAmount > 0 ? 'REFUNDED' : 'CANCELLED';
    booking.refundAmount = refundAmount;
    booking.cancellationReason = reason;
    booking.cancelledAt = new Date();
    await booking.save();

    if (booking.holdGroupId) {
      await Hold.deleteMany({ holdGroupId: booking.holdGroupId });
    }

    await Ticket.updateMany(
      { bookingId: booking._id, status: 'VALID' },
      { $set: { status: refundAmount > 0 ? 'REFUNDED' : 'CANCELLED' } }
    );

    if (wasConfirmed) {
      const payment = await Payment.findOne({ bookingId: booking._id, status: 'SUCCEEDED' });
      if (payment && refundAmount > 0) {
        payment.refundedAmount = refundAmount;
        payment.status = refundAmount >= payment.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        payment.refundReason = reason;
        await payment.save();
      }
      if (refundAmount > 0) {
        await ledgerService.recordRefund({
          tenantId: booking.tenantId,
          booking,
          paymentId: payment ? payment._id : null,
          refundAmount,
          reverseCommission: false,
          reason,
        });
      }
    }
  });

  res.json({
    message: 'Booking cancelled successfully',
    refundPercent,
    refundAmount,
    booking,
  });
}

module.exports = {
  createBooking,
  listMyBookings,
  lookupBooking,
  getCancelPreview,
  cancelBooking,
  computeRefundByPolicy,
};
