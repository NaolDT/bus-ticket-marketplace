const crypto = require('node:crypto');
const Schedule = require('../models/Schedule');
const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Hold = require('../models/Hold');
const Payment = require('../models/Payment');
const User = require('../models/User');
const PlatformSettings = require('../models/PlatformSettings');
const { generateBookingReference } = require('../utils/reference');
const { getAddisDayBounds } = require('../utils/time');
const ticketService = require('../services/ticketService');
const httpError = require('../utils/httpError');

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// OPS-01: Staff sells counter tickets for cash and issues them immediately
async function sellCounterTickets(req, res) {
  const { scheduleId, boardingPoint = '', passengers } = req.body;
  if (!scheduleId || !Array.isArray(passengers) || passengers.length === 0) {
    throw httpError(400, 'scheduleId and passengers array are required');
  }

  const settings = await PlatformSettings.getSettings();
  if (passengers.length > settings.maxSeatsPerBooking) {
    throw httpError(400, `Cannot sell more than ${settings.maxSeatsPerBooking} seats in one booking`);
  }

  const seats = passengers.map((p) => Number(p.seatNumber));
  if (new Set(seats).size !== seats.length || seats.some((s) => !Number.isInteger(s) || s < 1)) {
    throw httpError(400, 'Valid unique integer seat numbers are required');
  }

  for (const p of passengers) {
    if (typeof p.passengerName !== 'string' || p.passengerName.trim() === '') {
      throw httpError(400, `Passenger name is required for seat ${p.seatNumber}`);
    }
  }

  const schedule = await Schedule.findById(scheduleId);
  if (!schedule) {
    throw httpError(404, 'Schedule not found');
  }

  if (!['SCHEDULED', 'BOARDING'].includes(schedule.status)) {
    throw httpError(400, `Cannot sell tickets for schedule in status ${schedule.status}`);
  }

  if (seats.some((s) => s > schedule.totalSeats)) {
    throw httpError(400, `Seat numbers must be between 1 and ${schedule.totalSeats}`);
  }

  const now = new Date();
  // Clean expired holds first
  await Hold.deleteMany({
    scheduleId: schedule._id,
    seatNumber: { $in: seats },
    expiresAt: { $lte: now },
  });

  const [activeHolds, soldTickets] = await Promise.all([
    Hold.find({ scheduleId: schedule._id, seatNumber: { $in: seats }, expiresAt: { $gt: now } }).lean(),
    Ticket.find({
      scheduleId: schedule._id,
      seatNumber: { $in: seats },
      status: { $in: ['VALID', 'BOARDED'] },
    }).lean(),
  ]);

  if (activeHolds.length > 0 || soldTickets.length > 0) {
    throw httpError(409, 'One or more requested seats are currently held or already sold');
  }

  const totalAmount = schedule.price * passengers.length;
  const commissionRateSnapshot = req.tenant.commissionRate;
  const commissionAmount = Math.round((totalAmount * commissionRateSnapshot) / 100);
  const netToTenant = totalAmount - commissionAmount;

  const booking = await Booking.create({
    tenantId: req.tenant._id,
    user: req.user._id,
    schedule: schedule._id,
    reference: generateBookingReference(),
    status: 'PENDING_CASH',
    boardingPoint: String(boardingPoint || '').trim(),
    passengers: passengers.map((p) => ({
      seatNumber: Number(p.seatNumber),
      passengerName: p.passengerName.trim(),
    })),
    seatCount: passengers.length,
    totalAmount,
    commissionRateSnapshot,
    commissionAmount,
    netToTenant,
    paymentMethod: 'CASH',
  });

  const payment = await Payment.create({
    tenantId: req.tenant._id,
    bookingId: booking._id,
    provider: 'CASH',
    providerReference: `CASH-${booking.reference}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    amount: totalAmount,
    status: 'SUCCEEDED',
    verifiedAt: now,
    collectedBy: req.user._id,
  });

  const result = await ticketService.confirmBookingAndIssueTickets({ booking, payment });

  if (!result.confirmed) {
    throw httpError(409, result.reason || 'Seat conflict during counter sale');
  }

  res.status(201).json({
    booking,
    payment,
    tickets: result.tickets,
  });
}

// PAY-02: Staff collects cash for a PENDING_CASH booking
async function collectCashForBooking(req, res) {
  const booking = await Booking.findById(req.params.bookingId);
  if (!booking) {
    throw httpError(404, 'Booking not found');
  }

  if (booking.status !== 'PENDING_CASH') {
    throw httpError(400, `Booking is in status ${booking.status}, expected PENDING_CASH`);
  }

  const now = new Date();
  if (booking.expiresAt && booking.expiresAt <= now) {
    booking.status = 'EXPIRED';
    await booking.save();
    if (booking.holdGroupId) {
      await Hold.deleteMany({ holdGroupId: booking.holdGroupId });
    }
    throw httpError(400, 'Counter reservation has expired');
  }

  const payment = await Payment.create({
    tenantId: req.tenant._id,
    bookingId: booking._id,
    provider: 'CASH',
    providerReference: `CASH-${booking.reference}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    amount: booking.totalAmount,
    status: 'SUCCEEDED',
    verifiedAt: now,
    collectedBy: req.user._id,
  });

  const result = await ticketService.confirmBookingAndIssueTickets({ booking, payment });
  if (!result.confirmed) {
    throw httpError(409, result.reason || 'Could not confirm booking');
  }

  res.json({
    message: 'Cash payment collected and tickets issued',
    booking,
    payment,
    tickets: result.tickets,
  });
}

// OPS-02 & AC-07: Scan QR code or enter ticket code; marks BOARDED once and rejects duplicates
async function scanBoardingTicket(req, res) {
  const { scheduleId, qrPayload, ticketCode } = req.body;

  if (!scheduleId || (!qrPayload && !ticketCode)) {
    throw httpError(400, 'scheduleId and either qrPayload or ticketCode are required');
  }

  let parsedCode = ticketCode ? String(ticketCode).trim().toUpperCase() : null;

  if (qrPayload) {
    let parsed;
    try {
      parsed = typeof qrPayload === 'string' ? JSON.parse(qrPayload) : qrPayload;
    } catch (err) {
      throw httpError(400, 'Invalid QR payload format');
    }

    const isValidSig = ticketService.verifyTicketSignature({
      ticketCode: parsed.code,
      scheduleId: parsed.scheduleId,
      seatNumber: parsed.seatNumber,
      signature: parsed.sig,
    });

    if (!isValidSig) {
      throw httpError(400, 'Invalid or tampered ticket QR signature');
    }

    if (String(parsed.scheduleId) !== String(scheduleId)) {
      throw httpError(400, 'Ticket belongs to a different schedule');
    }

    parsedCode = String(parsed.code).trim().toUpperCase();
  }

  const ticket = await Ticket.findOne({ code: parsedCode });
  if (!ticket) {
    throw httpError(404, 'Ticket not found');
  }

  if (ticket.scheduleId.toString() !== String(scheduleId)) {
    throw httpError(400, 'Ticket is for a different schedule');
  }

  if (['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(ticket.status)) {
    throw httpError(400, `Ticket cannot be boarded: status is ${ticket.status}`);
  }

  // Atomic single-use transition (BR-08, AC-07)
  const boarded = await Ticket.findOneAndUpdate(
    { _id: ticket._id, status: 'VALID' },
    { $set: { status: 'BOARDED', boardedAt: new Date(), boardedBy: req.user._id } },
    { returnDocument: 'after' }
  );

  if (!boarded) {
    throw httpError(409, 'Ticket has already been boarded (duplicate scan rejected)');
  }

  res.json({
    message: 'Ticket verified and marked BOARDED',
    ticket: boarded,
  });
}

// OPS-03: Passenger manifest per schedule (JSON or CSV)
async function getScheduleManifest(req, res) {
  const schedule = await Schedule.findById(req.params.scheduleId)
    .populate('bus', 'plateNumber busType totalSeats')
    .populate('route', 'origin destination');

  if (!schedule) {
    throw httpError(404, 'Schedule not found');
  }

  const tickets = await Ticket.find({
    scheduleId: schedule._id,
    status: { $in: ['VALID', 'BOARDED'] },
  })
    .populate('bookingId', 'reference boardingPoint paymentMethod')
    .sort({ seatNumber: 1 })
    .lean();

  const rows = tickets.map((t) => ({
    seatNumber: t.seatNumber,
    passengerName: t.passengerName,
    ticketCode: t.code,
    bookingReference: t.bookingId ? t.bookingId.reference : '',
    boardingPoint: t.bookingId ? t.bookingId.boardingPoint : '',
    paymentMethod: t.bookingId ? t.bookingId.paymentMethod : '',
    status: t.status,
    boardedAt: t.boardedAt ? new Date(t.boardedAt).toISOString() : '',
  }));

  if (req.query.format === 'csv') {
    const header = 'Seat,Passenger Name,Ticket Code,Booking Ref,Boarding Point,Payment Method,Status,Boarded At';
    const csvLines = rows.map((r) =>
      [
        r.seatNumber,
        r.passengerName,
        r.ticketCode,
        r.bookingReference,
        r.boardingPoint,
        r.paymentMethod,
        r.status,
        r.boardedAt,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    const csv = [header, ...csvLines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="manifest-${schedule._id}.csv"`);
    return res.send(csv);
  }

  res.json({
    schedule: {
      id: schedule._id,
      origin: schedule.originCity,
      destination: schedule.destinationCity,
      departureAt: schedule.departureAt,
      busPlate: schedule.bus ? schedule.bus.plateNumber : '',
      status: schedule.status,
    },
    passengerCount: rows.length,
    manifest: rows,
  });
}

// OPS-05: Daily cash reconciliation per staff member
async function getDailyCashReconciliation(req, res) {
  const dateStr = req.query.date || new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
  const { start, end } = getAddisDayBounds(dateStr);

  const cashPayments = await Payment.find({
    provider: 'CASH',
    status: 'SUCCEEDED',
    createdAt: { $gte: start, $lte: end },
  }).lean();

  const staffIds = Array.from(
    new Set(cashPayments.map((p) => (p.collectedBy ? p.collectedBy.toString() : null)).filter(Boolean))
  );
  const staffUsers = await User.find({ _id: { $in: staffIds } })
    .select('fullName phone')
    .lean();
  const userMap = new Map(staffUsers.map((u) => [u._id.toString(), u]));

  const byStaff = new Map();
  let grandTotalSantim = 0;

  for (const p of cashPayments) {
    grandTotalSantim += p.amount;
    const key = p.collectedBy ? p.collectedBy.toString() : 'UNASSIGNED';
    if (!byStaff.has(key)) {
      const user = userMap.get(key);
      byStaff.set(key, {
        staffId: key,
        fullName: user ? user.fullName : 'Unknown Staff',
        phone: user ? user.phone : null,
        transactionCount: 0,
        totalCashSantim: 0,
      });
    }
    const entry = byStaff.get(key);
    entry.transactionCount += 1;
    entry.totalCashSantim += p.amount;
  }

  res.json({
    date: dateStr,
    timezone: 'Africa/Addis_Ababa',
    grandTotalSantim,
    transactionCount: cashPayments.length,
    staffBreakdown: Array.from(byStaff.values()),
  });
}

module.exports = {
  sellCounterTickets,
  collectCashForBooking,
  scanBoardingTicket,
  getScheduleManifest,
  getDailyCashReconciliation,
};
