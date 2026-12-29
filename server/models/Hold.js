const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const holdSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    scheduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Schedule',
      required: true,
    },
    seatNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Seat number must be an integer',
      },
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    holdGroupId: {
      type: String,
      required: true,
      index: true,
    },
    boardingPoint: {
      type: String,
      trim: true,
      default: '',
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// Atomic uniqueness: at most one hold per (scheduleId, seatNumber)
holdSchema.index({ scheduleId: 1, seatNumber: 1 }, { unique: true });
holdSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
holdSchema.index({ userId: 1, expiresAt: 1 });

holdSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Hold', holdSchema);
