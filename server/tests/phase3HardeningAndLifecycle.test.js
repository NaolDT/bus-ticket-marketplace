const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../app');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const OtpCode = require('../models/OtpCode');
const Bus = require('../models/Bus');
const Route = require('../models/Route');
const Schedule = require('../models/Schedule');
const Booking = require('../models/Booking');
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
  await Promise.all([
    Tenant.deleteMany({}),
    User.deleteMany({}).setOptions({ skipTenantScope: true }),
    RefreshToken.deleteMany({}),
    OtpCode.deleteMany({}),
    Bus.deleteMany({}).setOptions({ skipTenantScope: true }),
    Route.deleteMany({}).setOptions({ skipTenantScope: true }),
    Schedule.deleteMany({}).setOptions({ skipTenantScope: true }),
    Booking.deleteMany({}).setOptions({ skipTenantScope: true }),
  ]);
});

describe('Phase 3 Hardening: Auth Refresh, Lockout, OTP, Tenant Lifecycle & Recurring Schedules', () => {
  let superAdminToken;

  beforeEach(async () => {
    const superAdmin = await User.create({
      role: 'SUPER_ADMIN',
      fullName: 'Super Admin',
      phone: '+251900000000',
      passwordHash: 'hash',
    });
    superAdminToken = generateToken(superAdmin);
  });

  describe('Auth Hardening (AUTH-02, AUTH-05, AUTH-06, AUTH-07, AUTH-08)', () => {
    it('supports registration OTP verification, refresh token rotation, reuse detection, and logout-all', async () => {
      const regRes = await request(app).post('/api/auth/register').send({
        fullName: 'Abebe Bikila',
        phone: '+251911000001',
        password: 'Password123!',
      });

      expect(regRes.status).toBe(201);
      expect(regRes.body.token).toBeTruthy();
      expect(regRes.body.refreshToken).toBeTruthy();
      expect(regRes.body.devOtp).toMatch(/^\d{6}$/);

      // Confirm phone verification
      const verifyRes = await request(app)
        .post('/api/auth/verify-phone/confirm')
        .set('Authorization', `Bearer ${regRes.body.token}`)
        .send({ code: regRes.body.devOtp });
      expect(verifyRes.status).toBe(200);

      // Refresh token rotates
      const refresh1 = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: regRes.body.refreshToken });
      expect(refresh1.status).toBe(200);
      expect(refresh1.body.refreshToken).not.toBe(regRes.body.refreshToken);

      // Replaying old refresh token triggers reuse detection and revokes family
      const replayRes = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: regRes.body.refreshToken });
      expect(replayRes.status).toBe(401);

      const compromisedFollowUp = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: refresh1.body.refreshToken });
      expect(compromisedFollowUp.status).toBe(401);

      // Login & logout-all
      const loginRes = await request(app).post('/api/auth/login').send({
        phone: '+251911000001',
        password: 'Password123!',
      });
      expect(loginRes.status).toBe(200);

      const logoutAllRes = await request(app)
        .post('/api/auth/logout-all')
        .set('Authorization', `Bearer ${loginRes.body.token}`);
      expect(logoutAllRes.status).toBe(200);

      const afterLogoutAll = await request(app)
        .post('/api/auth/refresh')
        .send({ refreshToken: loginRes.body.refreshToken });
      expect(afterLogoutAll.status).toBe(401);
    });

    it('locks account after 5 failed login attempts and supports OTP password reset', async () => {
      await request(app).post('/api/auth/register').send({
        fullName: 'Tirunesh Dibaba',
        phone: '+251911000002',
        password: 'Password123!',
      });

      for (let i = 0; i < 5; i += 1) {
        const failRes = await request(app).post('/api/auth/login').send({
          phone: '+251911000002',
          password: 'WrongPassword!',
        });
        expect(failRes.status).toBe(401);
      }

      const lockedRes = await request(app).post('/api/auth/login').send({
        phone: '+251911000002',
        password: 'Password123!',
      });
      expect(lockedRes.status).toBe(429);

      // Reset password via OTP clears lock
      const resetReq = await request(app)
        .post('/api/auth/password/reset-request')
        .send({ phone: '+251911000002' });
      expect(resetReq.status).toBe(200);

      const resetConfirm = await request(app).post('/api/auth/password/reset-confirm').send({
        phone: '+251911000002',
        code: resetReq.body.devOtp,
        newPassword: 'NewPassword123!',
      });
      expect(resetConfirm.status).toBe(200);

      const loginNew = await request(app).post('/api/auth/login').send({
        phone: '+251911000002',
        password: 'NewPassword123!',
      });
      expect(loginNew.status).toBe(200);
    });

    it('enforces HTTP rate limiting when enabled', async () => {
      let lastStatus = 200;
      for (let i = 0; i < 22; i += 1) {
        const res = await request(app)
          .post('/api/auth/password/reset-request')
          .set('x-enable-rate-limit', 'true')
          .send({ phone: '+251911999999' });
        lastStatus = res.status;
      }
      expect(lastStatus).toBe(429);
    });
  });

  describe('Tenant Lifecycle, Commission, Profile & Staff Deactivation (TEN-03..07)', () => {
    it('supports tenant rejection, approval, suspension, reactivation, commission updates, and immutable slug', async () => {
      const regRes = await request(app).post('/api/tenants/register').send({
        name: 'Habesha Bus',
        slug: 'habesha-bus',
        contactPhone: '+251911333333',
        contactEmail: 'ops@habesha.et',
        licenseNumber: 'ET-TRANS-9988',
        adminFullName: 'Dawit Mekonnen',
        adminPhone: '+251911444444',
        adminPassword: 'Password123!',
      });

      expect(regRes.status).toBe(201);
      const tenantId = regRes.body.tenant._id;
      expect(regRes.body.tenant.status).toBe('PENDING');

      // Pending operator cannot log in
      const pendingLogin = await request(app).post('/api/auth/login').send({
        phone: '+251911444444',
        password: 'Password123!',
      });
      expect(pendingLogin.status).toBe(403);

      // Reject with reason
      const rejectRes = await request(app)
        .patch(`/api/tenants/${tenantId}/reject`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ reason: 'License scan unreadable' });
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.body.tenant.status).toBe('REJECTED');

      // Approve & update commission
      const approveRes = await request(app)
        .patch(`/api/tenants/${tenantId}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.tenant.status).toBe('ACTIVE');

      const commRes = await request(app)
        .patch(`/api/tenants/${tenantId}/commission`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ commissionRate: 12.5 });
      expect(commRes.status).toBe(200);
      expect(commRes.body.tenant.commissionRate).toBe(12.5);

      // Operator logs in and updates profile, cannot mutate slug
      const adminLogin = await request(app).post('/api/auth/login').send({
        phone: '+251911444444',
        password: 'Password123!',
      });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.body.token;

      const slugChange = await request(app)
        .patch('/api/t/habesha-bus/profile')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ slug: 'new-slug' });
      expect(slugChange.status).toBe(400);

      const profileUpdate = await request(app)
        .patch('/api/t/habesha-bus/profile')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ description: 'Comfortable intercity coaches', brandColor: '#1E40AF' });
      expect(profileUpdate.status).toBe(200);
      expect(profileUpdate.body.tenant.brandColor).toBe('#1E40AF');

      // Create & deactivate staff immediately blocks staff token
      const staffRes = await request(app)
        .post('/api/t/habesha-bus/staff')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ fullName: 'Staff One', phone: '+251911555555', password: 'Password123!' });
      expect(staffRes.status).toBe(201);

      const staffLogin = await request(app).post('/api/auth/login').send({
        phone: '+251911555555',
        password: 'Password123!',
      });
      expect(staffLogin.status).toBe(200);

      await request(app)
        .patch(`/api/t/habesha-bus/staff/${staffRes.body.staff.id}/deactivate`)
        .set('Authorization', `Bearer ${adminToken}`);

      const blockedStaffReq = await request(app)
        .get('/api/t/habesha-bus/buses')
        .set('Authorization', `Bearer ${staffLogin.body.token}`);
      expect(blockedStaffReq.status).toBe(403);

      // Suspend tenant blocks admin login, reactivate restores it
      await request(app)
        .patch(`/api/tenants/${tenantId}/suspend`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ reason: 'Audit hold' });

      const suspendedLogin = await request(app).post('/api/auth/login').send({
        phone: '+251911444444',
        password: 'Password123!',
      });
      expect(suspendedLogin.status).toBe(403);

      await request(app)
        .patch(`/api/tenants/${tenantId}/reactivate`)
        .set('Authorization', `Bearer ${superAdminToken}`);

      const reactivatedLogin = await request(app).post('/api/auth/login').send({
        phone: '+251911444444',
        password: 'Password123!',
      });
      expect(reactivatedLogin.status).toBe(200);
    });
  });

  describe('Recurring Schedules & Schedule Edit/Cancel (SCH-03, SCH-05, SCH-06)', () => {
    it('generates daily recurring schedules and enforces BR-05 price lock after booking', async () => {
      const tenant = await Tenant.create({
        name: 'Walya Bus',
        slug: 'walya-bus',
        contactPhone: '+251933111111',
        contactEmail: 'walya@et.com',
        status: 'ACTIVE',
      });
      const admin = await User.create({
        tenantId: tenant._id,
        role: 'TENANT_ADMIN',
        fullName: 'Walya Admin',
        phone: '+251933222222',
        passwordHash: 'hash',
      });
      const token = generateToken(admin);

      const busRes = await request(app)
        .post('/api/t/walya-bus/buses')
        .set('Authorization', `Bearer ${token}`)
        .send({ plateNumber: 'WAL-01', totalSeats: 40 });
      const routeRes = await request(app)
        .post('/api/t/walya-bus/routes')
        .set('Authorization', `Bearer ${token}`)
        .send({
          origin: { city: 'Addis Ababa' },
          destination: { city: 'Gondar' },
          durationMinutes: 600,
          basePrice: 120000,
        });

      const recRes = await request(app)
        .post('/api/t/walya-bus/schedules/recurring')
        .set('Authorization', `Bearer ${token}`)
        .send({
          busId: busRes.body.bus._id,
          routeId: routeRes.body.route._id,
          startDepartureAt: '2026-12-20T03:00:00Z',
          endDate: '2026-12-22T03:00:00Z',
          frequency: 'DAILY',
        });

      expect(recRes.status).toBe(201);
      expect(recRes.body.createdCount).toBe(3);

      const scheduleId = recRes.body.schedules[0]._id;

      // Editable before bookings
      const editBefore = await request(app)
        .patch(`/api/t/walya-bus/schedules/${scheduleId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ price: 125000 });
      expect(editBefore.status).toBe(200);
      expect(editBefore.body.schedule.price).toBe(125000);

      // Create a confirmed booking directly for schedule edit/cancel test
      await Booking.create({
        tenantId: tenant._id,
        user: admin._id,
        schedule: scheduleId,
        reference: 'ET-TEST-1234',
        status: 'CONFIRMED',
        passengers: [{ seatNumber: 1, passengerName: 'Test Passenger' }],
        seatCount: 1,
        totalAmount: 125000,
        commissionRateSnapshot: 10,
        commissionAmount: 12500,
        netToTenant: 112500,
        paymentMethod: 'CHAPA',
      });

      // Price edit blocked after booking (BR-05)
      const editAfter = await request(app)
        .patch(`/api/t/walya-bus/schedules/${scheduleId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ price: 130000 });
      expect(editAfter.status).toBe(400);

      // Cancel schedule refunds confirmed bookings (SCH-06)
      const cancelRes = await request(app)
        .patch(`/api/t/walya-bus/schedules/${scheduleId}/cancel`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'Mechanical maintenance' });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.refundedBookingsCount).toBe(1);
    });
  });
});
