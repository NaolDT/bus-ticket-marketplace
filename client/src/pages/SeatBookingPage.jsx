import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../utils/api';
import { formatAddisDateTime, formatSantimToETB } from '../utils/format';

export default function SeatBookingPage() {
  const { scheduleId } = useParams();
  const { t, language, useEthiopian } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [scheduleData, setScheduleData] = useState(null);
  const [viewMode, setViewMode] = useState('map');
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [boardingPoint, setBoardingPoint] = useState('');
  const [hold, setHold] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [passengerNames, setPassengerNames] = useState({});
  const [paymentMethod, setPaymentMethod] = useState('CHAPA');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadSeats = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/search/schedules/${scheduleId}/seats`, { auth: false });
      setScheduleData(data);
      if (data.boardingPoints?.length > 0 && !boardingPoint) {
        setBoardingPoint(data.boardingPoints[0].name);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSeats();
  }, [scheduleId]);

  useEffect(() => {
    if (!hold?.expiresAt) {
      setSecondsLeft(0);
      return undefined;
    }
    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((new Date(hold.expiresAt) - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [hold]);

  const toggleSeat = (seatNumber, status) => {
    if (status !== 'AVAILABLE' || hold) return;
    setSelectedSeats((prev) => {
      if (prev.includes(seatNumber)) {
        return prev.filter((s) => s !== seatNumber);
      }
      if (prev.length >= 6) return prev;
      return [...prev, seatNumber].sort((a, b) => a - b);
    });
  };

  const handleCreateHold = async () => {
    if (selectedSeats.length === 0) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest('/api/holds', {
        method: 'POST',
        body: { scheduleId, seats: selectedSeats, boardingPoint },
      });
      setHold(res);
      const initialNames = {};
      res.seats.forEach((seat, idx) => {
        initialNames[seat] = idx === 0 && user ? user.fullName : '';
      });
      setPassengerNames(initialNames);
    } catch (err) {
      setError(err.message);
      if (err.data?.availability) {
        setScheduleData((prev) => (prev ? { ...prev, ...err.data.availability } : prev));
        setSelectedSeats([]);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!hold) return;
    await apiRequest(`/api/holds/${hold.holdGroupId}`, { method: 'DELETE' }).catch(() => {});
    setHold(null);
    setSelectedSeats([]);
    loadSeats();
  };

  const handleCreateBooking = async (e) => {
    e.preventDefault();
    if (!hold) return;
    setSubmitting(true);
    setError('');
    try {
      const passengers = hold.seats.map((seat) => ({
        seatNumber: seat,
        passengerName: (passengerNames[seat] || '').trim(),
      }));

      const res = await apiRequest('/api/bookings', {
        method: 'POST',
        headers: { 'Idempotency-Key': `hold-${hold.holdGroupId}` },
        body: {
          holdGroupId: hold.holdGroupId,
          passengers,
          paymentMethod,
        },
      });
      navigate(`/checkout/${res.booking._id}`, { state: { booking: res.booking } });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const gridColumns = useMemo(() => {
    return scheduleData?.seatLayout?.columns || 4;
  }, [scheduleData]);

  if (loading) return <div className="card">{t('common.loading')}</div>;
  if (!scheduleData) return <div className="alert alert-error">{error || 'Schedule unavailable'}</div>;

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="stack">
      <div className="card row-between">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>{scheduleData.operator.name}</h1>
          <div className="muted">
            {formatAddisDateTime(scheduleData.departureAt, { language, useEthiopian })}
          </div>
        </div>
        <div style={{ fontWeight: 700, fontSize: '1.2rem', color: 'var(--primary)' }}>
          {formatSantimToETB(scheduleData.price)} / {t('booking.seatLabel')}
        </div>
      </div>

      {!user && (
        <div className="alert alert-info row-between">
          <span>{t('booking.loginRequired')}</span>
          <Link to="/login" className="btn btn-primary btn-sm">
            {t('nav.login')}
          </Link>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      <div className="grid-2">
        <section className="card stack">
          <div className="row-between">
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{t('booking.stepTitle')}</h2>
            <div className="row">
              <button
                type="button"
                className={`btn btn-sm ${viewMode === 'map' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setViewMode('map')}
              >
                {t('booking.visualMap')}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${viewMode === 'list' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setViewMode('list')}
              >
                {t('booking.numberedList')}
              </button>
            </div>
          </div>

          <div className="row muted">
            <span className="badge badge-neutral">{t('booking.available')}</span>
            <span className="badge badge-success">{t('booking.selected')}</span>
            <span className="badge badge-warning">{t('booking.held')}</span>
            <span className="badge badge-danger">{t('booking.sold')}</span>
            <span>({t('booking.maxSeatsNote')})</span>
          </div>

          {viewMode === 'map' ? (
            <div
              className="seat-map-grid"
              style={{ gridTemplateColumns: `repeat(${gridColumns}, minmax(48px, 1fr))` }}
            >
              {scheduleData.seats.map((seat) => {
                const isSel = selectedSeats.includes(seat.seatNumber);
                const cls =
                  seat.status === 'SOLD'
                    ? 'sold'
                    : seat.status === 'HELD'
                      ? 'held'
                      : isSel
                        ? 'selected'
                        : '';
                return (
                  <button
                    key={seat.seatNumber}
                    type="button"
                    className={`seat-btn ${cls}`}
                    disabled={seat.status !== 'AVAILABLE' || Boolean(hold)}
                    onClick={() => toggleSeat(seat.seatNumber, seat.status)}
                    aria-label={`${t('booking.seatLabel')} ${seat.seatNumber} ${seat.status}`}
                  >
                    {seat.seatNumber}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="row">
              {scheduleData.seats.map((seat) => {
                const isSel = selectedSeats.includes(seat.seatNumber);
                return (
                  <button
                    key={seat.seatNumber}
                    type="button"
                    className={`btn btn-sm ${isSel ? 'btn-primary' : 'btn-secondary'}`}
                    disabled={seat.status !== 'AVAILABLE' || Boolean(hold)}
                    onClick={() => toggleSeat(seat.seatNumber, seat.status)}
                  >
                    #{seat.seatNumber} ({seat.status})
                  </button>
                );
              })}
            </div>
          )}

          {scheduleData.boardingPoints?.length > 0 && (
            <div className="field">
              <label htmlFor="boarding-point">{t('booking.boardingPoint')}</label>
              <select
                id="boarding-point"
                className="select"
                value={boardingPoint}
                disabled={Boolean(hold)}
                onChange={(e) => setBoardingPoint(e.target.value)}
              >
                {scheduleData.boardingPoints.map((bp) => (
                  <option key={bp._id || bp.name} value={bp.name}>
                    {bp.name} (+{bp.timeOffsetMinutes}m)
                  </option>
                ))}
              </select>
            </div>
          )}

          {!hold ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!user || selectedSeats.length === 0 || submitting}
              onClick={handleCreateHold}
            >
              {t('booking.holdSeatsBtn')} ({selectedSeats.length})
            </button>
          ) : (
            <div className="alert alert-info row-between">
              <span>
                {t('booking.holdTimer')}: <strong>{mins}:{secs}</strong>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleReleaseHold}>
                {t('booking.releaseHold')}
              </button>
            </div>
          )}
        </section>

        <section className="card stack">
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{t('booking.passengerNames')}</h2>
          {!hold ? (
            <p className="muted">{t('booking.maxSeatsNote')}</p>
          ) : (
            <form className="stack" onSubmit={handleCreateBooking}>
              {hold.seats.map((seat) => (
                <div key={seat} className="field">
                  <label htmlFor={`passenger-${seat}`}>
                    {t('booking.seatLabel')} #{seat}
                  </label>
                  <input
                    id={`passenger-${seat}`}
                    className="input"
                    placeholder={t('booking.fullNamePlaceholder')}
                    value={passengerNames[seat] || ''}
                    onChange={(e) =>
                      setPassengerNames((prev) => ({ ...prev, [seat]: e.target.value }))
                    }
                    required
                  />
                </div>
              ))}

              <div className="field">
                <label htmlFor="payment-method">{t('booking.paymentMethod')}</label>
                <select
                  id="payment-method"
                  className="select"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  <option value="CHAPA">{t('booking.chapa')}</option>
                  <option value="TELEBIRR">{t('booking.telebirr')}</option>
                  <option value="CASH">{t('booking.cash')}</option>
                </select>
              </div>

              <div className="row-between">
                <strong>{t('checkout.totalPayable')}:</strong>
                <strong style={{ color: 'var(--primary)' }}>
                  {formatSantimToETB(hold.totalAmount)}
                </strong>
              </div>

              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {t('booking.continueCheckout')}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
