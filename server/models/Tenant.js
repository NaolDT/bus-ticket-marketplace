const mongoose = require('mongoose');

const DEFAULT_CANCELLATION_TIERS = [
  { minHoursBeforeDeparture: 24, refundPercent: 90 },
  { minHoursBeforeDeparture: 6, refundPercent: 50 },
  { minHoursBeforeDeparture: 0, refundPercent: 0 },
];

const cancellationTierSchema = new mongoose.Schema(
  {
    minHoursBeforeDeparture: { type: Number, required: true, min: 0 },
    refundPercent: { type: Number, required: true, min: 0, max: 100 },
  },
  { _id: false }
);

const tenantSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Tenant name is required'],
      trim: true,
    },
    slug: {
      type: String,
      required: [true, 'Tenant slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[a-z0-9-]+$/, 'slug can only contain lowercase letters, numbers, and hyphens'],
    },
    licenseNumber: {
      type: String,
      trim: true,
      default: null,
    },
    businessLicenseUrl: {
      type: String,
      default: null,
    },
    logoUrl: {
      type: String,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    supportPhone: {
      type: String,
      match: [/^\+251[0-9]{9}$/, 'supportPhone must be in +251XXXXXXXXX format'],
      default: null,
    },
    brandColor: {
      type: String,
      match: [/^#[0-9a-fA-F]{6}$/, 'brandColor must be a 6-digit hex color'],
      default: '#0F766E',
    },
    commissionRate: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      default: 10,
    },
    cancellationPolicy: {
      tiers: {
        type: [cancellationTierSchema],
        default: () => DEFAULT_CANCELLATION_TIERS.map((t) => ({ ...t })),
      },
    },
    status: {
      type: String,
      enum: ['PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED'],
      default: 'PENDING',
      index: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: false,
    },
    contactPhone: {
      type: String,
      required: true,
      match: [/^\+251[0-9]{9}$/, 'phone must be in +251XXXXXXXXX format'],
    },
    contactEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
  },
  { timestamps: true }
);

// Keep status and isActive synchronized for backward compatibility
tenantSchema.pre('validate', function () {
  if (this.isModified('isActive') && !this.isModified('status')) {
    this.status = this.isActive ? 'ACTIVE' : this.status === 'ACTIVE' ? 'SUSPENDED' : this.status;
  } else if (this.isModified('status') && !this.isModified('isActive')) {
    this.isActive = this.status === 'ACTIVE';
  } else if (this.isNew) {
    if (this.isActive && this.status === 'PENDING') {
      this.status = 'ACTIVE';
    } else {
      this.isActive = this.status === 'ACTIVE';
    }
  }
});

tenantSchema.pre(['findOneAndUpdate', 'updateOne'], function () {
  const update = this.getUpdate();
  if (!update) return;
  const target = update.$set || update;
  if (target.status !== undefined && target.isActive === undefined) {
    target.isActive = target.status === 'ACTIVE';
  } else if (target.isActive !== undefined && target.status === undefined) {
    target.status = target.isActive ? 'ACTIVE' : 'SUSPENDED';
  }
});

module.exports = mongoose.model('Tenant', tenantSchema);
