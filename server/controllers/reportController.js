const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const Ticket = require('../models/Ticket');
const LedgerEntry = require('../models/LedgerEntry');
const Payout = require('../models/Payout');
const Payment = require('../models/Payment');
const Tenant = require('../models/Tenant');
const ledgerService = require('../services/ledgerService');
const { getAddisDayBounds } = require('../utils/time');
const { toCsv } = require('../utils/csv');
const httpError = require('../utils/httpError');

function toAddisDateString(date) {
  return new Date(new Date(date).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function resolveAddisDateRange(startDate, endDate) {
  const endStr = endDate || toAddisDateString(Date.now());
  const startStr =
    startDate || toAddisDateString(new Date(`${endStr}T00:00:00.000+03:00`).getTime() - 29 * 86400000);

  const { start } = getAddisDayBounds(startStr);
  const { end } = getAddisDayBounds(endStr);

  if (end < start) {
    throw httpError(400, 'endDate must be on or after startDate');
  }

  return { startStr, endStr, start, end };
}

// RPT-01, RPT-03, RPT-04: Tenant Admin dashboard & CSV export
async function getTenantDashboardReport(req, res) {
  const { startStr, endStr, start, end } = resolveAddisDateRange(
    req.query.startDate,
    req.query.endDate
  );

  const [ledgerSummaryPeriod, overallLedger, pendingPayouts, schedules] = await Promise.all([
    ledgerService.computeLedgerSummary(req.tenant._id, start, end),
    ledgerService.computeLedgerSummary(req.tenant._id),
    Payout.find({ status: 'PENDING' }).sort({ periodStart: 1 }).lean(),
    Schedule.find({
      departureAt: { $gte: start, $lte: end },
      status: { $ne: 'CANCELLED' },
    })
      .populate('bus', 'plateNumber busType')
      .populate('route', 'origin destination')
      .lean(),
  ]);

  const scheduleIds = schedules.map((s) => s._id);
  const soldTickets =
    scheduleIds.length > 0
      ? await Ticket.find({
          scheduleId: { $in: scheduleIds },
          status: { $in: ['VALID', 'BOARDED'] },
        })
          .select('scheduleId')
          .lean()
      : [];

  const soldBySchedule = new Map();
  for (const t of soldTickets) {
    const key = t.scheduleId.toString();
    soldBySchedule.set(key, (soldBySchedule.get(key) || 0) + 1);
  }

  const routeMap = new Map();
  const busMap = new Map();
  const dayMap = new Map();

  for (const s of schedules) {
    const sold = soldBySchedule.get(s._id.toString()) || 0;
    const capacity = s.totalSeats;
    const estRevenue = sold * s.price;

    // By Route
    const routeKey = s.route ? s.route._id.toString() : `${s.originCity}-${s.destinationCity}`;
    if (!routeMap.has(routeKey)) {
      routeMap.set(routeKey, {
        routeId: s.route ? s.route._id : null,
        origin: s.originCity,
        destination: s.destinationCity,
        schedulesCount: 0,
        totalSeats: 0,
        soldSeats: 0,
      });
    }
    const rAgg = routeMap.get(routeKey);
    rAgg.schedulesCount += 1;
    rAgg.totalSeats += capacity;
    rAgg.soldSeats += sold;

    // By Bus
    const busKey = s.bus ? s.bus._id.toString() : 'UNKNOWN';
    if (!busMap.has(busKey)) {
      busMap.set(busKey, {
        busId: s.bus ? s.bus._id : null,
        plateNumber: s.bus ? s.bus.plateNumber : 'Unknown',
        busType: s.bus ? s.bus.busType : 'STANDARD',
        schedulesCount: 0,
        totalSeats: 0,
        soldSeats: 0,
      });
    }
    const bAgg = busMap.get(busKey);
    bAgg.schedulesCount += 1;
    bAgg.totalSeats += capacity;
    bAgg.soldSeats += sold;

    // By Addis Ababa Day
    const dayKey = toAddisDateString(s.departureAt);
    if (!dayMap.has(dayKey)) {
      dayMap.set(dayKey, {
        date: dayKey,
        schedulesCount: 0,
        totalSeats: 0,
        soldSeats: 0,
        revenueSantim: 0,
      });
    }
    const dAgg = dayMap.get(dayKey);
    dAgg.schedulesCount += 1;
    dAgg.totalSeats += capacity;
    dAgg.soldSeats += sold;
    dAgg.revenueSantim += estRevenue;
  }

  const withOccupancy = (items) =>
    items.map((item) => ({
      ...item,
      occupancyPercent:
        item.totalSeats > 0 ? Math.round((item.soldSeats / item.totalSeats) * 1000) / 10 : 0,
    }));

  const occupancyByRoute = withOccupancy(Array.from(routeMap.values()));
  const occupancyByBus = withOccupancy(Array.from(busMap.values()));
  const occupancyByDay = withOccupancy(
    Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date))
  );

  if (req.query.format === 'csv') {
    const csv = toCsv(
      ['Date (EAT)', 'Schedules', 'Total Seats', 'Sold Seats', 'Occupancy %', 'Estimated Revenue (Santim)'],
      occupancyByDay.map((d) => [
        d.date,
        d.schedulesCount,
        d.totalSeats,
        d.soldSeats,
        d.occupancyPercent,
        d.revenueSantim,
      ])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="tenant-report-${req.tenant.slug}-${startStr}-to-${endStr}.csv"`
    );
    return res.send(csv);
  }

  res.json({
    range: { startDate: startStr, endDate: endStr, timezone: 'Africa/Addis_Ababa' },
    revenue: {
      grossSalesSantim: ledgerSummaryPeriod.grossSales,
      refundsSantim: ledgerSummaryPeriod.refunds,
      netSalesSantim: ledgerSummaryPeriod.grossSales - ledgerSummaryPeriod.refunds,
    },
    ticketsSold: soldTickets.length,
    commissionPaidSantim: ledgerSummaryPeriod.commission - ledgerSummaryPeriod.commissionReversal,
    nextSettlement: {
      outstandingBalanceSantim: overallLedger.outstandingBalance,
      pendingStatementsCount: pendingPayouts.length,
      pendingStatements: pendingPayouts,
    },
    occupancyByRoute,
    occupancyByBus,
    occupancyByDay,
  });
}

// RPT-02, RPT-03, RPT-04: Super Admin marketplace dashboard & CSV export
async function getSuperAdminDashboardReport(req, res) {
  const { startStr, endStr, start, end } = resolveAddisDateRange(
    req.query.startDate,
    req.query.endDate
  );

  const [ledgerEntries, bookings, activeTenantsCount, failedPayments] = await Promise.all([
    LedgerEntry.find({ createdAt: { $gte: start, $lte: end } })
      .setOptions({ skipTenantScope: true })
      .lean(),
    Booking.find({ createdAt: { $gte: start, $lte: end } })
      .setOptions({ skipTenantScope: true })
      .populate({
        path: 'schedule',
        select: 'originCity destinationCity',
        options: { skipTenantScope: true },
      })
      .lean(),
    Tenant.countDocuments({ status: 'ACTIVE', isActive: true }),
    Payment.find({ status: 'FAILED', createdAt: { $gte: start, $lte: end } })
      .setOptions({ skipTenantScope: true })
      .select('provider providerReference amount bookingId createdAt')
      .sort({ createdAt: -1 })
      .limit(25)
      .lean(),
  ]);

  let grossSalesSantim = 0;
  let commission = 0;
  let commissionReversal = 0;
  let refundsSantim = 0;

  for (const e of ledgerEntries) {
    if (e.entryType === 'SALE') grossSalesSantim += e.amount;
    if (e.entryType === 'COMMISSION') commission += e.amount;
    if (e.entryType === 'COMMISSION_REVERSAL') commissionReversal += e.amount;
    if (e.entryType === 'REFUND') refundsSantim += e.amount;
  }

  const bookingsByStatus = {};
  const routeStats = new Map();

  for (const b of bookings) {
    bookingsByStatus[b.status] = (bookingsByStatus[b.status] || 0) + 1;
    if (b.status === 'CONFIRMED' && b.schedule) {
      const key = `${b.schedule.originCity} -> ${b.schedule.destinationCity}`;
      if (!routeStats.has(key)) {
        routeStats.set(key, {
          route: key,
          bookingsCount: 0,
          seatsSold: 0,
          grossSalesSantim: 0,
        });
      }
      const stat = routeStats.get(key);
      stat.bookingsCount += 1;
      stat.seatsSold += b.seatCount;
      stat.grossSalesSantim += b.totalAmount;
    }
  }

  const topRoutes = Array.from(routeStats.values())
    .sort((a, b) => b.grossSalesSantim - a.grossSalesSantim)
    .slice(0, 10);

  if (req.query.format === 'csv') {
    const csv = toCsv(
      ['Route', 'Confirmed Bookings', 'Seats Sold', 'Gross Sales (Santim)'],
      topRoutes.map((r) => [r.route, r.bookingsCount, r.seatsSold, r.grossSalesSantim])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="admin-report-${startStr}-to-${endStr}.csv"`
    );
    return res.send(csv);
  }

  res.json({
    range: { startDate: startStr, endDate: endStr, timezone: 'Africa/Addis_Ababa' },
    grossSalesSantim,
    commissionRevenueSantim: commission - commissionReversal,
    refundsSantim,
    bookingsCount: bookings.length,
    bookingsByStatus,
    activeTenantsCount,
    topRoutes,
    failedPayments: {
      count: failedPayments.length,
      totalAmountSantim: failedPayments.reduce((acc, p) => acc + p.amount, 0),
      recent: failedPayments,
    },
  });
}

module.exports = {
  getTenantDashboardReport,
  getSuperAdminDashboardReport,
};
