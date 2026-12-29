const Route = require('../models/Route');
const Schedule = require('../models/Schedule');
const httpError = require('../utils/httpError');

async function createRoute(req, res) {
  const { origin, destination, boardingPoints, dropOffPoints, durationMinutes, basePrice } = req.body;

  if (!origin || !origin.city || !destination || !destination.city) {
    throw httpError(400, 'Origin city and destination city are required');
  }

  if (origin.city.trim().toLowerCase() === destination.city.trim().toLowerCase()) {
    throw httpError(400, 'Origin and destination cannot be the same city');
  }

  if (!durationMinutes || durationMinutes <= 0) {
    throw httpError(400, 'Estimated duration must be greater than 0 minutes');
  }

  if (basePrice === undefined || basePrice < 0 || !Number.isInteger(Number(basePrice))) {
    throw httpError(400, 'Base price must be a non-negative integer amount in santim');
  }

  const route = await Route.create({
    origin: {
      city: origin.city.trim(),
      terminal: origin.terminal ? origin.terminal.trim() : '',
    },
    destination: {
      city: destination.city.trim(),
      terminal: destination.terminal ? destination.terminal.trim() : '',
    },
    boardingPoints: Array.isArray(boardingPoints) ? boardingPoints : [],
    dropOffPoints: Array.isArray(dropOffPoints) ? dropOffPoints : [],
    durationMinutes: Number(durationMinutes),
    basePrice: Number(basePrice),
    isActive: true,
  });

  res.status(201).json({ route });
}

async function listRoutes(req, res) {
  const { activeOnly, origin, destination } = req.query;
  const filter = {};

  if (activeOnly === 'true') {
    filter.isActive = true;
  }
  if (origin) {
    filter['origin.city'] = new RegExp(`^${origin.trim()}$`, 'i');
  }
  if (destination) {
    filter['destination.city'] = new RegExp(`^${destination.trim()}$`, 'i');
  }

  const routes = await Route.find(filter).sort({ 'origin.city': 1, 'destination.city': 1 });
  res.json({ count: routes.length, routes });
}

async function getRoute(req, res) {
  const route = await Route.findById(req.params.id);
  if (!route) {
    throw httpError(404, 'Route not found');
  }
  res.json({ route });
}

async function updateRoute(req, res) {
  const allowedUpdates = ['boardingPoints', 'dropOffPoints', 'durationMinutes', 'basePrice'];
  const updateData = {};

  for (const field of allowedUpdates) {
    if (req.body[field] !== undefined) {
      updateData[field] = req.body[field];
    }
  }

  if (updateData.basePrice !== undefined && (!Number.isInteger(Number(updateData.basePrice)) || Number(updateData.basePrice) < 0)) {
    throw httpError(400, 'Base price must be a non-negative integer in santim');
  }

  const route = await Route.findByIdAndUpdate(req.params.id, updateData, {
    returnDocument: 'after',
    runValidators: true,
  });

  if (!route) {
    throw httpError(404, 'Route not found');
  }

  res.json({ route });
}

async function toggleRouteStatus(req, res) {
  const route = await Route.findById(req.params.id);
  if (!route) {
    throw httpError(404, 'Route not found');
  }

  // If deactivating, check future scheduled trips
  if (route.isActive) {
    const futureSchedule = await Schedule.findOne({
      route: route._id,
      departureAt: { $gte: new Date() },
      status: { $in: ['SCHEDULED', 'BOARDING'] },
    });
    if (futureSchedule) {
      throw httpError(
        400,
        'Cannot deactivate route: active future schedules exist on this route'
      );
    }
  }

  route.isActive = !route.isActive;
  await route.save();

  res.json({ message: `Route ${route.isActive ? 'activated' : 'deactivated'} successfully`, route });
}

module.exports = {
  createRoute,
  listRoutes,
  getRoute,
  updateRoute,
  toggleRouteStatus,
};
