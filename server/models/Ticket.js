const mongoose = require('mongoose');
const tenantScopePlugin = require('../middleware/tenantScope');

const ticketSchema = new mongoose.Schema(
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
    passengerName: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    qrSignature: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['VALID', 'BOARDED', 'CANCELLED', 'REFUNDED', 'EXPIRED'],
      default: 'VALID',
      required: true,
      index: true,
    },
    boardedAt: {
      type: Date,
      default: null,
    },
    boardedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

// BKG-04: A seat on a schedule shall be sold at most once (database uniqueness rule)
ticketSchema.index(
  { scheduleId: 1, seatNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['VALID', 'BOARDED'] } },
  }
);

ticketSchema.plugin(tenantScopePlugin, { strict: true });

module.exports = mongoose.model('Ticket', ticketSchema);
