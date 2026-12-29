const Booking = require('../models/Booking');
const Ticket = require('../models/Ticket');
const Schedule = require('../models/Schedule');
const Tenant = require('../models/Tenant');
const ticketService = require('../services/ticketService');
const notificationService = require('../services/notificationService');
const httpError = require('../utils/httpError');

function formatAddisDateTime(date) {
  const d = new Date(new Date(date).getTime() + 3 * 60 * 60 * 1000);
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} EAT (UTC+3)`;
}

function formatEtbFromSantim(santim) {
  return `${(santim / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ETB`;
}

function escapePdfText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, '?');
}

function buildMinimalPdfBuffer(lines) {
  const streamLines = ['BT', '/F1 12 Tf', '50 760 Td', '16 TL'];
  lines.forEach((line, idx) => {
    const cmd = idx === 0 ? `(${escapePdfText(line)}) Tj` : `T* (${escapePdfText(line)}) Tj`;
    streamLines.push(cmd);
  });
  streamLines.push('ET');
  const streamContent = streamLines.join('\n');

  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

async function authorizeBookingAccess(bookingId, user) {
  const booking = await Booking.findById(bookingId).setOptions({ skipTenantScope: true });
  if (!booking) {
    throw httpError(404, 'Booking not found');
  }

  const isOwner = booking.user.toString() === user._id.toString();
  const isTenantOp =
    user.tenantId &&
    booking.tenantId.toString() === user.tenantId.toString() &&
    ['TENANT_ADMIN', 'STAFF'].includes(user.role);
  const isSuperAdmin = user.role === 'SUPER_ADMIN';

  if (!isOwner && !isTenantOp && !isSuperAdmin) {
    throw httpError(404, 'Booking not found');
  }

  return booking;
}

async function hydrateTicketDetails(ticket, booking, schedule, tenant) {
  const unitPrice = booking.seatCount > 0 ? Math.round(booking.totalAmount / booking.seatCount) : 0;

  return {
    id: ticket._id,
    code: ticket.code,
    status: ticket.status,
    seatNumber: ticket.seatNumber,
    passengerName: ticket.passengerName,
    qrPayload: ticketService.buildQrPayload(ticket),
    qrSignature: ticket.qrSignature,
    bookingReference: booking.reference,
    boardingPoint: booking.boardingPoint || (schedule.route && schedule.route.origin.terminal) || '',
    operator: {
      name: tenant.name,
      slug: tenant.slug,
      supportPhone: tenant.supportPhone || tenant.contactPhone,
    },
    route: {
      origin: schedule.originCity,
      destination: schedule.destinationCity,
    },
    busPlate: schedule.bus ? schedule.bus.plateNumber : '',
    departureAt: schedule.departureAt,
    departureAddis: formatAddisDateTime(schedule.departureAt),
    arrivalAt: schedule.arrivalAt,
    priceSantim: unitPrice,
    priceFormatted: formatEtbFromSantim(unitPrice),
  };
}

async function getTicketsForBooking(req, res) {
  const booking = await authorizeBookingAccess(req.params.bookingId, req.user);

  const [tickets, schedule, tenant] = await Promise.all([
    Ticket.find({ bookingId: booking._id }).setOptions({ skipTenantScope: true }).sort({ seatNumber: 1 }),
    Schedule.findById(booking.schedule)
      .setOptions({ skipTenantScope: true })
      .populate({ path: 'bus', select: 'plateNumber busType', options: { skipTenantScope: true } })
      .populate({ path: 'route', select: 'origin destination', options: { skipTenantScope: true } }),
    Tenant.findById(booking.tenantId),
  ]);

  const hydrated = await Promise.all(
    tickets.map((t) => hydrateTicketDetails(t, booking, schedule, tenant))
  );

  res.json({ count: hydrated.length, tickets: hydrated });
}

async function downloadTicketPdf(req, res) {
  const ticket = await Ticket.findById(req.params.id).setOptions({ skipTenantScope: true });
  if (!ticket) {
    throw httpError(404, 'Ticket not found');
  }

  const booking = await authorizeBookingAccess(ticket.bookingId, req.user);
  const [schedule, tenant] = await Promise.all([
    Schedule.findById(ticket.scheduleId)
      .setOptions({ skipTenantScope: true })
      .populate({ path: 'bus', select: 'plateNumber', options: { skipTenantScope: true } })
      .populate({ path: 'route', select: 'origin destination', options: { skipTenantScope: true } }),
    Tenant.findById(ticket.tenantId),
  ]);

  const details = await hydrateTicketDetails(ticket, booking, schedule, tenant);
  const lines = [
    'ETHIOPIA BUS TICKET MARKETPLACE - E-TICKET',
    '------------------------------------------',
    `Ticket Code: ${details.code} (${details.status})`,
    `Booking Ref: ${details.bookingReference}`,
    `Operator: ${details.operator.name}`,
    `Route: ${details.route.origin} -> ${details.route.destination}`,
    `Boarding Point: ${details.boardingPoint || 'Main Terminal'}`,
    `Departure: ${details.departureAddis}`,
    `Bus Plate: ${details.busPlate}`,
    `Seat Number: ${details.seatNumber}`,
    `Passenger: ${details.passengerName}`,
    `Fare Paid: ${details.priceFormatted}`,
  ];

  const pdfBuffer = buildMinimalPdfBuffer(lines);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${details.code}.pdf"`);
  res.send(pdfBuffer);
}

async function resendTicket(req, res) {
  const { channel = 'EMAIL' } = req.body;
  const normalizedChannel = String(channel).toUpperCase();
  if (!['EMAIL', 'SMS'].includes(normalizedChannel)) {
    throw httpError(400, "channel must be 'EMAIL' or 'SMS'");
  }

  const ticket = await Ticket.findById(req.params.id).setOptions({ skipTenantScope: true });
  if (!ticket) {
    throw httpError(404, 'Ticket not found');
  }

  const booking = await authorizeBookingAccess(ticket.bookingId, req.user);

  const notification = await notificationService.sendNotification({
    userId: booking.user,
    tenantId: booking.tenantId,
    event: 'TICKET_RESENT',
    channel: normalizedChannel,
    language: req.user.language || 'en',
    data: {
      ticketCode: ticket.code,
      reference: booking.reference,
      seatNumber: ticket.seatNumber,
    },
  });

  res.json({
    message: `Ticket copy queued via ${normalizedChannel}`,
    notification,
  });
}

module.exports = {
  getTicketsForBooking,
  downloadTicketPdf,
  resendTicket,
};
