const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema(
  {
    title: {
      en: { type: String, required: true, trim: true },
      am: { type: String, trim: true, default: '' },
    },
    body: {
      en: { type: String, required: true, trim: true },
      am: { type: String, trim: true, default: '' },
    },
    audience: {
      type: String,
      enum: ['ALL', 'PASSENGER', 'OPERATOR'],
      default: 'ALL',
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    startsAt: {
      type: Date,
      default: Date.now,
    },
    endsAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Announcement', announcementSchema);
