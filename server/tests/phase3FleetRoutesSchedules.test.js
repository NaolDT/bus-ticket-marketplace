const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../app');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const City = require('../models/City');
const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Schedule = require('../models/Schedule');
const generateToken = require('../utils/generateToken');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

afterEach(async () => {
  await Tenant.deleteMany({});
  await User.deleteMany({}).setOptions({ skipTenantScope: true });
  await City.deleteMany({});
  await Bus.deleteMany({}).setOptions({ skipTenantScope: true });
  await Route.deleteMany({}).setOptions({ skipTenantScope: true });
  await Schedule.deleteMany({}).setOptions({ skipTenantScope: true });
});

describe('Phase 3: Fleet, Routes, Schedules & Tenant Operations', () => {
  let superAdminToken;
  let tenantA, tenantAdminA, tenantTokenA, staffA, staffTokenA;
  let tenantB, tenantAdminB, tenantTokenB;

  beforeEach(async () => {
    // Setup Super Admin
    const superAdmin = await User.create({
      role: 'SUPER_ADMIN',
      fullName: 'Super Admin',
      phone: '+251900000000',
      passwordHash: 'hash',
    });
    superAdminToken = generateToken(superAdmin);

    // Setup Tenant A (Selam Bus)
    tenantA = await Tenant.create({
      name: 'Selam Bus',
      slug: 'selam-bus',
      contactPhone: '+251911111111',
      contactEmail: 'info@selambus.et',
      isActive: true,
    });
    tenantAdminA = await User.create({
      tenantId: tenantA._id,
      role: 'TENANT_ADMIN',
      fullName: 'Selam Admin',
      phone: '+251911223344',
      passwordHash: 'hash',
    });
    tenantTokenA = generateToken(tenantAdminA);

    staffA = await User.create({
      tenantId: tenantA._id,
      role: 'STAFF',
      fullName: 'Selam Ticket Clerk',
      phone: '+251911556677',
      passwordHash: 'hash',
    });
    staffTokenA = generateToken(staffA);

    // Setup Tenant B (Sky Bus)
    tenantB = await Tenant.create({
      name: 'Sky Bus',
      slug: 'sky-bus',
      contactPhone: '+251922222222',
      contactEmail: 'info@skybus.et',
      isActive: true,
    });
    tenantAdminB = await User.create({
      tenantId: tenantB._id,
      role: 'TENANT_ADMIN',
      fullName: 'Sky Admin',
      phone: '+251922334455',
      passwordHash: 'hash',
    });
    tenantTokenB = generateToken(tenantAdminB);
  });

  describe('Master Data (Cities & Terminals)', () => {
    it('allows Super Admin to create a city and public to list it', async () => {
      const createRes = await request(app)
        .post('/api/master/cities')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: { en: 'Addis Ababa', am: 'አዲስ አበባ' },
          region: 'Addis Ababa',
          terminals: [
            { name: { en: 'Autobus Tera', am: 'አውቶቡስ ተራ' }, code: 'ABT' },
          ],
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.city.name.en).toBe('Addis Ababa');

      // Public list
      const listRes = await request(app).get('/api/master/cities');
      expect(listRes.status).toBe(200);
      expect(listRes.body.count).toBe(1);
      expect(listRes.body.cities[0].terminals[0].code).toBe('ABT');
    });

    it('rejects regular users or operators from adding cities', async () => {
      const res = await request(app)
        .post('/api/master/cities')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          name: { en: 'Hawassa', am: 'ሀዋሳ' },
          region: 'Sidama',
        });

      expect(res.status).toBe(403);
    });
  });

  describe('Fleet Management (Bus)', () => {
    it('creates a bus and enforces uniqueness within tenant, while allowing same plate in another tenant', async () => {
      const busPayload = {
        plateNumber: 'AA-3-12345',
        busType: 'VIP',
        totalSeats: 45,
        facilities: ['WiFi', 'AC', 'USB Charging'],
        seatLayout: { rows: 11, columns: 4, aislePosition: 2 },
      };

      // Tenant A creates bus
      const resA = await request(app)
        .post('/api/t/selam-bus/buses')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send(busPayload);

      expect(resA.status).toBe(201);
      expect(resA.body.bus.plateNumber).toBe('AA-3-12345');

      // Duplicate in Tenant A is rejected
      const dupRes = await request(app)
        .post('/api/t/selam-bus/buses')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send(busPayload);

      expect(dupRes.status).toBe(409);

      // Same plate in Tenant B is allowed
      const resB = await request(app)
        .post('/api/t/sky-bus/buses')
        .set('Authorization', `Bearer ${tenantTokenB}`)
        .send(busPayload);

      expect(resB.status).toBe(201);
    });

    it('prevents cross-tenant access to buses (fails closed with 404)', async () => {
      const busA = await request(app)
        .post('/api/t/selam-bus/buses')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({ plateNumber: 'ET-1001', totalSeats: 50 });

      const busId = busA.body.bus._id;

      // Tenant B tries to access Tenant A's bus
      const leakRes = await request(app)
        .get(`/api/t/sky-bus/buses/${busId}`)
        .set('Authorization', `Bearer ${tenantTokenB}`);

      expect(leakRes.status).toBe(404);
    });
  });

  describe('Route Management', () => {
    it('creates a route with santim base price and lists it', async () => {
      const routeRes = await request(app)
        .post('/api/t/selam-bus/routes')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          origin: { city: 'Addis Ababa', terminal: 'Autobus Tera' },
          destination: { city: 'Bahir Dar', terminal: 'Main Terminal' },
          boardingPoints: [{ name: 'Meskel Square', timeOffsetMinutes: 30 }],
          dropOffPoints: [{ name: 'Lake Tana Station' }],
          durationMinutes: 600,
          basePrice: 85000, // 850.00 ETB in santim
        });

      expect(routeRes.status).toBe(201);
      expect(routeRes.body.route.basePrice).toBe(85000);
      expect(routeRes.body.route.durationMinutes).toBe(600);

      const listRes = await request(app)
        .get('/api/t/selam-bus/routes')
        .set('Authorization', `Bearer ${tenantTokenA}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.count).toBe(1);
    });

    it('rejects route with non-integer santim amount', async () => {
      const res = await request(app)
        .post('/api/t/selam-bus/routes')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          origin: { city: 'Addis Ababa' },
          destination: { city: 'Hawassa' },
          durationMinutes: 300,
          basePrice: 500.5, // Not integer santim
        });

      expect(res.status).toBe(400);
    });
  });

  describe('Schedule Management & Overlap Prevention (SCH-02)', () => {
    let createdBus, createdRoute;

    beforeEach(async () => {
      const busRes = await request(app)
        .post('/api/t/selam-bus/buses')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({ plateNumber: 'SELAM-01', totalSeats: 40 });
      createdBus = busRes.body.bus;

      const routeRes = await request(app)
        .post('/api/t/selam-bus/routes')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          origin: { city: 'Addis Ababa' },
          destination: { city: 'Hawassa' },
          durationMinutes: 240, // 4 hours
          basePrice: 40000,
        });
      createdRoute = routeRes.body.route;
    });

    it('creates a schedule and blocks overlapping departures for the same bus', async () => {
      const departure1 = new Date('2026-12-01T06:00:00Z');
      const arrival1 = new Date('2026-12-01T10:00:00Z');

      const sch1Res = await request(app)
        .post('/api/t/selam-bus/schedules')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          busId: createdBus._id,
          routeId: createdRoute._id,
          departureAt: departure1.toISOString(),
          arrivalAt: arrival1.toISOString(),
        });

      expect(sch1Res.status).toBe(201);
      expect(sch1Res.body.schedule.status).toBe('SCHEDULED');
      expect(sch1Res.body.schedule.availableSeats).toBe(40);

      // Conflict 1: Starts during trip
      const conflictRes1 = await request(app)
        .post('/api/t/selam-bus/schedules')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          busId: createdBus._id,
          routeId: createdRoute._id,
          departureAt: new Date('2026-12-01T08:00:00Z').toISOString(),
        });

      expect(conflictRes1.status).toBe(409);

      // Conflict 2: Starts 30 mins after arrival (inside 60m turnaround buffer)
      const conflictRes2 = await request(app)
        .post('/api/t/selam-bus/schedules')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          busId: createdBus._id,
          routeId: createdRoute._id,
          departureAt: new Date('2026-12-01T10:30:00Z').toISOString(),
        });

      expect(conflictRes2.status).toBe(409);

      // Success: Departs after turnaround buffer (e.g. 11:30 AM, 90 mins later)
      const validRes = await request(app)
        .post('/api/t/selam-bus/schedules')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          busId: createdBus._id,
          routeId: createdRoute._id,
          departureAt: new Date('2026-12-01T11:30:00Z').toISOString(),
        });

      expect(validRes.status).toBe(201);
    });

    it('allows Staff to update schedule status (OPS-04)', async () => {
      const schRes = await request(app)
        .post('/api/t/selam-bus/schedules')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          busId: createdBus._id,
          routeId: createdRoute._id,
          departureAt: new Date('2026-12-05T06:00:00Z').toISOString(),
        });

      const schId = schRes.body.schedule._id;

      // Staff marks schedule BOARDING
      const boardingRes = await request(app)
        .patch(`/api/t/selam-bus/schedules/${schId}/status`)
        .set('Authorization', `Bearer ${staffTokenA}`)
        .send({ status: 'BOARDING' });

      expect(boardingRes.status).toBe(200);
      expect(boardingRes.body.schedule.status).toBe('BOARDING');
    });

    it('prevents deactivating a bus with an active future schedule (FLT-03)', async () => {
      await request(app)
        .post('/api/t/selam-bus/schedules')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          busId: createdBus._id,
          routeId: createdRoute._id,
          departureAt: new Date(Date.now() + 86400000).toISOString(), // tomorrow
        });

      const deactRes = await request(app)
        .patch(`/api/t/selam-bus/buses/${createdBus._id}/deactivate`)
        .set('Authorization', `Bearer ${tenantTokenA}`);

      expect(deactRes.status).toBe(400);
      expect(deactRes.body.error).toMatch(/future active schedules/);
    });
  });

  describe('Staff Account Operations (TEN-06)', () => {
    it('allows Tenant Admin to create staff and prevents staff from self-creating staff', async () => {
      const createRes = await request(app)
        .post('/api/t/selam-bus/staff')
        .set('Authorization', `Bearer ${tenantTokenA}`)
        .send({
          fullName: 'Kassahun Desta',
          phone: '+251977889900',
          password: 'Password123!',
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.staff.role).toBe('STAFF');

      // Staff user trying to create another staff
      const staffAttempt = await request(app)
        .post('/api/t/selam-bus/staff')
        .set('Authorization', `Bearer ${staffTokenA}`)
        .send({
          fullName: 'Unauthorized Staff',
          phone: '+251977889911',
          password: 'Password123!',
        });

      expect(staffAttempt.status).toBe(403);
    });
  });
});
