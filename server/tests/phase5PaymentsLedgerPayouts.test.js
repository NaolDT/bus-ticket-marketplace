const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../app');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Schedule = require('../models/Schedule');
const Hold = require('../models/Hold');
const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Payment = require('../models/Payment');
const LedgerEntry = require('../models/LedgerEntry');
const Payout = require('../models/Payout');
const Notification = require('../models/Notification');
const generateToken = require('../utils/generateToken');
const { signWebhookPayload } = require('../services/paymentProviderService');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([
    Hold.init(),
    Booking.init(),
    Ticket.init(),
    Payment.init(),
    LedgerEntry.init(),
    Payout.init(),
  ]);
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

afterEach(async () => {
  await Promise.all([
    Tenant.deleteMany({}),
    User.deleteMany({}).setOptions({ skipTenantScope: true }),
    Bus.deleteMany({}).setOptions({ skipTenantScope: true }),
    Route.deleteMany({}).setOptions({ skipTenantScope: true }),
    Schedule.deleteMany({}).setOptions({ skipTenantScope: true }),
    Hold.deleteMany({}).setOptions({ skipTenantScope: true }),
    Booking.deleteMany({}).setOptions({ skipTenantScope: true }),
    Ticket.deleteMany({}).setOptions({ skipTenantScope: true }),
    Payment.deleteMany({}).setOptions({ skipTenantScope: true }),
    LedgerEntry.deleteMany({}).setOptions({ skipTenantScope: true, testCleanup: true }),
    Payout.deleteMany({}).setOptions({ skipTenantScope: true }),
    Notification.deleteMany({}),
  ]);
});

describe('Phase 5: Payments, Idempotent Webhooks, Ledger, Refunds & Payouts', () => {
  let superAdminToken;
  let tenant, tenantAdminToken;
  let schedule;
  let passenger, passengerToken;

  beforeEach(async () => {
    const superAdmin = await User.create({
      role: 'SUPER_ADMIN',
      fullName: 'Super Admin',
      phone: '+251900000000',
      passwordHash: 'hash',
    });
    superAdminToken = generateToken(superAdmin);

    tenant = await Tenant.create({
      name: 'Selam Bus',
      slug: 'selam-bus',
      contactPhone: '+251911111111',
      contactEmail: 'selam@et.com',
      commissionRate: 10,
      status: 'ACTIVE',
    });

    const tenantAdmin = await User.create({
      tenantId: tenant._id,
      role: 'TENANT_ADMIN',
      fullName: 'Selam Admin',
      phone: '+251911222222',
      passwordHash: 'hash',
    });
    tenantAdminToken = generateToken(tenantAdmin);

    const bus = await Bus.create({
      tenantId: tenant._id,
      plateNumber: 'AA-500',
      busType: 'VIP',
      totalSeats: 40,
      isActive: true,
    });

    const route = await Route.create({
      tenantId: tenant._id,
      origin: { city: 'Addis Ababa' },
      destination: { city: 'Hawassa' },
      durationMinutes: 240,
      basePrice: 100000, // 1000 ETB = 100,000 santim
      isActive: true,
    });

    schedule = await Schedule.create({
      tenantId: tenant._id,
      bus: bus._id,
      route: route._id,
      departureAt: new Date(Date.now() + 72 * 3600 * 1000), // 3 days ahead
      arrivalAt: new Date(Date.now() + 76 * 3600 * 1000),
      price: 100000,
      originCity: 'Addis Ababa',
      destinationCity: 'Hawassa',
      totalSeats: 40,
      availableSeats: 40,
      status: 'SCHEDULED',
    });

    passenger = await User.create({
      role: 'PASSENGER',
      fullName: 'Biniyam Tadesse',
      phone: '+251944111111',
      email: 'biniyam@et.com',
      passwordHash: 'hash',
    });
    passengerToken = generateToken(passenger);
  });

  async function createHeldBooking(seats, userTok = passengerToken) {
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${userTok}`)
      .send({ scheduleId: schedule._id, seats });
    expect(holdRes.status).toBe(201);

    const bookingRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${userTok}`)
      .send({
        holdGroupId: holdRes.body.holdGroupId,
        paymentMethod: 'CHAPA',
        passengers: seats.map((s, idx) => ({ seatNumber: s, passengerName: `Passenger ${idx + 1}` })),
      });
    expect(bookingRes.status).toBe(201);
    return bookingRes.body.booking;
  }

  it('AC-03: rejects forged webhooks and replaying a valid webhook 5 times produces 1 payment, 1 ticket set, and 1 ledger pair', async () => {
    const booking = await createHeldBooking([7]);

    const initRes = await request(app)
      .post('/api/payments/initiate')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ bookingId: booking._id, provider: 'CHAPA' });

    expect(initRes.status).toBe(201);
    const txRef = initRes.body.payment.providerReference;

    const webhookBody = { tx_ref: txRef, status: 'success', amount: '1000.00' };

    // Forged signature rejected (PAY-03)
    const forgedRes = await request(app)
      .post('/api/payments/webhook/chapa')
      .set('x-chapa-signature', 'deadbeef')
      .send(webhookBody);
    expect(forgedRes.status).toBe(401);

    // Valid signature replayed 5 times (AC-03)
    const sig = signWebhookPayload('CHAPA', webhookBody);
    for (let i = 0; i < 5; i += 1) {
      const hookRes = await request(app)
        .post('/api/payments/webhook/chapa')
        .set('x-chapa-signature', sig)
        .send(webhookBody);
      expect(hookRes.status).toBe(200);
      expect(hookRes.body.confirmed).toBe(true);
    }

    const payments = await Payment.find({ bookingId: booking._id }).setOptions({
      skipTenantScope: true,
    });
    const tickets = await Ticket.find({ bookingId: booking._id }).setOptions({
      skipTenantScope: true,
    });
    const ledger = await LedgerEntry.find({ bookingId: booking._id }).setOptions({
      skipTenantScope: true,
    });

    expect(payments).toHaveLength(1);
    expect(payments[0].status).toBe('SUCCEEDED');
    expect(tickets).toHaveLength(1);
    expect(tickets[0].seatNumber).toBe(7);
    expect(ledger).toHaveLength(2); // 1 SALE + 1 COMMISSION
  });

  it('PAY-06: late payment confirms when seat is still free, and auto-refunds if seat was sold to another user', async () => {
    // Case 1: Late payment after hold expires, seat is free -> confirms
    const booking1 = await createHeldBooking([10]);
    const init1 = await request(app)
      .post('/api/payments/initiate')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ bookingId: booking1._id });

    // Simulate hold expiration
    await Hold.deleteMany({ holdGroupId: booking1.holdGroupId }).setOptions({ skipTenantScope: true });

    const body1 = { tx_ref: init1.body.payment.providerReference, status: 'success' };
    const hook1 = await request(app)
      .post('/api/payments/webhook/chapa')
      .set('x-chapa-signature', signWebhookPayload('CHAPA', body1))
      .send(body1);

    expect(hook1.status).toBe(200);
    expect(hook1.body.confirmed).toBe(true);

    // Case 2: Late payment after hold expires, seat 11 sold to someone else -> auto-refunded
    const booking2 = await createHeldBooking([11]);
    const init2 = await request(app)
      .post('/api/payments/initiate')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ bookingId: booking2._id });

    await Hold.deleteMany({ holdGroupId: booking2.holdGroupId }).setOptions({ skipTenantScope: true });

    // Another passenger buys seat 11 first
    const otherUser = await User.create({
      role: 'PASSENGER',
      fullName: 'Other Buyer',
      phone: '+251944222222',
      passwordHash: 'hash',
    });
    const otherBooking = await createHeldBooking([11], generateToken(otherUser));
    const initOther = await request(app)
      .post('/api/payments/initiate')
      .set('Authorization', `Bearer ${generateToken(otherUser)}`)
      .send({ bookingId: otherBooking._id });
    const bodyOther = { tx_ref: initOther.body.payment.providerReference, status: 'success' };
    await request(app)
      .post('/api/payments/webhook/chapa')
      .set('x-chapa-signature', signWebhookPayload('CHAPA', bodyOther))
      .send(bodyOther);

    // Now late webhook arrives for booking2
    const body2 = { tx_ref: init2.body.payment.providerReference, status: 'success' };
    const hook2 = await request(app)
      .post('/api/payments/webhook/chapa')
      .set('x-chapa-signature', signWebhookPayload('CHAPA', body2))
      .send(body2);

    expect(hook2.status).toBe(200);
    expect(hook2.body.confirmed).toBe(false);
    expect(hook2.body.autoRefunded).toBe(true);

    const updatedB2 = await Booking.findById(booking2._id).setOptions({ skipTenantScope: true });
    const updatedP2 = await Payment.findById(init2.body.payment._id).setOptions({
      skipTenantScope: true,
    });
    expect(updatedB2.status).toBe('REFUNDED');
    expect(updatedP2.status).toBe('REFUNDED');
  });

  it('AC-04 & PAY-09 & PAY-10: worked ledger examples, append-only enforcement, weekly payout settlement & reconciliation', async () => {
    // Booking 1: 2 seats = 200,000 santim (10% comm = 20,000; net = 180,000) -> stays CONFIRMED
    const b1 = await createHeldBooking([1, 2]);
    const p1 = await request(app)
      .post('/api/payments/initiate')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ bookingId: b1._id });
    const w1 = { tx_ref: p1.body.payment.providerReference, status: 'success' };
    await request(app)
      .post('/api/payments/webhook/chapa')
      .set('x-chapa-signature', signWebhookPayload('CHAPA', w1))
      .send(w1);

    // Booking 2: 1 seat = 100,000 santim (10% comm = 10,000) -> Passenger cancels >24h (90% refund = 90,000)
    const b2 = await createHeldBooking([3]);
    const p2 = await request(app)
      .post('/api/payments/initiate')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ bookingId: b2._id });
    const w2 = { tx_ref: p2.body.payment.providerReference, status: 'success' };
    await request(app)
      .post('/api/payments/webhook/chapa')
      .set('x-chapa-signature', signWebhookPayload('CHAPA', w2))
      .send(w2);

    await request(app)
      .post(`/api/bookings/${b2._id}/cancel`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ reason: 'Changed mind' });

    // Append-only test on LedgerEntry
    await expect(
      LedgerEntry.updateOne({}, { $set: { amount: 999 } }).setOptions({ skipTenantScope: true })
    ).rejects.toThrow('append-only');
    await expect(
      LedgerEntry.deleteOne({}).setOptions({ skipTenantScope: true })
    ).rejects.toThrow('append-only');

    // Generate weekly payout statement covering today in Addis Ababa
    const todayAddis = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    const payoutRes = await request(app)
      .post('/api/payments/payouts/generate')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ tenantId: tenant._id, startDate: todayAddis, endDate: todayAddis });

    expect(payoutRes.status).toBe(201);
    const payout = payoutRes.body.payout;
    // Gross = 200,000 + 100,000 = 300,000
    // Commission = 20,000 + 10,000 = 30,000
    // Refunds = 90,000
    // Net Payable = 300,000 - 30,000 - 90,000 = 180,000
    expect(payout.grossSales).toBe(300000);
    expect(payout.commission).toBe(30000);
    expect(payout.refunds).toBe(90000);
    expect(payout.netPayable).toBe(180000);
    expect(payout.status).toBe('PENDING');

    // Super Admin marks payout paid with bank reference
    const markPaidRes = await request(app)
      .patch(`/api/payments/payouts/${payout._id}/mark-paid`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ bankReference: 'CBE-FT26348901' });

    expect(markPaidRes.status).toBe(200);
    expect(markPaidRes.body.payout.status).toBe('PAID');
    expect(markPaidRes.body.payout.bankReference).toBe('CBE-FT26348901');

    // Tenant views payout statement & ledger summary
    const tenantPayouts = await request(app)
      .get('/api/t/selam-bus/payouts')
      .set('Authorization', `Bearer ${tenantAdminToken}`);
    expect(tenantPayouts.status).toBe(200);
    expect(tenantPayouts.body.count).toBe(1);
    expect(tenantPayouts.body.ledgerSummary.outstandingBalance).toBe(0);

    // Reconciliation report matches provider records with ledger
    const reconRes = await request(app)
      .get('/api/payments/reconciliation')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.reconciled).toBe(true);
    expect(reconRes.body.discrepancySantim).toBe(0);
    expect(reconRes.body.provider.netCollected).toBe(210000); // 300k - 90k
  });
});
