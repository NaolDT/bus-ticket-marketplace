const crypto = require('node:crypto');

function isLiveChapaEnabled() {
  return Boolean(
    process.env.CHAPA_SECRET_KEY &&
      process.env.NODE_ENV !== 'test' &&
      process.env.PAYMENT_MOCK_MODE !== 'true'
  );
}

function getWebhookSecret(provider) {
  if (provider === 'TELEBIRR') {
    return process.env.TELEBIRR_WEBHOOK_SECRET || process.env.JWT_SECRET || 'dev-telebirr-secret';
  }
  return process.env.CHAPA_WEBHOOK_SECRET || process.env.JWT_SECRET || 'dev-chapa-secret';
}

function signWebhookPayload(provider, payload) {
  const bodyStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return crypto.createHmac('sha256', getWebhookSecret(provider)).update(bodyStr).digest('hex');
}

function verifyWebhookSignature(provider, headers, payload) {
  const sigHeader =
    provider === 'TELEBIRR'
      ? headers['x-telebirr-signature']
      : headers['x-chapa-signature'] || headers['chapa-signature'];

  if (!sigHeader || typeof sigHeader !== 'string') {
    return false;
  }

  const expected = signWebhookPayload(provider, payload);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sigHeader.trim(), 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

async function initializeCheckout({
  provider,
  txRef,
  amountSantim,
  user,
  booking,
  callbackUrl,
  returnUrl,
}) {
  const amountEtb = (amountSantim / 100).toFixed(2);

  if (provider === 'CHAPA' && isLiveChapaEnabled()) {
    const response = await fetch('https://api.chapa.co/v1/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.CHAPA_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountEtb,
        currency: 'ETB',
        email: user.email || 'passenger@bustickets.et',
        first_name: user.fullName,
        phone_number: user.phone,
        tx_ref: txRef,
        callback_url: callbackUrl,
        return_url: returnUrl,
        customization: {
          title: `Bus Ticket ${booking.reference}`,
        },
      }),
    });

    const data = await response.json();
    if (!response.ok || data.status !== 'success') {
      throw new Error(data.message || 'Failed to initialize Chapa payment');
    }
    return {
      checkoutUrl: data.data.checkout_url,
      mode: 'live',
    };
  }

  // Test/sandbox checkout URL (used in free-tier dev & automated tests)
  return {
    checkoutUrl: `https://checkout.sandbox.et/pay/${provider.toLowerCase()}/${txRef}`,
    mode: 'test',
  };
}

async function verifyTransactionWithProvider(provider, txRef, expectedAmountSantim) {
  if (provider === 'CHAPA' && isLiveChapaEnabled()) {
    const response = await fetch(`https://api.chapa.co/v1/transaction/verify/${encodeURIComponent(txRef)}`, {
      headers: {
        Authorization: `Bearer ${process.env.CHAPA_SECRET_KEY}`,
      },
    });
    const data = await response.json();
    if (!response.ok || data.status !== 'success' || !data.data) {
      return { verified: false, status: 'FAILED', raw: data };
    }

    const paidSantim = Math.round(Number(data.data.amount) * 100);
    if (paidSantim !== expectedAmountSantim || data.data.currency !== 'ETB') {
      return { verified: false, status: 'AMOUNT_MISMATCH', raw: data };
    }

    return { verified: true, status: 'SUCCEEDED', amountSantim: paidSantim, raw: data };
  }

  // Deterministic test-mode verification
  return {
    verified: true,
    status: 'SUCCEEDED',
    amountSantim: expectedAmountSantim,
    raw: { mode: 'test', tx_ref: txRef, status: 'success' },
  };
}

module.exports = {
  signWebhookPayload,
  verifyWebhookSignature,
  initializeCheckout,
  verifyTransactionWithProvider,
};
