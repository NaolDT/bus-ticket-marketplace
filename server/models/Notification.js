const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
    },
    event: {
      type: String,
      enum: [
        'BOOKING_CONFIRMED',
        'PAYMENT_FAILED',
        'PAYMENT_EXPIRED',
        'HOLD_EXPIRING',
        'DEPARTURE_REMINDER_24H',
        'DEPARTURE_REMINDER_3H',
        'SCHEDULE_CHANGED',
        'SCHEDULE_CANCELLED',
        'REFUND_ISSUED',
        'TENANT_APPROVED',
        'TENANT_REJECTED',
        'TICKET_RESENT',
      ],
      required: true,
    },
    channel: {
      type: String,
      enum: ['IN_APP', 'EMAIL', 'SMS'],
      required: true,
      default: 'IN_APP',
    },
    language: {
      type: String,
      enum: ['en', 'am'],
      default: 'en',
    },
    title: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'SENT', 'FAILED'],
      default: 'SENT',
    },
    attempts: {
      type: Number,
      default: 1,
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
