const mongoose = require('mongoose');

const platformSettingsSchema = new mongoose.Schema(
  {
    singletonKey: {
      type: String,
      default: 'DEFAULT',
      unique: true,
    },
    defaultCommissionRate: {
      type: Number,
      default: 10,
      min: 0,
      max: 100,
    },
    holdMinutes: {
      type: Number,
      default: 10,
      min: 1,
      max: 60,
    },
    maxSeatsPerBooking: {
      type: Number,
      default: 6,
      min: 1,
      max: 20,
    },
    maxActiveHoldsPerUser: {
      type: Number,
      default: 2,
      min: 1,
      max: 10,
    },
    turnaroundBufferMinutes: {
      type: Number,
      default: 60,
      min: 0,
      max: 360,
    },
  },
  { timestamps: true }
);

platformSettingsSchema.statics.getSettings = async function () {
  try {
    return await this.findOneAndUpdate(
      { singletonKey: 'DEFAULT' },
      { $setOnInsert: { singletonKey: 'DEFAULT' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
  } catch (err) {
    if (err && err.code === 11000) {
      return this.findOne({ singletonKey: 'DEFAULT' });
    }
    throw err;
  }
};

module.exports = mongoose.model('PlatformSettings', platformSettingsSchema);
