import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useI18n } from '../i18n/I18nContext';
import { formatAddisDateTime } from '../utils/format';

export default function QrTicketCard({ ticket, onDownloadPdf, onResend, onRemoveOffline }) {
  const { t, language, useEthiopian } = useI18n();
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    let active = true;
    const payload = ticket.qrPayload || ticket.code;
    if (payload) {
      QRCode.toDataURL(payload, { width: 180, margin: 1 })
        .then((url) => {
          if (active) setQrDataUrl(url);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [ticket.qrPayload, ticket.code]);

  const statusClass =
    ticket.status === 'VALID'
      ? 'badge-success'
      : ticket.status === 'BOARDED'
        ? 'badge-warning'
        : 'badge-danger';

  return (
    <article className="card stack">
      <div className="row-between">
        <div>
          <h3 style={{ margin: 0 }}>{ticket.operator?.name || 'Operator'}</h3>
          <div className="muted">
            {t('ticket.code')}: <strong>{ticket.code}</strong>
          </div>
        </div>
        <span className={`badge ${statusClass}`}>{ticket.status}</span>
      </div>

      <div className="row" style={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div className="stack" style={{ gap: '0.35rem', flex: '1 1 240px' }}>
          <div>
            <strong>{t('ticket.route')}:</strong> {ticket.route?.origin} → {ticket.route?.destination}
          </div>
          <div>
            <strong>{t('ticket.boarding')}:</strong> {ticket.boardingPoint || 'Main Terminal'}
          </div>
          <div>
            <strong>{t('ticket.departure')}:</strong>{' '}
            {formatAddisDateTime(ticket.departureAt, { language, useEthiopian })}
          </div>
          <div>
            <strong>{t('ticket.passenger')}:</strong> {ticket.passengerName}
          </div>
          <div>
            <strong>{t('ticket.seat')}:</strong> #{ticket.seatNumber} •{' '}
            <strong>{t('ticket.busPlate')}:</strong> {ticket.busPlate || '—'}
          </div>
          <div>
            <strong>{t('checkout.reference')}:</strong> {ticket.bookingReference} •{' '}
            <strong>{t('ticket.fare')}:</strong> {ticket.priceFormatted}
          </div>
        </div>

        <div style={{ textAlign: 'center' }}>
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code for ticket ${ticket.code}`}
              width="160"
              height="160"
              style={{ border: '1px solid var(--border)', borderRadius: '8px', background: '#fff' }}
            />
          ) : (
            <div className="muted">{ticket.code}</div>
          )}
        </div>
      </div>

      <div className="row">
        {onDownloadPdf && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onDownloadPdf(ticket)}>
            {t('ticket.downloadPdf')}
          </button>
        )}
        {onResend && (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onResend(ticket, 'SMS')}>
              {t('ticket.resendSms')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onResend(ticket, 'EMAIL')}>
              {t('ticket.resendEmail')}
            </button>
          </>
        )}
        {onRemoveOffline && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onRemoveOffline(ticket.code)}>
            {t('ticket.removeOffline')}
          </button>
        )}
      </div>
    </article>
  );
}
