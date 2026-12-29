const Schedule = require('../models/Schedule');
const Tenant = require('../models/Tenant');
const Review = require('../models/Review');
const httpError = require('../utils/httpError');
const { getAddisDayBounds, matchesDepartureWindow } = require('../utils/time');
const { getBatchSeatsLeft, getScheduleSeatSnapshot } = require('../services/seatAvailabilityService');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function searchSchedules(req, res) {
  const {
    origin,
    destination,
    date,
    busType,
    facilities,
    operatorSlug,
    minPrice,
    maxPrice,
    minRating,
    departureWindow,
    sortBy = 'departure_asc',
    page = 1,
    limit = 20,
  } = req.query;

  if (!origin || !destination || !date) {
    throw httpError(400, 'origin, destination, and date (YYYY-MM-DD) are required');
  }

  const { start, end } = getAddisDayBounds(date);
  const now = new Date();
  const minDeparture = start > now ? start : now;

  if (minDeparture > end) {
    return res.json({ count: 0, total: 0, page: 1, results: [] });
  }

  // Only active tenants are included in marketplace search (SRCH-04, MT-09)
  const tenantFilter = { status: 'ACTIVE', isActive: true };
  if (operatorSlug) {
    tenantFilter.slug = String(operatorSlug).trim().toLowerCase();
  }
  const activeTenants = await Tenant.find(tenantFilter)
    .select('_id name slug logoUrl brandColor')
    .lean();

  if (activeTenants.length === 0) {
    return res.json({ count: 0, total: 0, page: 1, results: [] });
  }

  const tenantMap = new Map(activeTenants.map((t) => [t._id.toString(), t]));

  const scheduleFilter = {
    tenantId: { $in: activeTenants.map((t) => t._id) },
    originCity: new RegExp(`^${escapeRegex(origin.trim())}$`, 'i'),
    destinationCity: new RegExp(`^${escapeRegex(destination.trim())}$`, 'i'),
    departureAt: { $gte: minDeparture, $lte: end },
    status: 'SCHEDULED',
  };

  if (minPrice !== undefined || maxPrice !== undefined) {
    scheduleFilter.price = {};
    if (minPrice !== undefined) scheduleFilter.price.$gte = Number(minPrice);
    if (maxPrice !== undefined) scheduleFilter.price.$lte = Number(maxPrice);
  }

  const candidates = await Schedule.find(scheduleFilter)
    .setOptions({ skipTenantScope: true })
    .populate({
      path: 'bus',
      select: 'plateNumber busType facilities totalSeats isActive seatLayout',
      options: { skipTenantScope: true },
    })
    .populate({
      path: 'route',
      select: 'origin destination boardingPoints dropOffPoints durationMinutes isActive',
      options: { skipTenantScope: true },
    })
    .lean();

  const requiredFacilities = facilities
    ? String(facilities)
        .split(',')
        .map((f) => f.trim().toLowerCase())
        .filter(Boolean)
    : [];

  const filtered = candidates.filter((s) => {
    if (!s.bus || !s.bus.isActive || !s.route || !s.route.isActive) {
      return false;
    }
    if (busType && s.bus.busType !== String(busType).toUpperCase()) {
      return false;
    }
    if (requiredFacilities.length > 0) {
      const busFacs = (s.bus.facilities || []).map((f) => f.toLowerCase());
      if (!requiredFacilities.every((reqF) => busFacs.includes(reqF))) {
        return false;
      }
    }
    if (departureWindow && !matchesDepartureWindow(s.departureAt, departureWindow)) {
      return false;
    }
    return true;
  });

  const tenantIds = Array.from(new Set(filtered.map((s) => s.tenantId)));
  const [seatsLeftMap, ratingAgg] = await Promise.all([
    getBatchSeatsLeft(filtered),
    tenantIds.length > 0
      ? Review.aggregate([
          { $match: { tenantId: { $in: tenantIds }, isRemoved: false } },
          {
            $group: {
              _id: '$tenantId',
              average: { $avg: '$rating' },
              count: { $sum: 1 },
            },
          },
        ])
      : [],
  ]);

  const ratingMap = new Map(
    ratingAgg.map((r) => [
      r._id.toString(),
      { average: Math.round(r.average * 10) / 10, count: r.count },
    ])
  );

  let enriched = filtered.map((s) => {
    const tenant = tenantMap.get(s.tenantId.toString());
    const durationMinutes = Math.round((new Date(s.arrivalAt) - new Date(s.departureAt)) / 60000);
    const seatsLeft = seatsLeftMap.get(s._id.toString()) ?? s.availableSeats;
    const rating = ratingMap.get(s.tenantId.toString()) || null;

    return {
      scheduleId: s._id,
      operator: {
        id: tenant._id,
        name: tenant.name,
        slug: tenant.slug,
        logoUrl: tenant.logoUrl,
        brandColor: tenant.brandColor,
      },
      origin: s.route.origin,
      destination: s.route.destination,
      boardingPoints: s.route.boardingPoints || [],
      dropOffPoints: s.route.dropOffPoints || [],
      departureAt: s.departureAt,
      arrivalAt: s.arrivalAt,
      durationMinutes,
      busType: s.bus.busType,
      facilities: s.bus.facilities || [],
      price: s.price,
      totalSeats: s.totalSeats,
      seatsLeft,
      isSoldOut: seatsLeft === 0,
      rating,
    };
  });

  if (minRating !== undefined) {
    const minR = Number(minRating);
    enriched = enriched.filter((item) => item.rating && item.rating.average >= minR);
  }

  enriched.sort((a, b) => {
    switch (sortBy) {
      case 'price_asc':
        return a.price - b.price;
      case 'price_desc':
        return b.price - a.price;
      case 'duration_asc':
        return a.durationMinutes - b.durationMinutes;
      case 'rating_desc':
        return (b.rating ? b.rating.average : 0) - (a.rating ? a.rating.average : 0);
      case 'departure_asc':
      default:
        return new Date(a.departureAt) - new Date(b.departureAt);
    }
  });

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const startIndex = (pageNum - 1) * limitNum;
  const paginated = enriched.slice(startIndex, startIndex + limitNum);

  res.json({
    count: paginated.length,
    total: enriched.length,
    page: pageNum,
    limit: limitNum,
    results: paginated,
  });
}

async function getScheduleSeats(req, res) {
  const schedule = await Schedule.findById(req.params.scheduleId)
    .setOptions({ skipTenantScope: true })
    .populate({
      path: 'bus',
      select: 'plateNumber busType facilities totalSeats seatLayout isActive',
      options: { skipTenantScope: true },
    })
    .populate({
      path: 'route',
      select: 'origin destination boardingPoints dropOffPoints isActive',
      options: { skipTenantScope: true },
    })
    .lean();

  if (!schedule || !schedule.bus || !schedule.bus.isActive || !schedule.route || !schedule.route.isActive) {
    throw httpError(404, 'Schedule not found');
  }

  const tenant = await Tenant.findById(schedule.tenantId)
    .select('name slug logoUrl status isActive cancellationPolicy')
    .lean();

  if (!tenant || tenant.status !== 'ACTIVE' || !tenant.isActive) {
    throw httpError(404, 'Schedule not found');
  }

  if (schedule.status !== 'SCHEDULED' || new Date(schedule.departureAt) <= new Date()) {
    throw httpError(400, 'Schedule is no longer open for booking');
  }

  const snapshot = await getScheduleSeatSnapshot(schedule._id, schedule.totalSeats);

  res.json({
    scheduleId: schedule._id,
    operator: { name: tenant.name, slug: tenant.slug, logoUrl: tenant.logoUrl },
    price: schedule.price,
    departureAt: schedule.departureAt,
    arrivalAt: schedule.arrivalAt,
    boardingPoints: schedule.route.boardingPoints || [],
    seatLayout: schedule.bus.seatLayout || null,
    ...snapshot,
  });
}

module.exports = { searchSchedules, getScheduleSeats };
