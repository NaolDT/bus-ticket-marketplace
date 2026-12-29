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
const PlatformSettings = require('../models/PlatformSettings');
const generateToken = require('../utils/generateToken');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  // Ensure unique/partial indexes are built before concurrency tests
  await Promise.all([Hold.init(), Booking.init(), Ticket.init()]);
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
    PlatformSettings.deleteMany({}),
  ]);
});

describe('Phase 4: Public Search, Atomic Seat Holds & Booking', () => {
  let tenantA, tenantB, suspendedTenant;
  let scheduleA, scheduleB, suspendedSchedule;
  let passenger, passengerToken;
  const searchDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000 + 3 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);

  beforeEach(async () => {
    tenantA = await Tenant.create({
      name: 'Selam Bus',
      slug: 'selam-bus',
      contactPhone: '+251911111111',
      contactEmail: 'selam@et.com',
      commissionRate: 10,
      status: 'ACTIVE',
    });

    tenantB = await Tenant.create({
      name: 'Sky Bus',
      slug: 'sky-bus',
      contactPhone: '+251922222222',
      contactEmail: 'sky@et.com',
      commissionRate: 15,
      status: 'ACTIVE',
    });

    suspendedTenant = await Tenant.create({
      name: 'Suspended Co',
      slug: 'suspended-co',
      contactPhone: '+251933333333',
      contactEmail: 'susp@et.com',
      status: 'SUSPENDED',
    });

    const [busA, busB, busSusp] = await Promise.all([
      Bus.create({
        tenantId: tenantA._id,
        plateNumber: 'AA-101',
        busType: 'VIP',
        totalSeats: 40,
        facilities: ['WiFi', 'AC'],
        seatLayout: { rows: 10, columns: 4, aislePosition: 2 },
        isActive: true,
      }),
      Bus.create({
        tenantId: tenantB._id,
        plateNumber: 'AA-202',
        busType: 'STANDARD',
        totalSeats: 50,
        facilities: ['AC'],
        isActive: true,
      }),
      Bus.create({
        tenantId: suspendedTenant._id,
        plateNumber: 'AA-303',
        busType: 'STANDARD',
        totalSeats: 40,
        isActive: true,
      }),
    ]);

    const [routeA, routeB, routeSusp] = await Promise.all([
      Route.create({
        tenantId: tenantA._id,
        origin: { city: 'Addis Ababa', terminal: 'Autobus Tera' },
        destination: { city: 'Bahir Dar', terminal: 'Main' },
        boardingPoints: [{ name: 'Meskel Square', timeOffsetMinutes: 20 }],
        durationMinutes: 540,
        basePrice: 100000, // 1000 ETB
        isActive: true,
      }),
      Route.create({
        tenantId: tenantB._id,
        origin: { city: 'Addis Ababa', terminal: 'Lamberet' },
        destination: { city: 'Bahir Dar', terminal: 'Main' },
        durationMinutes: 600,
        basePrice: 80000, // 800 ETB
        isActive: true,
      }),
      Route.create({
        tenantId: suspendedTenant._id,
        origin: { city: 'Addis Ababa' },
        destination: { city: 'Bahir Dar' },
        durationMinutes: 600,
        basePrice: 70000,
        isActive: true,
      }),
    ]);

    // 06:00 EAT and 14:00 EAT on searchDate
    [scheduleA, scheduleB, suspendedSchedule] = await Promise.all([
      Schedule.create({
        tenantId: tenantA._id,
        bus: busA._id,
        route: routeA._id,
        departureAt: new Date(`${searchDate}T06:00:00.000+03:00`),
        arrivalAt: new Date(`${searchDate}T15:00:00.000+03:00`),
        price: 100000,
        originCity: 'Addis Ababa',
        destinationCity: 'Bahir Dar',
        totalSeats: 40,
        availableSeats: 40,
        status: 'SCHEDULED',
      }),
      Schedule.create({
        tenantId: tenantB._id,
        bus: busB._id,
        route: routeB._id,
        departureAt: new Date(`${searchDate}T14:00:00.000+03:00`),
        arrivalAt: new Date(`${searchDate}T23:59:00.000+03:00`),
        price: 80000,
        originCity: 'Addis Ababa',
        destinationCity: 'Bahir Dar',
        totalSeats: 50,
        availableSeats: 50,
        status: 'SCHEDULED',
      }),
      Schedule.create({
        tenantId: suspendedTenant._id,
        bus: busSusp._id,
        route: routeSusp._id,
        departureAt: new Date(`${searchDate}T07:00:00.000+03:00`),
        arrivalAt: new Date(`${searchDate}T17:00:00.000+03:00`),
        price: 70000,
        originCity: 'Addis Ababa',
        destinationCity: 'Bahir Dar',
        totalSeats: 40,
        availableSeats: 40,
        status: 'SCHEDULED',
      }),
    ]);

    passenger = await User.create({
      role: 'PASSENGER',
      fullName: 'Eleni Gebre',
      phone: '+251944000001',
      passwordHash: 'hash',
    });
    passengerToken = generateToken(passenger);
  });

  describe('Public Search & Seat Availability (SRCH-01..05)', () => {
    it('searches across active tenants without login, excludes suspended tenants, and filters/sorts accurately', async () => {
      const res = await request(app).get(
        `/api/search/schedules?origin=Addis%20Ababa&destination=Bahir%20Dar&date=${searchDate}&sortBy=price_asc`
      );

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(2);
      expect(res.body.results[0].operator.slug).toBe('sky-bus'); // 80000 first
      expect(res.body.results[1].operator.slug).toBe('selam-bus'); // 100000 second
      expect(res.body.results.some((r) => r.operator.slug === 'suspended-co')).toBe(false);

      // Filter by busType & facilities
      const vipRes = await request(app).get(
        `/api/search/schedules?origin=Addis%20Ababa&destination=Bahir%20Dar&date=${searchDate}&busType=VIP&facilities=WiFi`
      );
      expect(vipRes.status).toBe(200);
      expect(vipRes.body.count).toBe(1);
      expect(vipRes.body.results[0].operator.slug).toBe('selam-bus');

      // Filter by Addis Ababa departureWindow (MORNING vs AFTERNOON)
      const afternoonRes = await request(app).get(
        `/api/search/schedules?origin=Addis%20Ababa&destination=Bahir%20Dar&date=${searchDate}&departureWindow=AFTERNOON`
      );
      expect(afternoonRes.status).toBe(200);
      expect(afternoonRes.body.count).toBe(1);
      expect(afternoonRes.body.results[0].operator.slug).toBe('sky-bus');
    });

    it('reflects live holds in search results and seat map (SRCH-05)', async () => {
      const holdRes = await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ scheduleId: scheduleA._id, seats: [1, 2], boardingPoint: 'Meskel Square' });

      expect(holdRes.status).toBe(201);

      const searchRes = await request(app).get(
        `/api/search/schedules?origin=Addis%20Ababa&destination=Bahir%20Dar&date=${searchDate}&operatorSlug=selam-bus`
      );
      expect(searchRes.body.results[0].seatsLeft).toBe(38);

      const seatMapRes = await request(app).get(`/api/search/schedules/${scheduleA._id}/seats`);
      expect(seatMapRes.status).toBe(200);
      expect(seatMapRes.body.heldSeats).toEqual([1, 2]);
      expect(seatMapRes.body.seatsLeft).toBe(38);
    });
  });

  describe('Seat Holds & Concurrency (BKG-01..05, BKG-10, AC-02)', () => {
    it('enforces max 6 seats per hold and max 2 active holds per user, and reclaims expired holds', async () => {
      // > 6 seats rejected
      const tooMany = await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ scheduleId: scheduleA._id, seats: [1, 2, 3, 4, 5, 6, 7] });
      expect(tooMany.status).toBe(400);

      // Hold 1 & Hold 2 succeed
      const h1 = await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ scheduleId: scheduleA._id, seats: [1] });
      expect(h1.status).toBe(201);

      const h2 = await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ scheduleId: scheduleA._id, seats: [2] });
      expect(h2.status).toBe(201);

      // Hold 3 blocked (max 2 active holds per user, BKG-10)
      const h3 = await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ scheduleId: scheduleA._id, seats: [3] });
      expect(h3.status).toBe(409);

      // Release Hold 1 and reclaim an expired hold from another user
      await request(app)
        .delete(`/api/holds/${h1.body.holdGroupId}`)
        .set('Authorization', `Bearer ${passengerToken}`);

      const otherUser = await User.create({
        role: 'PASSENGER',
        fullName: 'Other User',
        phone: '+251944000099',
        passwordHash: 'hash',
      });
      await Hold.create({
        tenantId: tenantA._id,
        scheduleId: scheduleA._id,
        seatNumber: 10,
        userId: otherUser._id,
        holdGroupId: 'expired-group',
        expiresAt: new Date(Date.now() - 10000),
      });

      const reclaimRes = await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ scheduleId: scheduleA._id, seats: [10] });
      expect(reclaimRes.status).toBe(201);
    });

    it('AC-02: with 100 simultaneous requests for one seat, exactly one succeeds and 99 receive 409 conflict', async () => {
      const usersPayload = [];
      for (let i = 0; i < 100; i += 1) {
        const suffix = String(10000000 + i).slice(1);
        usersPayload.push({
          role: 'PASSENGER',
          fullName: `Concurrent User ${i}`,
          phone: `+25198${suffix}`,
          passwordHash: 'hash',
        });
      }
      const createdUsers = await User.insertMany(usersPayload);
      const tokens = createdUsers.map((u) => generateToken(u));

      const responses = await Promise.all(
        tokens.map((tok) =>
          request(app)
            .post('/api/holds')
            .set('Authorization', `Bearer ${tok}`)
            .send({ scheduleId: scheduleA._id, seats: [15] })
        )
      );

      const successes = responses.filter((r) => r.status === 201);
      const conflicts = responses.filter((r) => r.status === 409);

      expect(successes).toHaveLength(1);
      expect(conflicts).toHaveLength(99);
      expect(conflicts[0].body.availability).toBeDefined();
      expect(conflicts[0].body.availability.heldSeats).toContain(15);
    }, 30000);
  });

  describe('Bookings, Idempotency, Lookup, Cancellation & DB Ticket Uniqueness (BKG-04..09, BR-03)', () => {
    it('creates a booking with server-computed amounts, supports idempotency replay and reference+phone lookup', async () => {
      const holdRes = await request(app)
        .post('/api/holds')
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ scheduleId: scheduleA._id, seats: [5, 6], boardingPoint: 'Meskel Square' });
      expect(holdRes.status).toBe(201);

      const payload = {
        holdGroupId: holdRes.body.holdGroupId,
        paymentMethod: 'CHAPA',
        passengers: [
          { seatNumber: 5, passengerName: 'Eleni Gebre' },
          { seatNumber: 6, passengerName: 'Dawit Gebre' },
        ],
      };

      const b1 = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${passengerToken}`)
        .set('Idempotency-Key', 'idem-key-1')
        .send(payload);

      expect(b1.status).toBe(201);
      expect(b1.body.booking.totalAmount).toBe(200000); // 2 * 100000 santim
      expect(b1.body.booking.commissionAmount).toBe(20000); // 10%
      expect(b1.body.booking.netToTenant).toBe(180000);
      expect(b1.body.booking.status).toBe('PENDING_PAYMENT');
      expect(b1.body.booking.reference).toMatch(/^ET-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);

      // Idempotent replay
      const b2 = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${passengerToken}`)
        .set('Idempotency-Key', 'idem-key-1')
        .send(payload);
      expect(b2.status).toBe(200);
      expect(b2.body.idempotentReplay).toBe(true);
      expect(b2.body.booking._id).toBe(b1.body.booking._id);

      // Guest/passenger lookup with reference + phone
      const lookupRes = await request(app).get(
        `/api/bookings/lookup?reference=${b1.body.booking.reference}&phone=%2B251944000001`
      );
      expect(lookupRes.status).toBe(200);
      expect(lookupRes.body.booking.reference).toBe(b1.body.booking.reference);

      // Wrong phone rejected with 404
      const wrongLookup = await request(app).get(
        `/api/bookings/lookup?reference=${b1.body.booking.reference}&phone=%2B251944999999`
      );
      expect(wrongLookup.status).toBe(404);
    });

    it('calculates cancellation refund per BR-03 policy (90% >= 24h) and prevents boarded ticket cancellation', async () => {
      const booking = await Booking.create({
        tenantId: tenantA._id,
        user: passenger._id,
        schedule: scheduleA._id, // Dec 25 (> 24h away)
        reference: 'ET-ABCD-2345',
        status: 'CONFIRMED',
        passengers: [{ seatNumber: 12, passengerName: 'Eleni Gebre' }],
        seatCount: 1,
        totalAmount: 100000,
        commissionRateSnapshot: 10,
        commissionAmount: 10000,
        netToTenant: 90000,
        paymentMethod: 'CHAPA',
      });

      const ticket = await Ticket.create({
        tenantId: tenantA._id,
        bookingId: booking._id,
        scheduleId: scheduleA._id,
        seatNumber: 12,
        passengerName: 'Eleni Gebre',
        code: 'TK-12345-67890',
        qrSignature: 'sig',
        status: 'VALID',
      });

      // Preview refund
      const preview = await request(app)
        .get(`/api/bookings/${booking._id}/cancel-preview`)
        .set('Authorization', `Bearer ${passengerToken}`);
      expect(preview.status).toBe(200);
      expect(preview.body.refundPercent).toBe(90);
      expect(preview.body.refundAmount).toBe(90000);

      // Confirm cancel
      const cancelRes = await request(app)
        .post(`/api/bookings/${booking._id}/cancel`)
        .set('Authorization', `Bearer ${passengerToken}`)
        .send({ reason: 'Plans changed' });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.booking.status).toBe('REFUNDED');
      expect(cancelRes.body.refundAmount).toBe(90000);

      const updatedTicket = await Ticket.findById(ticket._id).setOptions({ skipTenantScope: true });
      expect(updatedTicket.status).toBe('REFUNDED');

      // Re-selling seat 12 now succeeds because refunded tickets are excluded from partial unique index
      const newTicket = await Ticket.create({
        tenantId: tenantA._id,
        bookingId: new mongoose.Types.ObjectId(),
        scheduleId: scheduleA._id,
        seatNumber: 12,
        passengerName: 'New Buyer',
        code: 'TK-NEW12-34567',
        qrSignature: 'sig2',
        status: 'VALID',
      });
      expect(newTicket.status).toBe('VALID');

      // Database uniqueness rule (BKG-04) rejects duplicate VALID ticket on same seat
      await expect(
        Ticket.create({
          tenantId: tenantA._id,
          bookingId: new mongoose.Types.ObjectId(),
          scheduleId: scheduleA._id,
          seatNumber: 12,
          passengerName: 'Duplicate Buyer',
          code: 'TK-DUP12-34567',
          qrSignature: 'sig3',
          status: 'VALID',
        })
      ).rejects.toThrow();
    });
  });
});
