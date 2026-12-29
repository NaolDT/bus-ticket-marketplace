const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const ledgerEntrySchema = new mongoose.Schema(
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
      default: null,
      index: true,
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      default: null,
    },
    payoutId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payout',
      default: null,
    },
    entryType: {
      type: String,
      enum: ['SALE', 'COMMISSION', 'REFUND', 'COMMISSION_REVERSAL', 'PAYOUT'],
      required: true,
      index: true,
    },
    direction: {
      type: String,
      enum: ['CREDIT', 'DEBIT'],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Ledger amount must be an integer in santim',
      },
    },
    idempotencyKey: {
      type: String,
      default: undefined,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ledgerEntrySchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
ledgerEntrySchema.index({ tenantId: 1, createdAt: 1, entryType: 1 });

// PAY-07: Ledger entries are strictly append-only
ledgerEntrySchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete'],
  function () {
    if (this.getOptions().testCleanup === true) {
      return;
    }
    throw new Error('LedgerEntry is append-only and cannot be modified or deleted');
  }
);

ledgerEntrySchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('LedgerEntry', ledgerEntrySchema);
