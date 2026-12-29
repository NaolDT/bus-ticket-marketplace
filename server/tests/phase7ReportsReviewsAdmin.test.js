const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../app');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Schedule = require('../models/Schedule');
const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Payment = require('../models/Payment');
const LedgerEntry = require('../models/LedgerEntry');
const Review = require('../models/Review');
const AuditLog = require('../models/AuditLog');
const Announcement = require('../models/Announcement');
const PlatformSettings = require('../models/PlatformSettings');
const Notification = require('../models/Notification');
const generateToken = require('../utils/generateToken');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([Review.init(), Ticket.init(), LedgerEntry.init()]);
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
    Booking.deleteMany({}).setOptions({ skipTenantScope: true }),
    Ticket.deleteMany({}).setOptions({ skipTenantScope: true }),
    Payment.deleteMany({}).setOptions({ skipTenantScope: true }),
    LedgerEntry.deleteMany({}).setOptions({ skipTenantScope: true, testCleanup: true }),
    Review.deleteMany({}).setOptions({ skipTenantScope: true }),
    AuditLog.deleteMany({}).setOptions({ testCleanup: true }),
    Announcement.deleteMany({}),
    PlatformSettings.deleteMany({}),
    Notification.deleteMany({}),
  ]);
});

describe('Phase 7: Reports, Reviews & Platform Administration', () => {
  let superAdmin, superAdminToken;
  let tenant, tenantAdminToken;
  let bus, route, futureSchedule, pastSchedule;
  let passenger, passengerToken;
  const futureDate = new Date(Date.now() + 3 * 24 * 3600 * 1000 + 3 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);

  beforeEach(async () => {
    superAdmin = await User.create({
      role: 'SUPER_ADMIN',
      fullName: 'Platform Admin',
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

    bus = await Bus.create({
      tenantId: tenant._id,
      plateNumber: 'ET-707',
      busType: 'VIP',
      totalSeats: 40,
      isActive: true,
    });

    route = await Route.create({
      tenantId: tenant._id,
      origin: { city: 'Addis Ababa' },
      destination: { city: 'Bahir Dar' },
      durationMinutes: 540,
      basePrice: 100000,
      isActive: true,
    });

    futureSchedule = await Schedule.create({
      tenantId: tenant._id,
      bus: bus._id,
      route: route._id,
      departureAt: new Date(`${futureDate}T06:00:00.000+03:00`),
      arrivalAt: new Date(`${futureDate}T15:00:00.000+03:00`),
      price: 100000,
      originCity: 'Addis Ababa',
      destinationCity: 'Bahir Dar',
      totalSeats: 40,
      availableSeats: 40,
      status: 'SCHEDULED',
    });

    pastSchedule = await Schedule.create({
      tenantId: tenant._id,
      bus: bus._id,
      route: route._id,
      departureAt: new Date(Date.now() - 2 * 86400000),
      arrivalAt: new Date(Date.now() - 2 * 86400000 + 9 * 3600000),
      price: 100000,
      originCity: 'Addis Ababa',
      destinationCity: 'Bahir Dar',
      totalSeats: 40,
      availableSeats: 38,
      status: 'COMPLETED',
    });

    passenger = await User.create({
      role: 'PASSENGER',
      fullName: 'Sara Mekonnen',
      phone: '+251944777888',
      email: 'sara@et.com',
      passwordHash: 'hash',
    });
    passengerToken = generateToken(passenger);
  });

  describe('Reviews & Search Rating Integration (REV-01, REV-02, BR-06)', () => {
    it('enforces BOARDED requirement, 14-day window, operator reply, search display & admin removal', async () => {
      // Unboarded booking cannot be reviewed
      const unboardedBooking = await Booking.create({
        tenantId: tenant._id,
        user: passenger._id,
        schedule: futureSchedule._id,
        reference: 'ET-UNBD-1111',
        status: 'CONFIRMED',
        passengers: [{ seatNumber: 1, passengerName: 'Sara Mekonnen' }],
        seatCount: 1,
        totalAmount: 100000,
        commissionRateSnapshot: 10,
        commissionAmount: 10000,
        netToTenant: 90000,
        paymentMethod: 'CHAPA',
      });
      await Ticket.create({
        tenantId: tenant._id,
        bookingId: unboardedBooking._id,
        scheduleId: futureSchedule._id,
        seatNumber: 1,
        passengerName: 'Sara Mekonnen',
        code: 'TK-UNBD1-11111',
        qrSignature: 'sig1',
        status: 'VALID',
      });

      const unboardedAttempt = await request(app)
        .post('/api/reviews')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ bookingId: unboardedBooking._id, rating: 5, comment: 'Not boarded yet' });
      expect(unboardedAttempt.status).toBe(403);

      // Boarded > 14 days ago rejected
      const oldBooking = await Booking.create({
        tenantId: tenant._id,
        user: passenger._id,
        schedule: pastSchedule._id,
        reference: 'ET-OLDB-2222',
        status: 'CONFIRMED',
        passengers: [{ seatNumber: 2, passengerName: 'Sara Mekonnen' }],
        seatCount: 1,
        totalAmount: 100000,
        commissionRateSnapshot: 10,
        commissionAmount: 10000,
        netToTenant: 90000,
        paymentMethod: 'CHAPA',
      });
      await Ticket.create({
        tenantId: tenant._id,
        bookingId: oldBooking._id,
        scheduleId: pastSchedule._id,
        seatNumber: 2,
        passengerName: 'Sara Mekonnen',
        code: 'TK-OLDB2-22222',
        qrSignature: 'sig2',
        status: 'BOARDED',
        boardedAt: new Date(Date.now() - 16 * 86400000),
      });

      const expiredWindowAttempt = await request(app)
        .post('/api/reviews')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ bookingId: oldBooking._id, rating: 4 });
      expect(expiredWindowAttempt.status).toBe(400);

      // Valid boarded booking within 14 days
      const validBooking = await Booking.create({
        tenantId: tenant._id,
        user: passenger._id,
        schedule: pastSchedule._id,
        reference: 'ET-GOOD-3333',
        status: 'CONFIRMED',
        passengers: [{ seatNumber: 3, passengerName: 'Sara Mekonnen' }],
        seatCount: 1,
        totalAmount: 100000,
        commissionRateSnapshot: 10,
        commissionAmount: 10000,
        netToTenant: 90000,
        paymentMethod: 'CHAPA',
      });
      await Ticket.create({
        tenantId: tenant._id,
        bookingId: validBooking._id,
        scheduleId: pastSchedule._id,
        seatNumber: 3,
        passengerName: 'Sara Mekonnen',
        code: 'TK-GOOD3-33333',
        qrSignature: 'sig3',
        status: 'BOARDED',
        boardedAt: new Date(Date.now() - 2 * 86400000),
      });

      const createRev = await request(app)
        .post('/api/reviews')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ bookingId: validBooking._id, rating: 5, comment: 'Smooth & punctual trip' });
      expect(createRev.status).toBe(201);

      // Duplicate review for same booking rejected
      const dupRev = await request(app)
        .post('/api/reviews')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ bookingId: validBooking._id, rating: 4 });
      expect(dupRev.status).toBe(409);

      // Rating appears in public search results
      const searchRes = await request(app).get(
        `/api/search/schedules?origin=Addis%20Ababa&destination=Bahir%20Dar&date=${futureDate}`
      );
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.results[0].rating).toEqual({ average: 5, count: 1 });

      // Tenant replies to review
      const replyRes = await request(app)
        .post(`/api/t/selam-bus/reviews/${createRev.body.review._id}/reply`)
        .set('Authorization', `Bearer ${tenantAdminToken}`)
        .send({ message: 'Thank you for riding with Selam Bus!' });
      expect(replyRes.status).toBe(200);
      expect(replyRes.body.review.tenantReply.message).toBe('Thank you for riding with Selam Bus!');

      // Super Admin removes abusive review & audit log captures it
      const removeRes = await request(app)
        .patch(`/api/admin/reviews/${createRev.body.review._id}/remove`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ reason: 'Spam test' });
      expect(removeRes.status).toBe(200);

      const publicReviews = await request(app).get('/api/reviews/operator/selam-bus');
      expect(publicReviews.body.reviewCount).toBe(0);
    });
  });

  describe('Reporting Dashboards & CSV Exports (RPT-01..04)', () => {
    it('returns tenant and super admin dashboard metrics and CSV exports', async () => {
      const booking = await Booking.create({
        tenantId: tenant._id,
        user: passenger._id,
        schedule: futureSchedule._id,
        reference: 'ET-RPT1-4444',
        status: 'CONFIRMED',
        passengers: [
          { seatNumber: 1, passengerName: 'Passenger 1' },
          { seatNumber: 2, passengerName: 'Passenger 2' },
        ],
        seatCount: 2,
        totalAmount: 200000,
        commissionRateSnapshot: 10,
        commissionAmount: 20000,
        netToTenant: 180000,
        paymentMethod: 'CHAPA',
      });

      await Ticket.insertMany([
        {
          tenantId: tenant._id,
          bookingId: booking._id,
          scheduleId: futureSchedule._id,
          seatNumber: 1,
          passengerName: 'Passenger 1',
          code: 'TK-RPT1-00001',
          qrSignature: 's1',
          status: 'VALID',
        },
        {
          tenantId: tenant._id,
          bookingId: booking._id,
          scheduleId: futureSchedule._id,
          seatNumber: 2,
          passengerName: 'Passenger 2',
          code: 'TK-RPT1-00002',
          qrSignature: 's2',
          status: 'VALID',
        },
      ]);

      await LedgerEntry.insertMany([
        {
          tenantId: tenant._id,
          bookingId: booking._id,
          entryType: 'SALE',
          direction: 'CREDIT',
          amount: 200000,
          idempotencyKey: `SALE:${booking._id}`,
        },
        {
          tenantId: tenant._id,
          bookingId: booking._id,
          entryType: 'COMMISSION',
          direction: 'DEBIT',
          amount: 20000,
          idempotencyKey: `COMMISSION:${booking._id}`,
        },
      ]);

      await Payment.create({
        tenantId: tenant._id,
        bookingId: booking._id,
        provider: 'CHAPA',
        providerReference: 'TX-FAIL-001',
        amount: 200000,
        status: 'FAILED',
      });

      const todayAddis = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);

      // Tenant dashboard (covering today through futureDate)
      const tenantDash = await request(app)
        .get(`/api/t/selam-bus/reports/dashboard?startDate=${todayAddis}&endDate=${futureDate}`)
        .set('Authorization', `Bearer ${tenantAdminToken}`);
      expect(tenantDash.status).toBe(200);
      expect(tenantDash.body.revenue.grossSalesSantim).toBe(200000);
      expect(tenantDash.body.commissionPaidSantim).toBe(20000);
      expect(tenantDash.body.ticketsSold).toBe(2);
      expect(tenantDash.body.occupancyByRoute[0].soldSeats).toBe(2);
      expect(tenantDash.body.occupancyByBus[0].plateNumber).toBe('ET-707');

      const tenantCsv = await request(app)
        .get(`/api/t/selam-bus/reports/dashboard?startDate=${todayAddis}&endDate=${futureDate}&format=csv`)
        .set('Authorization', `Bearer ${tenantAdminToken}`);
      expect(tenantCsv.status).toBe(200);
      expect(tenantCsv.headers['content-type']).toMatch(/text\/csv/);

      // Super Admin dashboard
      const adminDash = await request(app)
        .get(`/api/admin/reports/dashboard?startDate=${todayAddis}&endDate=${todayAddis}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(adminDash.status).toBe(200);
      expect(adminDash.body.grossSalesSantim).toBe(200000);
      expect(adminDash.body.commissionRevenueSantim).toBe(20000);
      expect(adminDash.body.activeTenantsCount).toBe(1);
      expect(adminDash.body.topRoutes[0].route).toBe('Addis Ababa -> Bahir Dar');
      expect(adminDash.body.failedPayments.count).toBe(1);

      const adminCsv = await request(app)
        .get(`/api/admin/reports/dashboard?startDate=${todayAddis}&endDate=${todayAddis}&format=csv`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(adminCsv.status).toBe(200);
      expect(adminCsv.headers['content-type']).toMatch(/text\/csv/);
    });
  });

  describe('Platform Admin, AuditLog, Manual Refunds, User Management & Announcements (ADM-01..05)', () => {
    it('manages settings, enforces append-only audit logs, issues manual refunds, deactivates users & posts announcements', async () => {
      // ADM-01: Update platform settings
      const setRes = await request(app)
        .patch('/api/admin/settings')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ holdMinutes: 15, maxSeatsPerBooking: 5 });
      expect(setRes.status).toBe(200);
      expect(setRes.body.settings.holdMinutes).toBe(15);

      // ADM-03: Manual refund
      const booking = await Booking.create({
        tenantId: tenant._id,
        user: passenger._id,
        schedule: futureSchedule._id,
        reference: 'ET-ADM3-5555',
        status: 'CONFIRMED',
        passengers: [{ seatNumber: 8, passengerName: 'Sara Mekonnen' }],
        seatCount: 1,
        totalAmount: 100000,
        commissionRateSnapshot: 10,
        commissionAmount: 10000,
        netToTenant: 90000,
        paymentMethod: 'CHAPA',
      });
      await Ticket.create({
        tenantId: tenant._id,
        bookingId: booking._id,
        scheduleId: futureSchedule._id,
        seatNumber: 8,
        passengerName: 'Sara Mekonnen',
        code: 'TK-ADM3-88888',
        qrSignature: 's8',
        status: 'VALID',
      });
      await Payment.create({
        tenantId: tenant._id,
        bookingId: booking._id,
        provider: 'CHAPA',
        providerReference: 'TX-ADM3-888',
        amount: 100000,
        status: 'SUCCEEDED',
      });

      const refundRes = await request(app)
        .post(`/api/admin/bookings/${booking._id}/refund`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ reason: 'Customer dispute resolved in passenger favor' });
      expect(refundRes.status).toBe(200);
      expect(refundRes.body.booking.status).toBe('REFUNDED');

      // ADM-04: Search & deactivate user
      const searchUsers = await request(app)
        .get('/api/admin/users?q=Sara')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(searchUsers.status).toBe(200);
      expect(searchUsers.body.count).toBe(1);

      const deactRes = await request(app)
        .patch(`/api/admin/users/${passenger._id}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ isActive: false, reason: 'Policy violation' });
      expect(deactRes.status).toBe(200);

      // Deactivated user's token is rejected immediately
      const blockedMe = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${passengerToken}`);
      expect(blockedMe.status).toBe(403);

      // ADM-05: Announcements
      const annRes = await request(app)
        .post('/api/admin/announcements')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          title: { en: 'Meskel Holiday Notice', am: 'የመስቀል በዓል ማሳሰቢያ' },
          body: { en: 'Book early for holiday travel.', am: 'ለበዓል ጉዞ ቀድመው ይያዙ።' },
          audience: 'PASSENGER',
        });
      expect(annRes.status).toBe(201);

      const pubAnn = await request(app).get('/api/announcements?audience=PASSENGER');
      expect(pubAnn.status).toBe(200);
      expect(pubAnn.body.count).toBe(1);

      // ADM-02: Append-only AuditLog verification
      const logsRes = await request(app)
        .get('/api/admin/audit-logs')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(logsRes.status).toBe(200);
      expect(logsRes.body.total).toBeGreaterThanOrEqual(4);

      await expect(AuditLog.updateOne({}, { $set: { action: 'TAMPERED' } })).rejects.toThrow(
        'append-only'
      );
      await expect(AuditLog.deleteOne({})).rejects.toThrow('append-only');
    });
  });
});
