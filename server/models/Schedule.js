const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const scheduleSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    bus: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Bus',
      required: true,
    },
    route: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Route',
      required: true,
    },
    departureAt: {
      type: Date,
      required: [true, 'Departure time is required'],
    },
    arrivalAt: {
      type: Date,
      required: [true, 'Arrival time is required'],
    },
    price: {
      type: Number,
      required: [true, 'Price in santim is required'],
      min: [0, 'Price cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'Price must be an integer amount in santim',
      },
    },
    status: {
      type: String,
      enum: ['SCHEDULED', 'BOARDING', 'DEPARTED', 'COMPLETED', 'CANCELLED'],
      default: 'SCHEDULED',
      required: true,
      index: true,
    },
    // Denormalized search helpers for blazing-fast public search (SRCH-01)
    originCity: {
      type: String,
      required: true,
      trim: true,
    },
    destinationCity: {
      type: String,
      required: true,
      trim: true,
    },
    totalSeats: {
      type: Number,
      required: true,
      min: 1,
    },
    availableSeats: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { timestamps: true }
);

// Search index per Section 5 constraints: (origin, destination, departureAt)
scheduleSchema.index({ originCity: 1, destinationCity: 1, departureAt: 1, status: 1 });
scheduleSchema.index({ tenantId: 1, bus: 1, departureAt: 1, arrivalAt: 1 });

scheduleSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Schedule', scheduleSchema);
