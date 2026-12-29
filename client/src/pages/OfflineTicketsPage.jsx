import { useState } from 'react';
import QrTicketCard from '../components/QrTicketCard';
import { useI18n } from '../i18n/I18nContext';
import { getOfflineTickets, removeOfflineTicket } from '../utils/offlineTickets';

export default function OfflineTicketsPage() {
  const { t } = useI18n();
  const [tickets, setTickets] = useState(() => getOfflineTickets());

  const handleRemove = (code) => {
    removeOfflineTicket(code);
    setTickets(getOfflineTickets());
  };

  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>{t('nav.offlineTickets')}</h1>
      {tickets.length === 0 ? (
        <div className="card muted">{t('ticket.offlineEmpty')}</div>
      ) : (
        tickets.map((ticket) => (
          <QrTicketCard key={ticket.code} ticket={ticket} onRemoveOffline={handleRemove} />
        ))
      )}
    </div>
  );
}
