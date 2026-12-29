const Hold = require('../models/Hold');
const Ticket = require('../models/Ticket');

async function getScheduleSeatSnapshot(scheduleId, totalSeats) {
  const now = new Date();

  const [activeHolds, activeTickets] = await Promise.all([
    Hold.find({ scheduleId, expiresAt: { $gt: now } })
      .setOptions({ skipTenantScope: true })
      .select('seatNumber userId expiresAt')
      .lean(),
    Ticket.find({ scheduleId, status: { $in: ['VALID', 'BOARDED'] } })
      .setOptions({ skipTenantScope: true })
      .select('seatNumber')
      .lean(),
  ]);

  const heldSet = new Set(activeHolds.map((h) => h.seatNumber));
  const soldSet = new Set(activeTickets.map((t) => t.seatNumber));

  const seats = [];
  const availableSeats = [];

  for (let n = 1; n <= totalSeats; n += 1) {
    let status = 'AVAILABLE';
    if (soldSet.has(n)) {
      status = 'SOLD';
    } else if (heldSet.has(n)) {
      status = 'HELD';
    } else {
      availableSeats.push(n);
    }
    seats.push({ seatNumber: n, status });
  }

  return {
    totalSeats,
    seatsLeft: availableSeats.length,
    heldSeats: Array.from(heldSet).sort((a, b) => a - b),
    soldSeats: Array.from(soldSet).sort((a, b) => a - b),
    availableSeats,
    seats,
  };
}

async function getBatchSeatsLeft(schedules) {
  if (schedules.length === 0) {
    return new Map();
  }

  const scheduleIds = schedules.map((s) => s._id);
  const now = new Date();

  const [holdCounts, ticketCounts] = await Promise.all([
    Hold.aggregate([
      { $match: { scheduleId: { $in: scheduleIds }, expiresAt: { $gt: now } } },
      { $group: { _id: '$scheduleId', count: { $sum: 1 } } },
    ]),
    Ticket.aggregate([
      { $match: { scheduleId: { $in: scheduleIds }, status: { $in: ['VALID', 'BOARDED'] } } },
      { $group: { _id: '$scheduleId', count: { $sum: 1 } } },
    ]),
  ]);

  const heldBySchedule = new Map(holdCounts.map((r) => [r._id.toString(), r.count]));
  const soldBySchedule = new Map(ticketCounts.map((r) => [r._id.toString(), r.count]));

  const seatsLeftMap = new Map();
  for (const s of schedules) {
    const idStr = s._id.toString();
    const occupied = (heldBySchedule.get(idStr) || 0) + (soldBySchedule.get(idStr) || 0);
    seatsLeftMap.set(idStr, Math.max(0, s.totalSeats - occupied));
  }

  return seatsLeftMap;
}

module.exports = {
  getScheduleSeatSnapshot,
  getBatchSeatsLeft,
};
