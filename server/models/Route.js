const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const boardingPointSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    timeOffsetMinutes: { type: Number, required: true, default: 0, min: 0 },
  },
  { _id: true }
);

const dropOffPointSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
  },
  { _id: true }
);

const locationRefSchema = new mongoose.Schema(
  {
    city: { type: String, required: true, trim: true },
    terminal: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const routeSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    origin: {
      type: locationRefSchema,
      required: true,
    },
    destination: {
      type: locationRefSchema,
      required: true,
    },
    boardingPoints: [boardingPointSchema],
    dropOffPoints: [dropOffPointSchema],
    durationMinutes: {
      type: Number,
      required: [true, 'Estimated duration in minutes is required'],
      min: [1, 'Duration must be at least 1 minute'],
    },
    basePrice: {
      type: Number,
      required: [true, 'Base price in santim is required'],
      min: [0, 'Base price cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Base price must be an integer amount in santim',
      },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

routeSchema.index({ tenantId: 1, 'origin.city': 1, 'destination.city': 1 });

routeSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Route', routeSchema);
