const Review = require('../models/Review');
const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Schedule = require('../models/Schedule');
const Tenant = require('../models/Tenant');
const { tenantStorage } = require('../middleware/tenantContext');
const { recordAudit } = require('../services/auditService');
const httpError = require('../utils/httpError');

const REVIEW_WINDOW_DAYS = 14;

async function createReview(req, res) {
  const { bookingId, rating, comment = '' } = req.body;

  if (!bookingId || rating === undefined) {
    throw httpError(400, 'bookingId and rating (1-5) are required');
  }

  const numericRating = Number(rating);
  if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
    throw httpError(400, 'Rating must be an integer between 1 and 5');
  }

  const booking = await Booking.findById(bookingId).setOptions({ skipTenantScope: true });
  if (!booking || booking.user.toString() !== req.user._id.toString()) {
    throw httpError(404, 'Booking not found');
  }

  // REV-01 & BR-06: Passenger must have at least one BOARDED ticket on this booking
  const boardedTicket = await Ticket.findOne({
    bookingId: booking._id,
    status: 'BOARDED',
  })
    .setOptions({ skipTenantScope: true })
    .sort({ boardedAt: -1 });

  if (!boardedTicket) {
    throw httpError(403, 'You can only review a trip after boarding (BR-06)');
  }

  const schedule = await Schedule.findById(booking.schedule).setOptions({ skipTenantScope: true });
  const referenceTime = boardedTicket.boardedAt || (schedule && schedule.departureAt) || booking.createdAt;
  const deadline = new Date(new Date(referenceTime).getTime() + REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  if (new Date() > deadline) {
    throw httpError(400, `Reviews must be submitted within ${REVIEW_WINDOW_DAYS} days of boarding`);
  }

  const existing = await Review.findOne({ bookingId: booking._id }).setOptions({
    skipTenantScope: true,
  });
  if (existing) {
    throw httpError(409, 'You have already submitted a review for this booking');
  }

  const review = await tenantStorage.run({ tenantId: booking.tenantId }, () =>
    Review.create({
      tenantId: booking.tenantId,
      bookingId: booking._id,
      scheduleId: booking.schedule,
      userId: req.user._id,
      rating: numericRating,
      comment: typeof comment === 'string' ? comment.trim() : '',
    })
  );

  res.status(201).json({ review });
}

async function listOperatorReviews(req, res) {
  const slug = String(req.params.tenantSlug || '').trim().toLowerCase();
  const tenant = await Tenant.findOne({ slug, status: 'ACTIVE', isActive: true }).lean();
  if (!tenant) {
    throw httpError(404, 'Operator not found');
  }

  const reviews = await Review.find({ tenantId: tenant._id, isRemoved: false })
    .setOptions({ skipTenantScope: true })
    .populate({ path: 'userId', select: 'fullName', options: { skipTenantScope: true } })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  const total = reviews.length;
  const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
  const averageRating = total > 0 ? Math.round((sum / total) * 10) / 10 : null;

  res.json({
    operator: { name: tenant.name, slug: tenant.slug },
    averageRating,
    reviewCount: total,
    reviews: reviews.map((r) => ({
      id: r._id,
      rating: r.rating,
      comment: r.comment,
      authorName: r.userId ? r.userId.fullName : 'Passenger',
      tenantReply: r.tenantReply && r.tenantReply.message ? r.tenantReply : null,
      createdAt: r.createdAt,
    })),
  });
}

async function replyToReview(req, res) {
  const { message } = req.body;
  if (!message || typeof message !== 'string' || message.trim() === '') {
    throw httpError(400, 'Reply message is required');
  }

  const review = await Review.findOne({ _id: req.params.id, isRemoved: false });
  if (!review) {
    throw httpError(404, 'Review not found');
  }

  review.tenantReply = {
    message: message.trim(),
    repliedBy: req.user._id,
    repliedAt: new Date(),
  };
  await review.save();

  res.json({ message: 'Reply posted', review });
}

async function removeReviewAdmin(req, res) {
  const { reason = 'Removed by platform moderator' } = req.body || {};
  const review = await Review.findById(req.params.id).setOptions({ skipTenantScope: true });
  if (!review) {
    throw httpError(404, 'Review not found');
  }

  if (review.isRemoved) {
    throw httpError(400, 'Review is already removed');
  }

  const before = { isRemoved: review.isRemoved, rating: review.rating };
  review.isRemoved = true;
  review.removedBy = req.user._id;
  review.removalReason = String(reason).trim();
  await review.save();

  await recordAudit({
    actor: req.user,
    action: 'REVIEW_REMOVED',
    targetType: 'Review',
    targetId: review._id,
    tenantId: review.tenantId,
    before,
    after: { isRemoved: true, removalReason: review.removalReason },
    reason: review.removalReason,
  });

  res.json({ message: 'Review removed', review });
}

module.exports = {
  createReview,
  listOperatorReviews,
  replyToReview,
  removeReviewAdmin,
};
