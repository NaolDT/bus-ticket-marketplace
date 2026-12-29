const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const paymentSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['CHAPA', 'TELEBIRR', 'CASH'],
      required: true,
    },
    providerReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Payment amount must be an integer amount in santim',
      },
    },
    currency: {
      type: String,
      default: 'ETB',
      enum: ['ETB'],
    },
    status: {
      type: String,
      enum: ['PENDING', 'SUCCEEDED', 'FAILED', 'REFUND_PENDING', 'REFUNDED', 'PARTIALLY_REFUNDED'],
      default: 'PENDING',
      required: true,
      index: true,
    },
    refundedAmount: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Refunded amount must be an integer amount in santim',
      },
    },
    refundReference: {
      type: String,
      default: null,
    },
    refundReason: {
      type: String,
      default: null,
    },
    checkoutUrl: {
      type: String,
      default: null,
    },
    rawCallback: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    collectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

paymentSchema.index({ tenantId: 1, provider: 1, status: 1 });

paymentSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Payment', paymentSchema);
