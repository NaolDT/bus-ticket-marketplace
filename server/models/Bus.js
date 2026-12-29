const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const busSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    plateNumber: {
      type: String,
      required: [true, 'Plate number is required'],
      trim: true,
      uppercase: true,
    },
    busType: {
      type: String,
      enum: ['STANDARD', 'VIP', 'MINIBUS'],
      required: [true, 'Bus type is required'],
      default: 'STANDARD',
    },
    totalSeats: {
      type: Number,
      required: [true, 'Total seats is required'],
      min: [1, 'Seat count must be at least 1'],
      max: [80, 'Seat count cannot exceed 80'],
    },
    facilities: {
      type: [String],
      default: [],
    },
    seatLayout: {
      rows: { type: Number, min: 1, max: 25 },
      columns: { type: Number, min: 2, max: 6 },
      aislePosition: { type: Number, min: 1, max: 5 },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    photoUrls: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

// Compound unique index per operator
busSchema.index({ tenantId: 1, plateNumber: 1 }, { unique: true });

busSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Bus', busSchema);
