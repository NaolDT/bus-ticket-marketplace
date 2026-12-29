const Bus = require('../models/Bus');
const Schedule = require('../models/Schedule');
const httpError = require('../utils/httpError');

async function createBus(req, res) {
  const { plateNumber, busType, totalSeats, facilities, seatLayout } = req.body;

  if (!plateNumber || !totalSeats) {
    throw httpError(400, 'plateNumber and totalSeats are required');
  }

  const normalizedPlate = plateNumber.trim().toUpperCase();

  const existing = await Bus.findOne({ plateNumber: normalizedPlate });
  if (existing) {
    throw httpError(409, `A bus with plate number ${normalizedPlate} already exists for this operator`);
  }

  const bus = await Bus.create({
    plateNumber: normalizedPlate,
    busType: busType || 'STANDARD',
    totalSeats: Number(totalSeats),
    facilities: Array.isArray(facilities) ? facilities : [],
    seatLayout,
  });

  res.status(201).json({ bus });
}

async function listBuses(req, res) {
  const { activeOnly } = req.query;
  const filter = {};
  if (activeOnly === 'true') {
    filter.isActive = true;
  }

  const buses = await Bus.find(filter).sort({ createdAt: -1 });
  res.json({ count: buses.length, buses });
}

async function getBus(req, res) {
  const bus = await Bus.findById(req.params.id);
  if (!bus) {
    throw httpError(404, 'Bus not found');
  }
  res.json({ bus });
}

async function updateBus(req, res) {
  const allowedUpdates = ['facilities', 'seatLayout', 'busType'];
  const updateData = {};

  for (const field of allowedUpdates) {
    if (req.body[field] !== undefined) {
      updateData[field] = req.body[field];
    }
  }

  // Allow plate update if it doesn't conflict
  if (req.body.plateNumber) {
    const newPlate = req.body.plateNumber.trim().toUpperCase();
    const conflict = await Bus.findOne({
      plateNumber: newPlate,
      _id: { $ne: req.params.id },
    });
    if (conflict) {
      throw httpError(409, `Plate number ${newPlate} is already in use by another bus`);
    }
    updateData.plateNumber = newPlate;
  }

  const bus = await Bus.findByIdAndUpdate(req.params.id, updateData, {
    returnDocument: 'after',
    runValidators: true,
  });

  if (!bus) {
    throw httpError(404, 'Bus not found');
  }

  res.json({ bus });
}

async function deactivateBus(req, res) {
  const bus = await Bus.findById(req.params.id);
  if (!bus) {
    throw httpError(404, 'Bus not found');
  }

  // Check if bus has future active/scheduled trips
  const futureSchedule = await Schedule.findOne({
    bus: bus._id,
    departureAt: { $gte: new Date() },
    status: { $in: ['SCHEDULED', 'BOARDING'] },
  });

  if (futureSchedule) {
    throw httpError(
      400,
      'Cannot deactivate bus: it is assigned to future active schedules. Cancel or reassign those schedules first.'
    );
  }

  bus.isActive = false;
  await bus.save();

  res.json({ message: 'Bus deactivated successfully', bus });
}

async function reactivateBus(req, res) {
  const bus = await Bus.findById(req.params.id);
  if (!bus) {
    throw httpError(404, 'Bus not found');
  }

  bus.isActive = true;
  await bus.save();

  res.json({ message: 'Bus reactivated successfully', bus });
}

module.exports = {
  createBus,
  listBuses,
  getBus,
  updateBus,
  deactivateBus,
  reactivateBus,
};
