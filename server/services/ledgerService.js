const LedgerEntry = require('../models/LedgerEntry');

async function appendEntryIdempotent(entryData) {
  try {
    return await LedgerEntry.create(entryData);
  } catch (err) {
    if (err && err.code === 11000 && entryData.idempotencyKey) {
      return LedgerEntry.findOne({ idempotencyKey: entryData.idempotencyKey }).setOptions({
        skipTenantScope: true,
      });
    }
    throw err;
  }
}

async function recordSaleAndCommission({ tenantId, booking, paymentId }) {
  const saleEntry = await appendEntryIdempotent({
    tenantId,
    bookingId: booking._id,
    paymentId,
    entryType: 'SALE',
    direction: 'CREDIT',
    amount: booking.totalAmount,
    idempotencyKey: `SALE:${booking._id.toString()}`,
    description: `Ticket sale for booking ${booking.reference}`,
  });

  const commissionEntry = await appendEntryIdempotent({
    tenantId,
    bookingId: booking._id,
    paymentId,
    entryType: 'COMMISSION',
    direction: 'DEBIT',
    amount: booking.commissionAmount,
    idempotencyKey: `COMMISSION:${booking._id.toString()}`,
    description: `Platform commission (${booking.commissionRateSnapshot}%) for booking ${booking.reference}`,
  });

  return { saleEntry, commissionEntry };
}

async function recordRefund({
  tenantId,
  booking,
  paymentId = null,
  refundAmount,
  reverseCommission = false,
  reason = '',
}) {
  const entries = [];

  if (refundAmount > 0) {
    const refundEntry = await appendEntryIdempotent({
      tenantId,
      bookingId: booking._id,
      paymentId,
      entryType: 'REFUND',
      direction: 'DEBIT',
      amount: refundAmount,
      idempotencyKey: `REFUND:${booking._id.toString()}`,
      description: `Refund for booking ${booking.reference}${reason ? `: ${reason}` : ''}`,
    });
    entries.push(refundEntry);
  }

  if (reverseCommission && booking.commissionAmount > 0) {
    const reversalEntry = await appendEntryIdempotent({
      tenantId,
      bookingId: booking._id,
      paymentId,
      entryType: 'COMMISSION_REVERSAL',
      direction: 'CREDIT',
      amount: booking.commissionAmount,
      idempotencyKey: `COMMISSION_REVERSAL:${booking._id.toString()}`,
      description: `Commission reversal for booking ${booking.reference}`,
    });
    entries.push(reversalEntry);
  }

  return entries;
}

async function computeLedgerSummary(tenantId, startDate = null, endDate = null) {
  const filter = { tenantId };
  if (startDate || endDate) {
    filter.createdAt = {};
    if (startDate) filter.createdAt.$gte = startDate;
    if (endDate) filter.createdAt.$lte = endDate;
  }

  const entries = await LedgerEntry.find(filter)
    .setOptions({ skipTenantScope: true })
    .lean();

  let grossSales = 0;
  let commission = 0;
  let commissionReversal = 0;
  let refunds = 0;
  let payouts = 0;

  for (const e of entries) {
    switch (e.entryType) {
      case 'SALE':
        grossSales += e.amount;
        break;
      case 'COMMISSION':
        commission += e.amount;
        break;
      case 'COMMISSION_REVERSAL':
        commissionReversal += e.amount;
        break;
      case 'REFUND':
        refunds += e.amount;
        break;
      case 'PAYOUT':
        payouts += e.amount;
        break;
      default:
        break;
    }
  }

  const netPayable = grossSales - commission + commissionReversal - refunds;

  return {
    grossSales,
    commission,
    commissionReversal,
    refunds,
    payouts,
    netPayable,
    outstandingBalance: netPayable - payouts,
    entryCount: entries.length,
  };
}

module.exports = {
  appendEntryIdempotent,
  recordSaleAndCommission,
  recordRefund,
  computeLedgerSummary,
};
