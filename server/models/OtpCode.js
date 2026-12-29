const mongoose = require('mongoose');

const otpCodeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    phone: {
      type: String,
      required: true,
    },
    purpose: {
      type: String,
      enum: ['PHONE_VERIFY', 'PASSWORD_RESET'],
      required: true,
    },
    codeHash: {
      type: String,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
    consumedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

otpCodeSchema.index({ userId: 1, purpose: 1, consumedAt: 1 });

module.exports = mongoose.model('OtpCode', otpCodeSchema);
