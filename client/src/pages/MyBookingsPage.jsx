import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';
import { formatAddisDateTime, formatSantimToETB } from '../utils/format';

export default function MyBookingsPage() {
  const { t, language, useEthiopian } = useI18n();
  const [tab, setTab] = useState('upcoming');
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cancelPreview, setCancelPreview] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [reviewForm, setReviewForm] = useState({ bookingId: null, rating: 5, comment: '' });

  const loadBookings = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/api/bookings/my?filter=${tab}`);
      setBookings(res.bookings || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBookings();
  }, [tab]);

  const handlePreviewCancel = async (bookingId) => {
    setError('');
    try {
      const preview = await apiRequest(`/api/bookings/${bookingId}/cancel-preview`);
      setCancelPreview(preview);
      setCancelReason('');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelPreview) return;
    try {
      const res = await apiRequest(`/api/bookings/${cancelPreview.bookingId}/cancel`, {
        method: 'POST',
        body: { reason: cancelReason },
      });
      setNotice(
        `${res.message} (${t('bookings.refundEstimate')}: ${formatSantimToETB(res.refundAmount)})`
      );
      setCancelPreview(null);
      loadBookings();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/reviews', {
        method: 'POST',
        body: {
          bookingId: reviewForm.bookingId,
          rating: Number(reviewForm.rating),
          comment: reviewForm.comment,
        },
      });
      setNotice('Review submitted. Thank you!');
      setReviewForm({ bookingId: null, rating: 5, comment: '' });
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>{t('bookings.title')}</h1>

      <div className="tabs">
        <button
          type="button"
          className={`tab-btn ${tab === 'upcoming' ? 'active' : ''}`}
          onClick={() => setTab('upcoming')}
        >
          {t('bookings.upcoming')}
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'past' ? 'active' : ''}`}
          onClick={() => setTab('past')}
        >
          {t('bookings.past')}
        </button>
      </div>

      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      {cancelPreview && (
        <div className="card stack" style={{ borderColor: 'var(--danger)' }}>
          <strong>
            {t('bookings.confirmCancel')} — {cancelPreview.reference}
          </strong>
          <div>
            {t('bookings.refundEstimate')}:{' '}
            <strong>
              {formatSantimToETB(cancelPreview.refundAmount)} ({cancelPreview.refundPercent}%)
            </strong>
          </div>
          <div className="field">
            <label htmlFor="cancel-reason">{t('bookings.cancelReason')}</label>
            <input
              id="cancel-reason"
              className="input"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </div>
          <div className="row">
            <button type="button" className="btn btn-danger btn-sm" onClick={handleConfirmCancel}>
              {t('bookings.confirmCancel')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCancelPreview(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {reviewForm.bookingId && (
        <form className="card stack" onSubmit={handleSubmitReview}>
          <strong>{t('bookings.leaveReview')}</strong>
          <div className="form-grid form-grid-2">
            <div className="field">
              <label htmlFor="review-rating">{t('bookings.ratingLabel')}</label>
              <select
                id="review-rating"
                className="select"
                value={reviewForm.rating}
                onChange={(e) => setReviewForm((prev) => ({ ...prev, rating: Number(e.target.value) }))}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="review-comment">{t('bookings.commentLabel')}</label>
              <input
                id="review-comment"
                className="input"
                value={reviewForm.comment}
                onChange={(e) => setReviewForm((prev) => ({ ...prev, comment: e.target.value }))}
              />
            </div>
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary btn-sm">
              {t('bookings.submitReview')}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setReviewForm({ bookingId: null, rating: 5, comment: '' })}
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="card">{t('common.loading')}</div>
      ) : bookings.length === 0 ? (
        <div className="card muted">{t('bookings.empty')}</div>
      ) : (
        bookings.map((b) => (
          <article key={b._id} className="card row-between">
            <div className="stack" style={{ gap: '0.25rem' }}>
              <div className="row">
                <strong>{b.reference}</strong>
                <span className="badge badge-neutral">{b.status}</span>
                <span className="muted">{b.tenantId?.name}</span>
              </div>
              {b.schedule && (
                <div>
                  {b.schedule.originCity} → {b.schedule.destinationCity} •{' '}
                  {formatAddisDateTime(b.schedule.departureAt, { language, useEthiopian })}
                </div>
              )}
              <div className="muted">
                {b.seatCount} {t('booking.seatLabel')}(s) • {formatSantimToETB(b.totalAmount)} ({b.paymentMethod})
              </div>
            </div>

            <div className="row">
              {b.status === 'CONFIRMED' && (
                <>
                  <Link to={`/tickets/${b._id}`} className="btn btn-primary btn-sm">
                    {t('checkout.viewTickets')}
                  </Link>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setReviewForm({ bookingId: b._id, rating: 5, comment: '' })}
                  >
                    {t('bookings.leaveReview')}
                  </button>
                </>
              )}
              {['PENDING_PAYMENT', 'PENDING_CASH'].includes(b.status) && (
                <Link to={`/checkout/${b._id}`} className="btn btn-primary btn-sm">
                  {t('checkout.payNow')}
                </Link>
              )}
              {['PENDING_PAYMENT', 'PENDING_CASH', 'CONFIRMED'].includes(b.status) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handlePreviewCancel(b._id)}
                >
                  {t('bookings.cancelPreview')}
                </button>
              )}
            </div>
          </article>
        ))
      )}
    </div>
  );
}
