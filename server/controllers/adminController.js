const PlatformSettings = require('../models/PlatformSettings');
const AuditLog = require('../models/AuditLog');
const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Payment = require('../models/Payment');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const Announcement = require('../models/Announcement');
const { tenantStorage } = require('../middleware/tenantContext');
const { recordAudit } = require('../services/auditService');
const ledgerService = require('../services/ledgerService');
const notificationService = require('../services/notificationService');
const httpError = require('../utils/httpError');
const { requireStrings } = require('../utils/validate');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ADM-01: Platform Settings
async function getPlatformSettings(req, res) {
  const settings = await PlatformSettings.getSettings();
  res.json({ settings });
}

async function updatePlatformSettings(req, res) {
  const settings = await PlatformSettings.getSettings();
  const before = {
    defaultCommissionRate: settings.defaultCommissionRate,
    holdMinutes: settings.holdMinutes,
    maxSeatsPerBooking: settings.maxSeatsPerBooking,
    maxActiveHoldsPerUser: settings.maxActiveHoldsPerUser,
    turnaroundBufferMinutes: settings.turnaroundBufferMinutes,
  };

  const allowed = [
    'defaultCommissionRate',
    'holdMinutes',
    'maxSeatsPerBooking',
    'maxActiveHoldsPerUser',
    'turnaroundBufferMinutes',
  ];

  for (const field of allowed) {
    if (req.body[field] !== undefined) {
      settings[field] = Number(req.body[field]);
    }
  }

  await settings.save();

  const after = {
    defaultCommissionRate: settings.defaultCommissionRate,
    holdMinutes: settings.holdMinutes,
    maxSeatsPerBooking: settings.maxSeatsPerBooking,
    maxActiveHoldsPerUser: settings.maxActiveHoldsPerUser,
    turnaroundBufferMinutes: settings.turnaroundBufferMinutes,
  };

  await recordAudit({
    actor: req.user,
    action: 'PLATFORM_SETTINGS_UPDATED',
    targetType: 'PlatformSettings',
    targetId: settings._id,
    before,
    after,
  });

  res.json({ message: 'Platform settings updated', settings });
}

// ADM-02: Query append-only AuditLog
async function listAuditLogs(req, res) {
  const { action, targetType, tenantId, page = 1, limit = 50 } = req.query;
  const filter = {};
  if (action) filter.action = String(action).trim();
  if (targetType) filter.targetType = String(targetType).trim();
  if (tenantId) filter.tenantId = tenantId;

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 50));

  const [total, logs] = await Promise.all([
    AuditLog.countDocuments(filter),
    AuditLog.find(filter)
      .populate({ path: 'actorId', select: 'fullName phone role', options: { skipTenantScope: true } })
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
  ]);

  res.json({ count: logs.length, total, page: pageNum, limit: limitNum, logs });
}

// ADM-03: Super Admin view bookings & issue manual refund with recorded reason
async function listBookingsAdmin(req, res) {
  const { reference, status, tenantId, page = 1, limit = 25 } = req.query;
  const filter = {};
  if (reference) filter.reference = String(reference).trim().toUpperCase();
  if (status) filter.status = String(status).trim().toUpperCase();
  if (tenantId) filter.tenantId = tenantId;

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));

  const [total, bookings] = await Promise.all([
    Booking.countDocuments(filter).setOptions({ skipTenantScope: true }),
    Booking.find(filter)
      .setOptions({ skipTenantScope: true })
      .populate({ path: 'user', select: 'fullName phone', options: { skipTenantScope: true } })
      .populate('tenantId', 'name slug')
      .populate({
        path: 'schedule',
        select: 'originCity destinationCity departureAt',
        options: { skipTenantScope: true },
      })
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
  ]);

  res.json({ count: bookings.length, total, page: pageNum, limit: limitNum, bookings });
}

async function issueManualRefundAdmin(req, res) {
  requireStrings(req.body, ['reason']);
  const { reason, amountSantim, reverseCommission = true } = req.body;

  const booking = await Booking.findById(req.params.id).setOptions({ skipTenantScope: true });
  if (!booking) {
    throw httpError(404, 'Booking not found');
  }

  if (booking.status !== 'CONFIRMED') {
    throw httpError(400, `Only CONFIRMED bookings can be manually refunded (current: ${booking.status})`);
  }

  const boardedTicket = await Ticket.findOne({
    bookingId: booking._id,
    status: 'BOARDED',
  }).setOptions({ skipTenantScope: true });

  if (boardedTicket) {
    throw httpError(400, 'Cannot refund a booking with a BOARDED ticket (BR-08)');
  }

  const refundAmount =
    amountSantim !== undefined ? Number(amountSantim) : booking.totalAmount;

  if (!Number.isInteger(refundAmount) || refundAmount <= 0 || refundAmount > booking.totalAmount) {
    throw httpError(
      400,
      `refundAmount must be an integer in santim between 1 and ${booking.totalAmount}`
    );
  }

  const before = { status: booking.status, refundAmount: booking.refundAmount };

  await tenantStorage.run({ tenantId: booking.tenantId }, async () => {
    booking.status = 'REFUNDED';
    booking.refundAmount = refundAmount;
    booking.cancellationReason = reason.trim();
    booking.cancelledAt = new Date();
    await booking.save();

    await Ticket.updateMany(
      { bookingId: booking._id, status: 'VALID' },
      { $set: { status: 'REFUNDED' } }
    );

    const payment = await Payment.findOne({ bookingId: booking._id, status: 'SUCCEEDED' });
    if (payment) {
      payment.refundedAmount = refundAmount;
      payment.status = refundAmount >= payment.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      payment.refundReason = reason.trim();
      await payment.save();
    }

    await ledgerService.recordRefund({
      tenantId: booking.tenantId,
      booking,
      paymentId: payment ? payment._id : null,
      refundAmount,
      reverseCommission: Boolean(reverseCommission && refundAmount === booking.totalAmount),
      reason: reason.trim(),
    });
  });

  await recordAudit({
    actor: req.user,
    action: 'MANUAL_REFUND_ISSUED',
    targetType: 'Booking',
    targetId: booking._id,
    tenantId: booking.tenantId,
    before,
    after: { status: booking.status, refundAmount: booking.refundAmount },
    reason: reason.trim(),
  });

  await notificationService.sendNotification({
    userId: booking.user,
    tenantId: booking.tenantId,
    event: 'REFUND_ISSUED',
    channel: 'IN_APP',
    data: { reference: booking.reference, refundAmount },
  });

  res.json({ message: 'Manual refund issued', booking });
}

// ADM-04: Search and deactivate/reactivate users
async function searchUsersAdmin(req, res) {
  const { q, role, isActive, page = 1, limit = 25 } = req.query;
  const filter = {};

  if (role) filter.role = String(role).trim().toUpperCase();
  if (isActive === 'true') filter.isActive = true;
  if (isActive === 'false') filter.isActive = false;

  if (q && String(q).trim() !== '') {
    const regex = new RegExp(escapeRegex(String(q).trim()), 'i');
    filter.$or = [{ fullName: regex }, { phone: regex }, { email: regex }];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));

  const [total, users] = await Promise.all([
    User.countDocuments(filter).setOptions({ skipTenantScope: true }),
    User.find(filter)
      .setOptions({ skipTenantScope: true })
      .select('fullName phone email role tenantId isActive isPhoneVerified createdAt')
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .lean(),
  ]);

  res.json({ count: users.length, total, page: pageNum, limit: limitNum, users });
}

async function updateUserStatusAdmin(req, res) {
  const { isActive, reason = '' } = req.body;
  if (typeof isActive !== 'boolean') {
    throw httpError(400, 'isActive (boolean) is required');
  }

  const user = await User.findById(req.params.id).setOptions({ skipTenantScope: true });
  if (!user) {
    throw httpError(404, 'User not found');
  }

  if (user._id.toString() === req.user._id.toString() && !isActive) {
    throw httpError(400, 'You cannot deactivate your own Super Admin account');
  }

  const before = { isActive: user.isActive };
  user.isActive = isActive;
  await user.save();

  if (!isActive) {
    await RefreshToken.updateMany(
      { userId: user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }

  await recordAudit({
    actor: req.user,
    action: isActive ? 'USER_REACTIVATED' : 'USER_DEACTIVATED',
    targetType: 'User',
    targetId: user._id,
    tenantId: user.tenantId || null,
    before,
    after: { isActive: user.isActive },
    reason: reason ? String(reason).trim() : null,
  });

  res.json({
    message: `User ${isActive ? 'reactivated' : 'deactivated'}`,
    user: {
      id: user._id,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      isActive: user.isActive,
    },
  });
}

// ADM-05: Platform announcements
async function createAnnouncement(req, res) {
  const { title, body, audience = 'ALL', startsAt, endsAt } = req.body;
  if (!title || !title.en || !body || !body.en) {
    throw httpError(400, 'English title and body are required');
  }

  const announcement = await Announcement.create({
    title: { en: title.en.trim(), am: title.am ? title.am.trim() : '' },
    body: { en: body.en.trim(), am: body.am ? body.am.trim() : '' },
    audience: ['ALL', 'PASSENGER', 'OPERATOR'].includes(String(audience).toUpperCase())
      ? String(audience).toUpperCase()
      : 'ALL',
    startsAt: startsAt ? new Date(startsAt) : new Date(),
    endsAt: endsAt ? new Date(endsAt) : null,
    isActive: true,
    createdBy: req.user._id,
  });

  await recordAudit({
    actor: req.user,
    action: 'ANNOUNCEMENT_CREATED',
    targetType: 'Announcement',
    targetId: announcement._id,
    after: { title: announcement.title, audience: announcement.audience },
  });

  res.status(201).json({ announcement });
}

async function listPublicAnnouncements(req, res) {
  const now = new Date();
  const audience = req.query.audience ? String(req.query.audience).toUpperCase() : null;
  const filter = {
    isActive: true,
    startsAt: { $lte: now },
    $or: [{ endsAt: null }, { endsAt: { $gte: now } }],
  };

  if (audience && ['PASSENGER', 'OPERATOR'].includes(audience)) {
    filter.audience = { $in: ['ALL', audience] };
  }

  const announcements = await Announcement.find(filter).sort({ createdAt: -1 }).limit(20).lean();
  res.json({ count: announcements.length, announcements });
}

module.exports = {
  getPlatformSettings,
  updatePlatformSettings,
  listAuditLogs,
  listBookingsAdmin,
  issueManualRefundAdmin,
  searchUsersAdmin,
  updateUserStatusAdmin,
  createAnnouncement,
  listPublicAnnouncements,
};
