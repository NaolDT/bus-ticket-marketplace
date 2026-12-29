const Schedule = require('../models/Schedule');
const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Hold = require('../models/Hold');
const Payment = require('../models/Payment');
const ledgerService = require('../services/ledgerService');
const httpError = require('../utils/httpError');

const TURNAROUND_BUFFER_MINUTES = 60; // Configurable turnaround buffer in minutes (SCH-02)
const MAX_RECURRING_DAYS = 90; // SCH-03

async function checkBusAvailability(busId, departureAt, arrivalAt, excludeScheduleId = null) {
  const bufferMs = TURNAROUND_BUFFER_MINUTES * 60 * 1000;
  const startWindow = new Date(new Date(departureAt).getTime() - bufferMs);
  const endWindow = new Date(new Date(arrivalAt).getTime() + bufferMs);

  const query = {
    bus: busId,
    status: { $in: ['SCHEDULED', 'BOARDING', 'DEPARTED'] },
    $or: [
      { departureAt: { $gte: startWindow, $lte: endWindow } },
      { arrivalAt: { $gte: startWindow, $lte: endWindow } },
      { departureAt: { $lte: startWindow }, arrivalAt: { $gte: endWindow } },
    ],
  };

  if (excludeScheduleId) {
    query._id = { $ne: excludeScheduleId };
  }

  return Schedule.findOne(query);
}

async function createSchedule(req, res) {
  const { busId, routeId, departureAt, arrivalAt, priceOverride } = req.body;

  if (!busId || !routeId || !departureAt) {
    throw httpError(400, 'busId, routeId, and departureAt are required');
  }

  const bus = await Bus.findById(busId);
  if (!bus) {
    throw httpError(404, 'Bus not found');
  }
  if (!bus.isActive) {
    throw httpError(400, 'Cannot assign an inactive bus to a new schedule');
  }

  const route = await Route.findById(routeId);
  if (!route) {
    throw httpError(404, 'Route not found');
  }
  if (!route.isActive) {
    throw httpError(400, 'Cannot schedule on an inactive route');
  }

  const departureDate = new Date(departureAt);
  if (Number.isNaN(departureDate.getTime())) {
    throw httpError(400, 'Invalid departure date/time');
  }

  let arrivalDate;
  if (arrivalAt) {
    arrivalDate = new Date(arrivalAt);
    if (Number.isNaN(arrivalDate.getTime())) {
      throw httpError(400, 'Invalid arrival date/time');
    }
  } else {
    arrivalDate = new Date(departureDate.getTime() + route.durationMinutes * 60 * 1000);
  }

  if (arrivalDate <= departureDate) {
    throw httpError(400, 'Arrival time must be after departure time');
  }

  const conflicting = await checkBusAvailability(bus._id, departureDate, arrivalDate);
  if (conflicting) {
    throw httpError(
      409,
      `Schedule conflict: Bus ${bus.plateNumber} already has a trip scheduled from ${conflicting.departureAt.toISOString()} to ${conflicting.arrivalAt.toISOString()} (including ${TURNAROUND_BUFFER_MINUTES}m turnaround buffer)`
    );
  }

  let finalPrice = route.basePrice;
  if (priceOverride !== undefined) {
    const override = Number(priceOverride);
    if (!Number.isInteger(override) || override < 0) {
      throw httpError(400, 'Price override must be a non-negative integer amount in santim');
    }
    finalPrice = override;
  }

  const schedule = await Schedule.create({
    bus: bus._id,
    route: route._id,
    departureAt: departureDate,
    arrivalAt: arrivalDate,
    price: finalPrice,
    originCity: route.origin.city,
    destinationCity: route.destination.city,
    totalSeats: bus.totalSeats,
    availableSeats: bus.totalSeats,
    status: 'SCHEDULED',
  });

  const populated = await Schedule.findById(schedule._id)
    .populate('bus', 'plateNumber busType facilities totalSeats')
    .populate('route');

  res.status(201).json({ schedule: populated });
}

// SCH-03: Recurring schedules (DAILY or WEEKLY up to 90 days ahead)
async function createRecurringSchedules(req, res) {
  const { busId, routeId, startDepartureAt, frequency, endDate, priceOverride } = req.body;

  if (!busId || !routeId || !startDepartureAt || !frequency || !endDate) {
    throw httpError(400, 'busId, routeId, startDepartureAt, frequency, and endDate are required');
  }

  const normalizedFreq = String(frequency).toUpperCase();
  if (!['DAILY', 'WEEKLY'].includes(normalizedFreq)) {
    throw httpError(400, "frequency must be 'DAILY' or 'WEEKLY'");
  }

  const bus = await Bus.findById(busId);
  if (!bus || !bus.isActive) {
    throw httpError(400, 'Active bus not found');
  }

  const route = await Route.findById(routeId);
  if (!route || !route.isActive) {
    throw httpError(400, 'Active route not found');
  }

  const start = new Date(startDepartureAt);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw httpError(400, 'Invalid startDepartureAt or endDate');
  }

  const maxEnd = new Date(start.getTime() + MAX_RECURRING_DAYS * 24 * 60 * 60 * 1000);
  if (end > maxEnd) {
    throw httpError(400, `Recurring schedules can be generated at most ${MAX_RECURRING_DAYS} days ahead`);
  }

  let finalPrice = route.basePrice;
  if (priceOverride !== undefined) {
    const override = Number(priceOverride);
    if (!Number.isInteger(override) || override < 0) {
      throw httpError(400, 'Price override must be a non-negative integer amount in santim');
    }
    finalPrice = override;
  }

  const stepDays = normalizedFreq === 'WEEKLY' ? 7 : 1;
  const created = [];
  const skippedConflicts = [];

  for (let cursor = new Date(start); cursor <= end; cursor = new Date(cursor.getTime() + stepDays * 86400000)) {
    const arrival = new Date(cursor.getTime() + route.durationMinutes * 60 * 1000);
    const conflict = await checkBusAvailability(bus._id, cursor, arrival);
    if (conflict) {
      skippedConflicts.push({ departureAt: cursor.toISOString(), conflictingScheduleId: conflict._id });
      continue;
    }

    const schedule = await Schedule.create({
      bus: bus._id,
      route: route._id,
      departureAt: cursor,
      arrivalAt: arrival,
      price: finalPrice,
      originCity: route.origin.city,
      destinationCity: route.destination.city,
      totalSeats: bus.totalSeats,
      availableSeats: bus.totalSeats,
      status: 'SCHEDULED',
    });
    created.push(schedule);
  }

  res.status(201).json({
    createdCount: created.length,
    skippedCount: skippedConflicts.length,
    schedules: created,
    skippedConflicts,
  });
}

async function listSchedules(req, res) {
  const { status, origin, destination, date } = req.query;
  const filter = {};

  if (status) {
    filter.status = status;
  }
  if (origin) {
    filter.originCity = new RegExp(`^${origin.trim()}$`, 'i');
  }
  if (destination) {
    filter.destinationCity = new RegExp(`^${destination.trim()}$`, 'i');
  }
  if (date) {
    const startOfDay = new Date(date);
    const endOfDay = new Date(date);
    endOfDay.setDate(endOfDay.getDate() + 1);
    filter.departureAt = { $gte: startOfDay, $lt: endOfDay };
  }

  const schedules = await Schedule.find(filter)
    .populate('bus', 'plateNumber busType facilities totalSeats')
    .populate('route')
    .sort({ departureAt: 1 });

  res.json({ count: schedules.length, schedules });
}

async function getSchedule(req, res) {
  const schedule = await Schedule.findById(req.params.id)
    .populate('bus', 'plateNumber busType facilities totalSeats seatLayout')
    .populate('route');

  if (!schedule) {
    throw httpError(404, 'Schedule not found');
  }

  res.json({ schedule });
}

// SCH-05: Price and time editable freely until first booking; afterwards price locked & time change flagged
async function updateSchedule(req, res) {
  const schedule = await Schedule.findById(req.params.id).populate('route');
  if (!schedule) {
    throw httpError(404, 'Schedule not found');
  }

  if (['DEPARTED', 'COMPLETED', 'CANCELLED'].includes(schedule.status)) {
    throw httpError(400, `Cannot edit schedule in ${schedule.status} state`);
  }

  const existingBookings = await Booking.countDocuments({
    schedule: schedule._id,
    status: { $in: ['PENDING_PAYMENT', 'PENDING_CASH', 'CONFIRMED'] },
  });

  const hasBookings = existingBookings > 0;
  const { price, departureAt, arrivalAt } = req.body;

  if (price !== undefined) {
    if (hasBookings) {
      throw httpError(400, 'Cannot change price after bookings have been made (BR-05)');
    }
    const numPrice = Number(price);
    if (!Number.isInteger(numPrice) || numPrice < 0) {
      throw httpError(400, 'Price must be a non-negative integer amount in santim');
    }
    schedule.price = numPrice;
  }

  let timeChanged = false;
  if (departureAt !== undefined || arrivalAt !== undefined) {
    const nextDeparture = departureAt ? new Date(departureAt) : schedule.departureAt;
    const nextArrival = arrivalAt
      ? new Date(arrivalAt)
      : new Date(nextDeparture.getTime() + (schedule.route ? schedule.route.durationMinutes : 60) * 60 * 1000);

    if (Number.isNaN(nextDeparture.getTime()) || Number.isNaN(nextArrival.getTime()) || nextArrival <= nextDeparture) {
      throw httpError(400, 'Invalid departure or arrival time');
    }

    const conflict = await checkBusAvailability(schedule.bus, nextDeparture, nextArrival, schedule._id);
    if (conflict) {
      throw httpError(409, 'Schedule conflict with another trip for this bus');
    }

    timeChanged =
      nextDeparture.getTime() !== schedule.departureAt.getTime() ||
      nextArrival.getTime() !== schedule.arrivalAt.getTime();
    schedule.departureAt = nextDeparture;
    schedule.arrivalAt = nextArrival;
  }

  await schedule.save();

  res.json({
    schedule,
    passengersNotified: Boolean(hasBookings && timeChanged),
    affectedBookingsCount: existingBookings,
  });
}

async function updateScheduleStatus(req, res) {
  const { status } = req.body;
  const validStatuses = ['SCHEDULED', 'BOARDING', 'DEPARTED', 'COMPLETED', 'CANCELLED'];

  if (!validStatuses.includes(status)) {
    throw httpError(400, `Invalid status. Must be one of: ${validStatuses.join(', ')}`);
  }

  const schedule = await Schedule.findById(req.params.id);
  if (!schedule) {
    throw httpError(404, 'Schedule not found');
  }

  if (schedule.status === 'COMPLETED' || schedule.status === 'CANCELLED') {
    throw httpError(400, `Cannot transition schedule from terminal state ${schedule.status}`);
  }

  if (status === 'CANCELLED') {
    return cancelScheduleInternal(schedule, req.body.reason || 'Cancelled by operator', res);
  }

  schedule.status = status;
  await schedule.save();

  res.json({ message: `Schedule status updated to ${status}`, schedule });
}

// SCH-06 / BR-04: Cancel schedule and full-refund confirmed bookings
async function cancelSchedule(req, res) {
  const schedule = await Schedule.findById(req.params.id);
  if (!schedule) {
    throw httpError(404, 'Schedule not found');
  }

  if (schedule.status === 'COMPLETED' || schedule.status === 'CANCELLED') {
    throw httpError(400, `Schedule is already ${schedule.status}`);
  }

  return cancelScheduleInternal(schedule, req.body.reason || 'Cancelled by operator', res);
}

async function cancelScheduleInternal(schedule, reason, res) {
  schedule.status = 'CANCELLED';
  await schedule.save();

  // Release any holds on this schedule
  await Hold.deleteMany({ scheduleId: schedule._id });

  // Cancel pending bookings & mark confirmed bookings for full refund
  const now = new Date();
  await Booking.updateMany(
    { schedule: schedule._id, status: { $in: ['HELD', 'PENDING_PAYMENT', 'PENDING_CASH'] } },
    { $set: { status: 'CANCELLED', cancellationReason: reason, cancelledAt: now } }
  );

  const confirmedBookings = await Booking.find({
    schedule: schedule._id,
    status: 'CONFIRMED',
  });

  for (const booking of confirmedBookings) {
    booking.status = 'REFUNDED';
    booking.refundAmount = booking.totalAmount;
    booking.cancellationReason = reason;
    booking.cancelledAt = now;
    await booking.save();

    const payment = await Payment.findOne({ bookingId: booking._id, status: 'SUCCEEDED' });
    if (payment) {
      payment.status = 'REFUNDED';
      payment.refundedAmount = payment.amount;
      payment.refundReason = reason;
      await payment.save();
    }

    await ledgerService.recordRefund({
      tenantId: booking.tenantId,
      booking,
      paymentId: payment ? payment._id : null,
      refundAmount: booking.totalAmount,
      reverseCommission: true,
      reason,
    });
  }

  await Ticket.updateMany(
    { scheduleId: schedule._id, status: 'VALID' },
    { $set: { status: 'REFUNDED' } }
  );

  res.json({
    message: 'Schedule cancelled; affected bookings cancelled/refunded',
    schedule,
    refundedBookingsCount: confirmedBookings.length,
  });
}

module.exports = {
  createSchedule,
  createRecurringSchedules,
  listSchedules,
  getSchedule,
  updateSchedule,
  updateScheduleStatus,
  cancelSchedule,
};
