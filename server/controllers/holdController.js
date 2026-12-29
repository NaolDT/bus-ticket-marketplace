const crypto = require('node:crypto');
const Schedule = require('../models/Schedule');
const Tenant = require('../models/Tenant');
const Hold = require('../models/Hold');
const Ticket = require('../models/Ticket');
const PlatformSettings = require('../models/PlatformSettings');
const { tenantStorage } = require('../middleware/tenantContext');
const { getScheduleSeatSnapshot } = require('../services/seatAvailabilityService');
const httpError = require('../utils/httpError');

async function createHold(req, res) {
  const { scheduleId, seats, boardingPoint = '' } = req.body;

  if (!scheduleId || !Array.isArray(seats) || seats.length === 0) {
    throw httpError(400, 'scheduleId and a non-empty seats array are required');
  }

  const settings = await PlatformSettings.getSettings();
  const uniqueSeats = Array.from(new Set(seats.map(Number)));

  if (uniqueSeats.length !== seats.length) {
    throw httpError(400, 'Duplicate seat numbers in request');
  }

  if (uniqueSeats.some((s) => !Number.isInteger(s) || s < 1)) {
    throw httpError(400, 'All seat numbers must be positive integers');
  }

  if (uniqueSeats.length > settings.maxSeatsPerBooking) {
    throw httpError(400, `You can hold at most ${settings.maxSeatsPerBooking} seats per booking`);
  }

  const schedule = await Schedule.findById(scheduleId)
    .setOptions({ skipTenantScope: true })
    .populate({ path: 'bus', select: 'isActive totalSeats', options: { skipTenantScope: true } })
    .populate({ path: 'route', select: 'isActive', options: { skipTenantScope: true } });

  if (!schedule || !schedule.bus || !schedule.bus.isActive || !schedule.route || !schedule.route.isActive) {
    throw httpError(404, 'Schedule not found');
  }

  const tenant = await Tenant.findById(schedule.tenantId);
  if (!tenant || tenant.status !== 'ACTIVE' || !tenant.isActive) {
    throw httpError(404, 'Schedule not found');
  }

  if (schedule.status !== 'SCHEDULED' || schedule.departureAt <= new Date()) {
    throw httpError(400, 'Schedule is no longer open for booking');
  }

  if (uniqueSeats.some((s) => s > schedule.totalSeats)) {
    throw httpError(400, `Seat numbers must be between 1 and ${schedule.totalSeats}`);
  }

  const result = await tenantStorage.run({ tenantId: schedule.tenantId }, async () => {
    const now = new Date();

    // BKG-10: At most N (default 2) active hold groups per user across marketplace
    const activeUserHoldGroups = await Hold.distinct('holdGroupId', {
      userId: req.user._id,
      expiresAt: { $gt: now },
    }).setOptions({ skipTenantScope: true });

    if (activeUserHoldGroups.length >= settings.maxActiveHoldsPerUser) {
      return {
        conflict: true,
        status: 409,
        message: `You can have at most ${settings.maxActiveHoldsPerUser} active seat holds at a time`,
      };
    }

    // Check if any requested seat is already sold
    const existingSold = await Ticket.find({
      scheduleId: schedule._id,
      seatNumber: { $in: uniqueSeats },
      status: { $in: ['VALID', 'BOARDED'] },
    }).lean();

    if (existingSold.length > 0) {
      const availability = await getScheduleSeatSnapshot(schedule._id, schedule.totalSeats);
      return {
        conflict: true,
        status: 409,
        message: `Seat(s) ${existingSold.map((t) => t.seatNumber).join(', ')} already sold`,
        availability,
      };
    }

    // Clean up any expired holds on these seats before acquiring
    await Hold.deleteMany({
      scheduleId: schedule._id,
      seatNumber: { $in: uniqueSeats },
      expiresAt: { $lte: now },
    });

    const holdGroupId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + settings.holdMinutes * 60 * 1000);

    const holdDocs = uniqueSeats.map((seatNumber) => ({
      tenantId: schedule.tenantId,
      scheduleId: schedule._id,
      seatNumber,
      userId: req.user._id,
      holdGroupId,
      boardingPoint: String(boardingPoint || '').trim(),
      expiresAt,
    }));

    try {
      await Hold.insertMany(holdDocs, { ordered: true });
    } catch (err) {
      // Compensating cleanup in case part of a multi-seat insert succeeded before duplicate key error
      await Hold.deleteMany({ holdGroupId });

      if (err && (err.code === 11000 || (err.writeErrors && err.writeErrors.length > 0))) {
        const availability = await getScheduleSeatSnapshot(schedule._id, schedule.totalSeats);
        return {
          conflict: true,
          status: 409,
          message: 'One or more selected seats are currently held by another user',
          availability,
        };
      }
      throw err;
    }

    // Double-check against concurrent ticket issuance (TOCTOU guard)
    const soldRace = await Ticket.find({
      scheduleId: schedule._id,
      seatNumber: { $in: uniqueSeats },
      status: { $in: ['VALID', 'BOARDED'] },
    }).lean();

    if (soldRace.length > 0) {
      await Hold.deleteMany({ holdGroupId });
      const availability = await getScheduleSeatSnapshot(schedule._id, schedule.totalSeats);
      return {
        conflict: true,
        status: 409,
        message: 'One or more selected seats were just sold',
        availability,
      };
    }

    return {
      conflict: false,
      holdGroupId,
      scheduleId: schedule._id,
      seats: uniqueSeats.sort((a, b) => a - b),
      boardingPoint: String(boardingPoint || '').trim(),
      expiresAt,
      unitPrice: schedule.price,
      totalAmount: schedule.price * uniqueSeats.length,
    };
  });

  if (result.conflict) {
    return res.status(result.status || 409).json({
      error: result.message,
      ...(result.availability ? { availability: result.availability } : {}),
    });
  }

  return res.status(201).json(result);
}

async function listMyHolds(req, res) {
  const now = new Date();
  const holds = await Hold.find({
    userId: req.user._id,
    expiresAt: { $gt: now },
  })
    .setOptions({ skipTenantScope: true })
    .sort({ expiresAt: 1 })
    .lean();

  const grouped = new Map();
  for (const h of holds) {
    if (!grouped.has(h.holdGroupId)) {
      grouped.set(h.holdGroupId, {
        holdGroupId: h.holdGroupId,
        scheduleId: h.scheduleId,
        boardingPoint: h.boardingPoint,
        expiresAt: h.expiresAt,
        seats: [],
      });
    }
    grouped.get(h.holdGroupId).seats.push(h.seatNumber);
  }

  const list = Array.from(grouped.values()).map((g) => ({
    ...g,
    seats: g.seats.sort((a, b) => a - b),
  }));

  res.json({ count: list.length, holds: list });
}

async function releaseHold(req, res) {
  const { holdGroupId } = req.params;

  const result = await Hold.deleteMany({
    holdGroupId,
    userId: req.user._id,
  }).setOptions({ skipTenantScope: true });

  if (result.deletedCount === 0) {
    throw httpError(404, 'Hold not found or already expired');
  }

  res.json({ message: 'Seat hold released', releasedSeats: result.deletedCount });
}

module.exports = { createHold, listMyHolds, releaseHold };
