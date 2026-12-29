const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const bookingPassengerSchema = new mongoose.Schema(
  {
    seatNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Seat number must be an integer',
      },
    },
    passengerName: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    schedule: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Schedule',
      required: true,
      index: true,
    },
    reference: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: [
        'HELD',
        'PENDING_PAYMENT',
        'PENDING_CASH',
        'CONFIRMED',
        'EXPIRED',
        'CANCELLED',
        'REFUNDED',
      ],
      default: 'PENDING_PAYMENT',
      required: true,
      index: true,
    },
    boardingPoint: {
      type: String,
      trim: true,
      default: '',
    },
    passengers: {
      type: [bookingPassengerSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 1,
        message: 'At least one passenger seat is required',
      },
    },
    seatCount: {
      type: Number,
      required: true,
      min: 1,
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'totalAmount must be integer santim' },
    },
    commissionRateSnapshot: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    commissionAmount: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'commissionAmount must be integer santim' },
    },
    netToTenant: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: 'netToTenant must be integer santim' },
    },
    refundAmount: {
      type: Number,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, message: 'refundAmount must be integer santim' },
    },
    paymentMethod: {
      type: String,
      enum: ['CHAPA', 'TELEBIRR', 'CASH'],
      required: true,
    },
    holdGroupId: {
      type: String,
      default: null,
    },
    idempotencyKey: {
      type: String,
      default: undefined,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

bookingSchema.index(
  { user: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
bookingSchema.index({ tenantId: 1, schedule: 1, status: 1 });

bookingSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Booking', bookingSchema);
