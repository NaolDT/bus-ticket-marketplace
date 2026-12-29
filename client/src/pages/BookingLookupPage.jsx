import { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';
import { formatAddisDateTime, formatSantimToETB, isValidEthiopianPhone } from '../utils/format';

export default function BookingLookupPage() {
  const { t, language, useEthiopian } = useI18n();
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSearch = async (e) => {
    e.preventDefault();
    setError('');
    setResult(null);

    if (!isValidEthiopianPhone(phone)) {
      setError(t('auth.invalidPhone'));
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams({
        reference: reference.trim().toUpperCase(),
        phone: phone.trim(),
      });
      const data = await apiRequest(`/api/bookings/lookup?${params.toString()}`, { auth: false });
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="stack" style={{ maxWidth: '640px', margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>{t('bookings.lookupTitle')}</h1>

      <form className="card stack" onSubmit={handleSearch}>
        <div className="field">
          <label htmlFor="lookup-ref">{t('checkout.reference')}</label>
          <input
            id="lookup-ref"
            className="input"
            placeholder={t('bookings.referencePlaceholder')}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="lookup-phone">{t('auth.phone')}</label>
          <input
            id="lookup-phone"
            className="input"
            placeholder={t('bookings.phonePlaceholder')}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
        </div>

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {t('bookings.findBtn')}
        </button>
      </form>

      {error && <div className="alert alert-error">{error}</div>}

      {result?.booking && (
        <section className="card stack">
          <div className="row-between">
            <strong>{result.booking.reference}</strong>
            <span className="badge badge-neutral">{result.booking.status}</span>
          </div>
          {result.booking.schedule && (
            <div>
              {result.booking.schedule.originCity} → {result.booking.schedule.destinationCity} •{' '}
              {formatAddisDateTime(result.booking.schedule.departureAt, { language, useEthiopian })}
            </div>
          )}
          <div>
            <strong>{t('checkout.totalPayable')}:</strong> {formatSantimToETB(result.booking.totalAmount)}
          </div>
          {result.tickets?.length > 0 && (
            <div className="stack">
              {result.tickets.map((tk) => (
                <div key={tk._id} className="alert alert-info">
                  <strong>{tk.code}</strong> — {t('booking.seatLabel')} #{tk.seatNumber} — {tk.passengerName} ({tk.status})
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
