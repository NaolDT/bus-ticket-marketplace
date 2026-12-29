const Notification = require('../models/Notification');

const TEMPLATES = {
  BOOKING_CONFIRMED: {
    en: {
      title: 'Booking Confirmed',
      message: (d) => `Your booking ${d.reference || ''} is confirmed. Have a safe trip!`,
    },
    am: {
      title: 'ቦታ ማስያዝ ተረጋግጧል',
      message: (d) => `የጉዞ ትኬትዎ (${d.reference || ''}) ተረጋግጧል። መልካም ጉዞ!`,
    },
  },
  PAYMENT_FAILED: {
    en: {
      title: 'Payment Failed',
      message: (d) => `Payment for booking ${d.reference || ''} could not be completed.`,
    },
    am: {
      title: 'ክፍያ አልተሳካም',
      message: (d) => `ለቦታ ማስያዝ ${d.reference || ''} የተደረገው ክፍያ አልተሳካም።`,
    },
  },
  SCHEDULE_CHANGED: {
    en: {
      title: 'Schedule Updated',
      message: (d) => `Departure time for ${d.route || 'your trip'} has been updated.`,
    },
    am: {
      title: 'የጉዞ ሰዓት ተቀይሯል',
      message: (d) => `የ${d.route || 'ጉዞዎ'} መነሻ ሰዓት ተሻሽሏል።`,
    },
  },
  SCHEDULE_CANCELLED: {
    en: {
      title: 'Schedule Cancelled',
      message: (d) => `Trip ${d.reference || ''} was cancelled by the operator. A full refund is issued.`,
    },
    am: {
      title: 'ጉዞ ተሰርዟል',
      message: (d) => `ጉዞው (${d.reference || ''}) በኦፕሬተሩ ተሰርዟል። ሙሉ ገንዘብ ተመላሽ ይደረጋል።`,
    },
  },
  REFUND_ISSUED: {
    en: {
      title: 'Refund Issued',
      message: (d) => `A refund for booking ${d.reference || ''} has been processed.`,
    },
    am: {
      title: 'ተመላሽ ገንዘብ ተፈጽሟል',
      message: (d) => `ለቦታ ማስያዝ ${d.reference || ''} ተመላሽ ገንዘብ ተፈጽሟል።`,
    },
  },
  TENANT_APPROVED: {
    en: {
      title: 'Operator Account Approved',
      message: () => 'Your bus operator account is now active. You can publish buses, routes, and schedules.',
    },
    am: {
      title: 'የኦፕሬተር መለያ ጸድቋል',
      message: () => 'የአውቶቡስ ኦፕሬተር መለያዎ ጸድቋል። አሁን መስመሮችን እና የጉዞ መርሃ ግብሮችን ማተም ይችላሉ።',
    },
  },
  TENANT_REJECTED: {
    en: {
      title: 'Operator Application Rejected',
      message: (d) => `Your operator application was rejected: ${d.reason || 'Please review your details.'}`,
    },
    am: {
      title: 'የኦፕሬተር ማመልከቻ ውድቅ ተደርጓል',
      message: (d) => `የኦፕሬተር ማመልከቻዎ ውድቅ ተደርጓል፦ ${d.reason || ''}`,
    },
  },
  TICKET_RESENT: {
    en: {
      title: 'E-Ticket Copy',
      message: (d) => `Here is your ticket code ${d.ticketCode || ''} for booking ${d.reference || ''}.`,
    },
    am: {
      title: 'የኢ-ትኬት ቅጂ',
      message: (d) => `የትኬት ቁጥርዎ ${d.ticketCode || ''} (ቦታ ማስያዝ ${d.reference || ''})።`,
    },
  },
};

function renderTemplate(event, language = 'en', data = {}) {
  const lang = language === 'am' ? 'am' : 'en';
  const entry = TEMPLATES[event];
  if (!entry) {
    return { title: event, message: JSON.stringify(data) };
  }
  const localized = entry[lang] || entry.en;
  return {
    title: localized.title,
    message: typeof localized.message === 'function' ? localized.message(data) : localized.message,
  };
}

async function deliverWithBackoff(fn, maxRetries = 3, baseDelayMs = 10) {
  let lastError;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      await fn(attempt);
      return { status: 'SENT', attempts: attempt };
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** (attempt - 1)));
      }
    }
  }
  return { status: 'FAILED', attempts: maxRetries, error: lastError };
}

/**
 * Sends a notification without ever throwing/blocking the caller (NTF-03).
 */
async function sendNotification({
  userId,
  tenantId = null,
  event,
  channel = 'IN_APP',
  language = 'en',
  data = {},
  externalSender = null,
}) {
  try {
    const { title, message } = renderTemplate(event, language, data);
    let delivery = { status: 'SENT', attempts: 1 };

    if (channel !== 'IN_APP' && typeof externalSender === 'function') {
      delivery = await deliverWithBackoff(() => externalSender({ title, message, channel, data }));
    }

    return await Notification.create({
      userId,
      tenantId,
      event,
      channel,
      language: language === 'am' ? 'am' : 'en',
      title,
      message,
      status: delivery.status,
      attempts: delivery.attempts,
      metadata: data,
    });
  } catch (err) {
    console.error('Non-blocking notification error:', err.message);
    return null;
  }
}

module.exports = {
  renderTemplate,
  deliverWithBackoff,
  sendNotification,
};
