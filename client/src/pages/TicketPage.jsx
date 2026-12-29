import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import QrTicketCard from '../components/QrTicketCard';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';
import { saveOfflineTickets } from '../utils/offlineTickets';

export default function TicketPage() {
  const { bookingId } = useParams();
  const { t } = useI18n();
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest(`/api/tickets/booking/${bookingId}`)
      .then((res) => {
        const list = res.tickets || [];
        setTickets(list);
        saveOfflineTickets(list);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [bookingId]);

  const handleDownloadPdf = async (ticket) => {
    try {
      const response = await apiRequest(`/api/tickets/${ticket.id}/pdf`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${ticket.code}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleResend = async (ticket, channel) => {
    setNotice('');
    setError('');
    try {
      const res = await apiRequest(`/api/tickets/${ticket.id}/resend`, {
        method: 'POST',
        body: { channel },
      });
      setNotice(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <div className="card">{t('common.loading')}</div>;

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>{t('ticket.title')}</h1>
      {tickets.length > 0 && <div className="alert alert-success">{t('ticket.savedOffline')}</div>}
      {notice && <div className="alert alert-info">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="stack">
        {tickets.map((ticket) => (
          <QrTicketCard
            key={ticket.id}
            ticket={ticket}
            onDownloadPdf={handleDownloadPdf}
            onResend={handleResend}
          />
        ))}
      </div>
    </div>
  );
}
