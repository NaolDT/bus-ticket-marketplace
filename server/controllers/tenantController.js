const bcrypt = require('bcryptjs');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const PlatformSettings = require('../models/PlatformSettings');
const { recordAudit } = require('../services/auditService');
const httpError = require('../utils/httpError');
const { requireStrings } = require('../utils/validate');

async function registerTenant(req, res) {
  requireStrings(req.body, [
    'name',
    'slug',
    'contactPhone',
    'contactEmail',
    'adminFullName',
    'adminPhone',
    'adminPassword',
  ]);

  const {
    name,
    slug,
    contactPhone,
    contactEmail,
    licenseNumber,
    businessLicenseUrl,
    description,
    supportPhone,
    adminFullName,
    adminPhone,
    adminPassword,
  } = req.body;

  if (adminPassword.length < 8) {
    throw httpError(400, 'Admin password must be at least 8 characters');
  }

  const normalizedSlug = slug.trim().toLowerCase();

  const slugTaken = await Tenant.findOne({ slug: normalizedSlug });
  if (slugTaken) {
    throw httpError(409, 'A tenant with this slug already exists');
  }

  const phoneTaken = await User.findOne({ phone: adminPhone }).setOptions({
    skipTenantScope: true,
  });
  if (phoneTaken) {
    throw httpError(409, 'A user with this admin phone number already exists');
  }

  const settings = await PlatformSettings.getSettings();

  const tenant = await Tenant.create({
    name,
    slug: normalizedSlug,
    contactPhone,
    contactEmail,
    licenseNumber: licenseNumber ? String(licenseNumber).trim() : null,
    businessLicenseUrl: businessLicenseUrl ? String(businessLicenseUrl).trim() : null,
    description: description ? String(description).trim() : '',
    supportPhone: supportPhone ? String(supportPhone).trim() : null,
    commissionRate: settings.defaultCommissionRate,
    status: 'PENDING',
    isActive: false,
  });

  let admin;
  try {
    const passwordHash = await bcrypt.hash(adminPassword, await bcrypt.genSalt(10));
    admin = await User.create({
      tenantId: tenant._id,
      role: 'TENANT_ADMIN',
      fullName: adminFullName,
      phone: adminPhone,
      passwordHash,
    });
  } catch (error) {
    await Tenant.findByIdAndDelete(tenant._id);
    throw error;
  }

  res.status(201).json({
    message: 'Tenant registration submitted. Awaiting Super Admin approval.',
    tenant,
    admin: { id: admin._id, fullName: admin.fullName, phone: admin.phone },
  });
}

async function listTenants(req, res) {
  const { status } = req.query;
  const filter = {};

  if (status) {
    const normalized = String(status).toUpperCase();
    if (['PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED'].includes(normalized)) {
      filter.status = normalized;
    }
  }

  const tenants = await Tenant.find(filter).sort({ createdAt: -1 });
  res.json({ count: tenants.length, tenants });
}

async function approveTenant(req, res) {
  const tenant = await Tenant.findById(req.params.id);
  if (!tenant) {
    throw httpError(404, 'Tenant not found');
  }

  const before = { status: tenant.status, isActive: tenant.isActive };
  tenant.status = 'ACTIVE';
  tenant.isActive = true;
  tenant.rejectionReason = null;
  await tenant.save();

  await recordAudit({
    actor: req.user,
    action: 'TENANT_APPROVED',
    targetType: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    before,
    after: { status: tenant.status, isActive: tenant.isActive },
  });

  res.json({ message: 'Tenant approved and activated', tenant });
}

async function rejectTenant(req, res) {
  requireStrings(req.body, ['reason']);
  const tenant = await Tenant.findById(req.params.id);
  if (!tenant) {
    throw httpError(404, 'Tenant not found');
  }

  const before = { status: tenant.status, isActive: tenant.isActive };
  tenant.status = 'REJECTED';
  tenant.isActive = false;
  tenant.rejectionReason = req.body.reason.trim();
  await tenant.save();

  await recordAudit({
    actor: req.user,
    action: 'TENANT_REJECTED',
    targetType: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    before,
    after: { status: tenant.status, rejectionReason: tenant.rejectionReason },
    reason: tenant.rejectionReason,
  });

  res.json({ message: 'Tenant rejected', tenant });
}

async function suspendTenant(req, res) {
  const tenant = await Tenant.findById(req.params.id);
  if (!tenant) {
    throw httpError(404, 'Tenant not found');
  }

  const before = { status: tenant.status, isActive: tenant.isActive };
  tenant.status = 'SUSPENDED';
  tenant.isActive = false;
  if (req.body && req.body.reason) {
    tenant.rejectionReason = String(req.body.reason).trim();
  }
  await tenant.save();

  await recordAudit({
    actor: req.user,
    action: 'TENANT_SUSPENDED',
    targetType: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    before,
    after: { status: tenant.status, isActive: tenant.isActive },
    reason: tenant.rejectionReason,
  });

  res.json({ message: 'Tenant suspended', tenant });
}

async function reactivateTenant(req, res) {
  const tenant = await Tenant.findById(req.params.id);
  if (!tenant) {
    throw httpError(404, 'Tenant not found');
  }

  const before = { status: tenant.status, isActive: tenant.isActive };
  tenant.status = 'ACTIVE';
  tenant.isActive = true;
  tenant.rejectionReason = null;
  await tenant.save();

  await recordAudit({
    actor: req.user,
    action: 'TENANT_REACTIVATED',
    targetType: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    before,
    after: { status: tenant.status, isActive: tenant.isActive },
  });

  res.json({ message: 'Tenant reactivated', tenant });
}

async function updateCommission(req, res) {
  const { commissionRate } = req.body;
  const rate = Number(commissionRate);

  if (commissionRate === undefined || Number.isNaN(rate) || rate < 0 || rate > 100) {
    throw httpError(400, 'commissionRate must be a number between 0 and 100');
  }

  const tenant = await Tenant.findById(req.params.id);
  if (!tenant) {
    throw httpError(404, 'Tenant not found');
  }

  const before = { commissionRate: tenant.commissionRate };
  tenant.commissionRate = rate;
  await tenant.save();

  await recordAudit({
    actor: req.user,
    action: 'TENANT_COMMISSION_UPDATED',
    targetType: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    before,
    after: { commissionRate: tenant.commissionRate },
  });

  res.json({ message: 'Commission rate updated for future bookings', tenant });
}

// Tenant Admin: view & update own operator profile (TEN-04, TEN-07)
async function getTenantProfile(req, res) {
  res.json({ tenant: req.tenant });
}

async function updateTenantProfile(req, res) {
  if (req.body.slug !== undefined && req.body.slug !== req.tenant.slug) {
    throw httpError(400, 'Tenant slug is immutable after approval');
  }

  const allowed = ['logoUrl', 'description', 'supportPhone', 'brandColor', 'cancellationPolicy'];
  for (const field of allowed) {
    if (req.body[field] !== undefined) {
      req.tenant[field] = req.body[field];
    }
  }

  await req.tenant.save();
  res.json({ message: 'Tenant profile updated', tenant: req.tenant });
}

module.exports = {
  registerTenant,
  listTenants,
  approveTenant,
  rejectTenant,
  suspendTenant,
  reactivateTenant,
  updateCommission,
  getTenantProfile,
  updateTenantProfile,
};
