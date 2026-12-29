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
const Notification = require('../models/Notification');
const generateToken = require('../utils/generateToken');
const notificationService = require('../services/notificationService');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([Hold.init(), Booking.init(), Ticket.init(), Payment.init(), LedgerEntry.init()]);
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
    Notification.deleteMany({}),
  ]);
});

describe('Phase 6: QR Tickets, PDF, Bilingual Notifications & Staff Operations', () => {
  let tenantA, staffA, staffTokenA;
  let tenantB, staffTokenB;
  let scheduleA, otherScheduleA;
  let passenger, passengerToken;

  beforeEach(async () => {
    tenantA = await Tenant.create({
      name: 'Selam Bus',
      slug: 'selam-bus',
      contactPhone: '+251911111111',
      contactEmail: 'selam@et.com',
      commissionRate: 10,
      status: 'ACTIVE',
    });

    staffA = await User.create({
      tenantId: tenantA._id,
      role: 'STAFF',
      fullName: 'Kebede Clerk',
      phone: '+251911222333',
      passwordHash: 'hash',
    });
    staffTokenA = generateToken(staffA);

    tenantB = await Tenant.create({
      name: 'Sky Bus',
      slug: 'sky-bus',
      contactPhone: '+251922111111',
      contactEmail: 'sky@et.com',
      status: 'ACTIVE',
    });

    const staffB = await User.create({
      tenantId: tenantB._id,
      role: 'STAFF',
      fullName: 'Sky Clerk',
      phone: '+251922222333',
      passwordHash: 'hash',
    });
    staffTokenB = generateToken(staffB);

    const busA = await Bus.create({
      tenantId: tenantA._id,
      plateNumber: 'ET-888',
      busType: 'STANDARD',
      totalSeats: 40,
      isActive: true,
    });

    const routeA = await Route.create({
      tenantId: tenantA._id,
      origin: { city: 'Addis Ababa', terminal: 'Autobus Tera' },
      destination: { city: 'Adama', terminal: 'Main' },
      durationMinutes: 90,
      basePrice: 25000, // 250 ETB
      isActive: true,
    });

    scheduleA = await Schedule.create({
      tenantId: tenantA._id,
      bus: busA._id,
      route: routeA._id,
      departureAt: new Date(Date.now() + 24 * 3600 * 1000),
      arrivalAt: new Date(Date.now() + 25.5 * 3600 * 1000),
      price: 25000,
      originCity: 'Addis Ababa',
      destinationCity: 'Adama',
      totalSeats: 40,
      availableSeats: 40,
      status: 'SCHEDULED',
    });

    otherScheduleA = await Schedule.create({
      tenantId: tenantA._id,
      bus: busA._id,
      route: routeA._id,
      departureAt: new Date(Date.now() + 48 * 3600 * 1000),
      arrivalAt: new Date(Date.now() + 49.5 * 3600 * 1000),
      price: 25000,
      originCity: 'Addis Ababa',
      destinationCity: 'Adama',
      totalSeats: 40,
      availableSeats: 40,
      status: 'SCHEDULED',
    });

    passenger = await User.create({
      role: 'PASSENGER',
      fullName: 'Almaz Ayele',
      phone: '+251944333444',
      language: 'am',
      passwordHash: 'hash',
    });
    passengerToken = generateToken(passenger);
  });

  it('OPS-01, AC-07, OPS-03 & OPS-05: counter sale, single-use boarding scan, manifest CSV & cash reconciliation', async () => {
    const saleRes = await request(app)
      .post('/api/t/selam-bus/ops/counter-sale')
      .set('Authorization', `Bearer ${staffTokenA}`)
      .send({
        scheduleId: scheduleA._id,
        boardingPoint: 'Autobus Tera',
        passengers: [
          { seatNumber: 1, passengerName: 'Tesfaye Lemma' },
          { seatNumber: 2, passengerName: 'Hanna Bekele' },
        ],
      });

    expect(saleRes.status).toBe(201);
    expect(saleRes.body.booking.status).toBe('CONFIRMED');
    expect(saleRes.body.tickets).toHaveLength(2);

    const ticket1 = saleRes.body.tickets[0];
    const qrPayload = JSON.stringify({
      code: ticket1.code,
      scheduleId: String(scheduleA._id),
      seatNumber: ticket1.seatNumber,
      sig: ticket1.qrSignature,
    });

    // Tampered signature rejected
    const tamperedRes = await request(app)
      .post('/api/t/selam-bus/ops/boarding/scan')
      .set('Authorization', `Bearer ${staffTokenA}`)
      .send({
        scheduleId: scheduleA._id,
        qrPayload: JSON.stringify({
          code: ticket1.code,
          scheduleId: String(scheduleA._id),
          seatNumber: ticket1.seatNumber,
          sig: 'tampered',
        }),
      });
    expect(tamperedRes.status).toBe(400);

    // Wrong schedule rejected
    const wrongScheduleRes = await request(app)
      .post('/api/t/selam-bus/ops/boarding/scan')
      .set('Authorization', `Bearer ${staffTokenA}`)
      .send({ scheduleId: otherScheduleA._id, ticketCode: ticket1.code });
    expect(wrongScheduleRes.status).toBe(400);

    // Cross-tenant staff scan fails closed with 404 (MT-05)
    const crossTenantScan = await request(app)
      .post('/api/t/sky-bus/ops/boarding/scan')
      .set('Authorization', `Bearer ${staffTokenB}`)
      .send({ scheduleId: scheduleA._id, ticketCode: ticket1.code });
    expect(crossTenantScan.status).toBe(404);

    // AC-07: First valid scan marks BOARDED
    const scan1 = await request(app)
      .post('/api/t/selam-bus/ops/boarding/scan')
      .set('Authorization', `Bearer ${staffTokenA}`)
      .send({ scheduleId: scheduleA._id, qrPayload });
    expect(scan1.status).toBe(200);
    expect(scan1.body.ticket.status).toBe('BOARDED');

    // AC-07: Second scan rejects duplicate with 409
    const scan2 = await request(app)
      .post('/api/t/selam-bus/ops/boarding/scan')
      .set('Authorization', `Bearer ${staffTokenA}`)
      .send({ scheduleId: scheduleA._id, ticketCode: ticket1.code });
    expect(scan2.status).toBe(409);

    // OPS-03: Manifest JSON & CSV export
    const manifestJson = await request(app)
      .get(`/api/t/selam-bus/ops/schedules/${scheduleA._id}/manifest`)
      .set('Authorization', `Bearer ${staffTokenA}`);
    expect(manifestJson.status).toBe(200);
    expect(manifestJson.body.passengerCount).toBe(2);

    const manifestCsv = await request(app)
      .get(`/api/t/selam-bus/ops/schedules/${scheduleA._id}/manifest?format=csv`)
      .set('Authorization', `Bearer ${staffTokenA}`);
    expect(manifestCsv.status).toBe(200);
    expect(manifestCsv.headers['content-type']).toMatch(/text\/csv/);
    expect(manifestCsv.text).toContain('Tesfaye Lemma');

    // OPS-05: Daily cash reconciliation per staff member
    const todayAddis = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
    const reconRes = await request(app)
      .get(`/api/t/selam-bus/ops/cash-reconciliation?date=${todayAddis}`)
      .set('Authorization', `Bearer ${staffTokenA}`);
    expect(reconRes.status).toBe(200);
    expect(reconRes.body.grandTotalSantim).toBe(50000);
    expect(reconRes.body.staffBreakdown[0].fullName).toBe('Kebede Clerk');
  });

  it('PAY-02, TKT-01..05 & NTF-01..03: pay-at-counter collection, ticket PDF download, Amharic notification & resend', async () => {
    // Passenger holds seat and books with CASH (PENDING_CASH)
    const holdRes = await request(app)
      .post('/api/holds')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ scheduleId: scheduleA._id, seats: [12], boardingPoint: 'Autobus Tera' });
    expect(holdRes.status).toBe(201);

    const bookingRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        holdGroupId: holdRes.body.holdGroupId,
        paymentMethod: 'CASH',
        passengers: [{ seatNumber: 12, passengerName: 'Almaz Ayele' }],
      });
    expect(bookingRes.status).toBe(201);
    expect(bookingRes.body.booking.status).toBe('PENDING_CASH');

    // Staff collects cash
    const collectRes = await request(app)
      .post(`/api/t/selam-bus/ops/bookings/${bookingRes.body.booking._id}/collect-cash`)
      .set('Authorization', `Bearer ${staffTokenA}`);
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.booking.status).toBe('CONFIRMED');

    // Passenger views hydrated tickets + QR payload
    const ticketsRes = await request(app)
      .get(`/api/tickets/booking/${bookingRes.body.booking._id}`)
      .set('Authorization', `Bearer ${passengerToken}`);
    expect(ticketsRes.status).toBe(200);
    expect(ticketsRes.body.tickets[0].qrPayload).toBeTruthy();
    expect(ticketsRes.body.tickets[0].priceFormatted).toBe('250.00 ETB');

    const ticketId = ticketsRes.body.tickets[0].id;

    // Download PDF ticket
    const pdfRes = await request(app)
      .get(`/api/tickets/${ticketId}/pdf`)
      .set('Authorization', `Bearer ${passengerToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdfRes.body.toString('utf8', 0, 8)).toBe('%PDF-1.4');

    // Resend ticket
    const resendRes = await request(app)
      .post(`/api/tickets/${ticketId}/resend`)
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({ channel: 'SMS' });
    expect(resendRes.status).toBe(200);

    // Amharic in-app notification was generated for passenger (language: 'am')
    const notifRes = await request(app)
      .get('/api/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${passengerToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.notifications.some((n) => n.language === 'am' && n.event === 'BOOKING_CONFIRMED')).toBe(true);

    // Backoff retry helper never throws/blocks even when external channel fails
    const failedNotif = await notificationService.sendNotification({
      userId: passenger._id,
      event: 'PAYMENT_FAILED',
      channel: 'EMAIL',
      language: 'am',
      externalSender: async () => {
        throw new Error('SMTP unavailable');
      },
    });
    expect(failedNotif.status).toBe('FAILED');
    expect(failedNotif.attempts).toBe(3);
  });
});
