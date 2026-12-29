const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const payoutSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    periodStart: {
      type: Date,
      required: true,
    },
    periodEnd: {
      type: Date,
      required: true,
    },
    grossSales: {
      type: Number,
      required: true,
      validate: { validator: Number.isInteger, message: 'grossSales must be integer santim' },
    },
    commission: {
      type: Number,
      required: true,
      validate: { validator: Number.isInteger, message: 'commission must be integer santim' },
    },
    commissionReversal: {
      type: Number,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: 'commissionReversal must be integer santim',
      },
    },
    refunds: {
      type: Number,
      required: true,
      validate: { validator: Number.isInteger, message: 'refunds must be integer santim' },
    },
    netPayable: {
      type: Number,
      required: true,
      validate: { validator: Number.isInteger, message: 'netPayable must be integer santim' },
    },
    status: {
      type: String,
      enum: ['PENDING', 'PAID'],
      default: 'PENDING',
      required: true,
      index: true,
    },
    bankReference: {
      type: String,
      trim: true,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    paidBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

payoutSchema.index({ tenantId: 1, periodStart: 1, periodEnd: 1 }, { unique: true });

payoutSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Payout', payoutSchema);
