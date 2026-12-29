import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';
import { formatAddisDateTime, formatSantimToETB } from '../utils/format';

export default function CheckoutPage() {
  const { bookingId } = useParams();
  const { state } = useLocation();
  const { t, language, useEthiopian } = useI18n();
  const navigate = useNavigate();

  const [booking, setBooking] = useState(state?.booking || null);
  const [paymentInfo, setPaymentInfo] = useState(null);
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(!state?.booking);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const refreshStatus = async () => {
    try {
      const res = await apiRequest(`/api/payments/booking/${bookingId}/status`);
      setStatusData(res);
      if (res.bookingStatus === 'CONFIRMED') {
        navigate(`/tickets/${bookingId}`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!booking) {
      apiRequest('/api/bookings/my')
        .then((res) => {
          const found = (res.bookings || []).find((b) => b._id === bookingId);
          if (found) setBooking(found);
        })
        .catch(() => {});
    }
    refreshStatus();
  }, [bookingId]);

  const handleInitiatePayment = async () => {
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest('/api/payments/initiate', {
        method: 'POST',
        body: {
          bookingId,
          provider: booking?.paymentMethod === 'TELEBIRR' ? 'TELEBIRR' : 'CHAPA',
          returnUrl: `${window.location.origin}/tickets/${bookingId}`,
        },
      });
      setPaymentInfo(res);
      if (res.mode === 'live' && res.checkoutUrl) {
        window.location.href = res.checkoutUrl;
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="card">{t('common.loading')}</div>;

  const currentStatus = statusData?.bookingStatus || booking?.status;

  return (
    <div className="stack" style={{ maxWidth: '640px', margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>{t('checkout.title')}</h1>

      {error && <div className="alert alert-error">{error}</div>}

      <section className="card stack">
        {booking && (
          <>
            <div className="row-between">
              <span>{t('checkout.reference')}:</span>
              <strong>{booking.reference}</strong>
            </div>
            <div className="row-between">
              <span>{t('common.status')}:</span>
              <span className="badge badge-warning">{currentStatus}</span>
            </div>
            <div className="row-between">
              <span>{t('checkout.totalPayable')}:</span>
              <strong style={{ fontSize: '1.25rem', color: 'var(--primary)' }}>
                {formatSantimToETB(booking.totalAmount)}
              </strong>
            </div>
          </>
        )}

        {currentStatus === 'PENDING_CASH' ? (
          <div className="alert alert-info stack">
            <strong>{t('checkout.counterReserved')}</strong>
            <div>{t('checkout.counterNote')}</div>
            {booking?.expiresAt && (
              <div>
                <strong>{t('checkout.expiresAt')}:</strong>{' '}
                {formatAddisDateTime(booking.expiresAt, { language, useEthiopian })}
              </div>
            )}
          </div>
        ) : currentStatus === 'CONFIRMED' ? (
          <Link to={`/tickets/${bookingId}`} className="btn btn-primary">
            {t('checkout.viewTickets')}
          </Link>
        ) : (
          <div className="stack">
            <button
              type="button"
              className="btn btn-primary"
              disabled={submitting}
              onClick={handleInitiatePayment}
            >
              {t('checkout.payNow')}
            </button>

            {paymentInfo?.checkoutUrl && (
              <div className="alert alert-info stack">
                <div>
                  <strong>Test Checkout URL:</strong>{' '}
                  <a href={paymentInfo.checkoutUrl} target="_blank" rel="noreferrer">
                    {paymentInfo.checkoutUrl}
                  </a>
                </div>
                <div className="muted">
                  Ref: <code>{paymentInfo.payment?.providerReference}</code>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={refreshStatus}>
                  {t('common.refresh')}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
