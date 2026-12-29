const mongoose = require('mongoose');

const terminalSchema = new mongoose.Schema(
  {
    name: {
      en: { type: String, required: true, trim: true },
      am: { type: String, required: true, trim: true },
    },
    code: { type: String, trim: true, uppercase: true },
    address: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { _id: true }
);

const citySchema = new mongoose.Schema(
  {
    name: {
      en: { type: String, required: true, trim: true },
      am: { type: String, required: true, trim: true },
    },
    region: {
      type: String,
      required: true,
      trim: true,
    },
    terminals: [terminalSchema],
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

citySchema.index({ 'name.en': 1 }, { unique: true });

module.exports = mongoose.model('City', citySchema);
