const crypto = require('node:crypto');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const Payout = require('../models/Payout');
const LedgerEntry = require('../models/LedgerEntry');
const Tenant = require('../models/Tenant');
const { tenantStorage } = require('../middleware/tenantContext');
const { getAddisDayBounds } = require('../utils/time');
const paymentProviderService = require('../services/paymentProviderService');
const ticketService = require('../services/ticketService');
const ledgerService = require('../services/ledgerService');
const { recordAudit } = require('../services/auditService');
const httpError = require('../utils/httpError');

async function initiatePayment(req, res) {
  const { bookingId, provider, callbackUrl, returnUrl } = req.body;
  if (!bookingId) {
    throw httpError(400, 'bookingId is required');
  }

  const booking = await Booking.findById(bookingId).setOptions({ skipTenantScope: true });
  if (!booking || booking.user.toString() !== req.user._id.toString()) {
    throw httpError(404, 'Booking not found');
  }

  if (booking.status !== 'PENDING_PAYMENT') {
    throw httpError(400, `Cannot initiate online payment for booking in status ${booking.status}`);
  }

  const chosenProvider = String(provider || booking.paymentMethod || 'CHAPA').toUpperCase();
  if (!['CHAPA', 'TELEBIRR'].includes(chosenProvider)) {
    throw httpError(400, "Online payment provider must be 'CHAPA' or 'TELEBIRR'");
  }

  const txRef = `TX-${booking.reference}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const checkout = await paymentProviderService.initializeCheckout({
    provider: chosenProvider,
    txRef,
    amountSantim: booking.totalAmount,
    user: req.user,
    booking,
    callbackUrl,
    returnUrl,
  });

  const payment = await tenantStorage.run({ tenantId: booking.tenantId }, () =>
    Payment.create({
      tenantId: booking.tenantId,
      bookingId: booking._id,
      provider: chosenProvider,
      providerReference: txRef,
      amount: booking.totalAmount,
      status: 'PENDING',
      checkoutUrl: checkout.checkoutUrl,
    })
  );

  res.status(201).json({
    payment,
    checkoutUrl: checkout.checkoutUrl,
    mode: checkout.mode,
  });
}

// PAY-03, PAY-04, PAY-06, AC-03: Signature-verified + server-verified + idempotent callback
async function handleWebhook(req, res) {
  const provider = String(req.params.provider || '').toUpperCase();
  if (!['CHAPA', 'TELEBIRR'].includes(provider)) {
    throw httpError(400, 'Unsupported payment provider');
  }

  const isSignatureValid = paymentProviderService.verifyWebhookSignature(
    provider,
    req.headers,
    req.body
  );
  if (!isSignatureValid) {
    throw httpError(401, 'Invalid webhook signature');
  }

  const txRef = req.body.tx_ref || req.body.trx_ref || req.body.providerReference;
  if (!txRef) {
    throw httpError(400, 'Missing transaction reference in webhook payload');
  }

  const payment = await Payment.findOne({
    providerReference: String(txRef).trim(),
    provider,
  }).setOptions({ skipTenantScope: true });

  if (!payment) {
    throw httpError(404, 'Payment transaction not found');
  }

  const outcome = await tenantStorage.run({ tenantId: payment.tenantId }, async () => {
    // Idempotency guard (PAY-04, AC-03)
    if (payment.status === 'SUCCEEDED') {
      return {
        received: true,
        idempotentReplay: true,
        confirmed: true,
      };
    }

    if (payment.status === 'REFUNDED') {
      return {
        received: true,
        idempotentReplay: true,
        confirmed: false,
        autoRefunded: true,
      };
    }

    // Server-side status check against provider API (PAY-03)
    const verification = await paymentProviderService.verifyTransactionWithProvider(
      provider,
      payment.providerReference,
      payment.amount
    );

    payment.rawCallback = req.body;

    if (!verification.verified) {
      payment.status = 'FAILED';
      await payment.save();
      return { received: true, verified: false, confirmed: false };
    }

    payment.status = 'SUCCEEDED';
    payment.verifiedAt = new Date();
    await payment.save();

    const booking = await Booking.findById(payment.bookingId);
    if (!booking) {
      throw httpError(404, 'Associated booking not found');
    }

    const confirmation = await ticketService.confirmBookingAndIssueTickets({
      booking,
      payment,
    });

    return {
      received: true,
      idempotentReplay: false,
      confirmed: confirmation.confirmed,
      autoRefunded: Boolean(confirmation.autoRefunded),
      ticketsCount: confirmation.tickets ? confirmation.tickets.length : 0,
    };
  });

  res.status(200).json(outcome);
}

async function getBookingPaymentStatus(req, res) {
  const booking = await Booking.findById(req.params.bookingId).setOptions({
    skipTenantScope: true,
  });

  if (!booking) {
    throw httpError(404, 'Booking not found');
  }

  const isOwner = booking.user.toString() === req.user._id.toString();
  const isAdmin = req.user.role === 'SUPER_ADMIN';
  if (!isOwner && !isAdmin) {
    throw httpError(404, 'Booking not found');
  }

  const payments = await Payment.find({ bookingId: booking._id })
    .setOptions({ skipTenantScope: true })
    .sort({ createdAt: -1 });

  res.json({
    bookingId: booking._id,
    bookingStatus: booking.status,
    payments,
  });
}

// PAY-09: Generate weekly payout statement for a tenant (Super Admin)
async function generatePayoutStatement(req, res) {
  const { tenantId, startDate, endDate } = req.body;
  if (!tenantId || !startDate || !endDate) {
    throw httpError(400, 'tenantId, startDate, and endDate (YYYY-MM-DD) are required');
  }

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    throw httpError(404, 'Tenant not found');
  }

  const { start: periodStart } = getAddisDayBounds(startDate);
  const { end: periodEnd } = getAddisDayBounds(endDate);

  if (periodEnd < periodStart) {
    throw httpError(400, 'endDate must be on or after startDate');
  }

  const existing = await Payout.findOne({ tenantId: tenant._id, periodStart, periodEnd }).setOptions({
    skipTenantScope: true,
  });
  if (existing) {
    return res.status(200).json({ payout: existing, alreadyGenerated: true });
  }

  const summary = await ledgerService.computeLedgerSummary(tenant._id, periodStart, periodEnd);

  const payout = await tenantStorage.run({ tenantId: tenant._id }, () =>
    Payout.create({
      tenantId: tenant._id,
      periodStart,
      periodEnd,
      grossSales: summary.grossSales,
      commission: summary.commission,
      commissionReversal: summary.commissionReversal,
      refunds: summary.refunds,
      netPayable: summary.netPayable,
      status: 'PENDING',
    })
  );

  res.status(201).json({ payout });
}

async function listPayoutsAdmin(req, res) {
  const { tenantId, status } = req.query;
  const filter = {};
  if (tenantId) filter.tenantId = tenantId;
  if (status) filter.status = String(status).toUpperCase();

  const payouts = await Payout.find(filter)
    .setOptions({ skipTenantScope: true })
    .populate('tenantId', 'name slug')
    .sort({ periodStart: -1 });

  res.json({ count: payouts.length, payouts });
}

async function listTenantPayouts(req, res) {
  const payouts = await Payout.find({}).sort({ periodStart: -1 });
  const summary = await ledgerService.computeLedgerSummary(req.tenant._id);
  res.json({ count: payouts.length, payouts, ledgerSummary: summary });
}

async function markPayoutPaid(req, res) {
  const { bankReference } = req.body;
  if (!bankReference || typeof bankReference !== 'string' || bankReference.trim() === '') {
    throw httpError(400, 'bankReference is required');
  }

  const payout = await Payout.findById(req.params.id).setOptions({ skipTenantScope: true });
  if (!payout) {
    throw httpError(404, 'Payout statement not found');
  }

  if (payout.status === 'PAID') {
    throw httpError(400, 'Payout is already marked as PAID');
  }

  await tenantStorage.run({ tenantId: payout.tenantId }, async () => {
    payout.status = 'PAID';
    payout.bankReference = bankReference.trim();
    payout.paidAt = new Date();
    payout.paidBy = req.user._id;
    await payout.save();

    if (payout.netPayable > 0) {
      await ledgerService.appendEntryIdempotent({
        tenantId: payout.tenantId,
        payoutId: payout._id,
        entryType: 'PAYOUT',
        direction: 'DEBIT',
        amount: payout.netPayable,
        idempotencyKey: `PAYOUT:${payout._id.toString()}`,
        description: `Weekly settlement paid (Bank Ref: ${payout.bankReference})`,
      });
    }
  });

  await recordAudit({
    actor: req.user,
    action: 'PAYOUT_MARKED_PAID',
    targetType: 'Payout',
    targetId: payout._id,
    tenantId: payout.tenantId,
    before: { status: 'PENDING', bankReference: null },
    after: { status: 'PAID', bankReference: payout.bankReference },
  });

  res.json({ message: 'Payout marked as paid', payout });
}

// PAY-10: Reconciliation report comparing provider payment records vs append-only ledger
async function getReconciliationReport(req, res) {
  const { startDate, endDate, tenantId } = req.query;
  const dateFilter = {};
  if (startDate) dateFilter.$gte = getAddisDayBounds(startDate).start;
  if (endDate) dateFilter.$lte = getAddisDayBounds(endDate).end;

  const paymentFilter = { status: { $in: ['SUCCEEDED', 'REFUNDED', 'PARTIALLY_REFUNDED'] } };
  const ledgerFilter = {};

  if (tenantId) {
    paymentFilter.tenantId = tenantId;
    ledgerFilter.tenantId = tenantId;
  }
  if (Object.keys(dateFilter).length > 0) {
    paymentFilter.createdAt = dateFilter;
    ledgerFilter.createdAt = dateFilter;
  }

  const [payments, ledgerEntries] = await Promise.all([
    Payment.find(paymentFilter).setOptions({ skipTenantScope: true }).lean(),
    LedgerEntry.find(ledgerFilter).setOptions({ skipTenantScope: true }).lean(),
  ]);

  let providerGrossCollected = 0;
  let providerRefunded = 0;
  const byProvider = {};

  for (const p of payments) {
    providerGrossCollected += p.amount;
    providerRefunded += p.refundedAmount || 0;
    if (!byProvider[p.provider]) {
      byProvider[p.provider] = { count: 0, collected: 0, refunded: 0 };
    }
    byProvider[p.provider].count += 1;
    byProvider[p.provider].collected += p.amount;
    byProvider[p.provider].refunded += p.refundedAmount || 0;
  }

  let ledgerSales = 0;
  let ledgerRefunds = 0;
  let ledgerCommission = 0;
  let ledgerCommissionReversal = 0;

  for (const l of ledgerEntries) {
    if (l.entryType === 'SALE') ledgerSales += l.amount;
    if (l.entryType === 'REFUND') ledgerRefunds += l.amount;
    if (l.entryType === 'COMMISSION') ledgerCommission += l.amount;
    if (l.entryType === 'COMMISSION_REVERSAL') ledgerCommissionReversal += l.amount;
  }

  const netProviderCollected = providerGrossCollected - providerRefunded;
  const netLedgerSales = ledgerSales - ledgerRefunds;

  res.json({
    provider: {
      grossCollected: providerGrossCollected,
      refunded: providerRefunded,
      netCollected: netProviderCollected,
      byProvider,
    },
    ledger: {
      sales: ledgerSales,
      refunds: ledgerRefunds,
      commission: ledgerCommission,
      commissionReversal: ledgerCommissionReversal,
      netSales: netLedgerSales,
    },
    discrepancySantim: netProviderCollected - netLedgerSales,
    reconciled: netProviderCollected === netLedgerSales,
  });
}

module.exports = {
  initiatePayment,
  handleWebhook,
  getBookingPaymentStatus,
  generatePayoutStatement,
  listPayoutsAdmin,
  listTenantPayouts,
  markPayoutPaid,
  getReconciliationReport,
};
