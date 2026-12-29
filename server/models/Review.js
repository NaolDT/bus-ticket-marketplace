const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const reviewSchema = new mongoose.Schema(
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
      unique: true,
    },
    scheduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Schedule',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    rating: {
      type: Number,
      required: true,
      min: [1, 'Rating must be between 1 and 5'],
      max: [5, 'Rating must be between 1 and 5'],
      validate: {
        validator: Number.isInteger,
        message: 'Rating must be a whole number from 1 to 5',
      },
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    tenantReply: {
      message: { type: String, trim: true, maxlength: 1000, default: null },
      repliedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      repliedAt: { type: Date, default: null },
    },
    isRemoved: {
      type: Boolean,
      default: false,
      index: true,
    },
    removedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    removalReason: {
      type: String,
      trim: true,
      default: null,
    },
  },
  { timestamps: true }
);

reviewSchema.index({ tenantId: 1, isRemoved: 1, createdAt: -1 });

reviewSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Review', reviewSchema);
