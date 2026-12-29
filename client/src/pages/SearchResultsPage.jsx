import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';
import { formatAddisDateTime, formatDuration, formatSantimToETB } from '../utils/format';

export default function SearchResultsPage() {
  const { t, language, useEthiopian } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();

  const origin = searchParams.get('origin') || '';
  const destination = searchParams.get('destination') || '';
  const date = searchParams.get('date') || '';

  const [busType, setBusType] = useState(searchParams.get('busType') || '');
  const [departureWindow, setDepartureWindow] = useState(searchParams.get('departureWindow') || '');
  const [sortBy, setSortBy] = useState(searchParams.get('sortBy') || 'departure_asc');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!origin || !destination || !date) {
      setLoading(false);
      return;
    }

    const params = new URLSearchParams({ origin, destination, date, sortBy });
    if (busType) params.set('busType', busType);
    if (departureWindow) params.set('departureWindow', departureWindow);

    setLoading(true);
    setError('');
    apiRequest(`/api/search/schedules?${params.toString()}`, { auth: false })
      .then((res) => setResults(res.results || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [origin, destination, date, busType, departureWindow, sortBy]);

  const updateFilter = (key, val) => {
    const next = new URLSearchParams(searchParams);
    if (val) next.set(key, val);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem' }}>
            {t('search.title')}: {origin} → {destination}
          </h1>
          <div className="muted">{date}</div>
        </div>
        <Link to="/" className="btn btn-secondary btn-sm">
          {t('search.modifySearch')}
        </Link>
      </div>

      <section className="card form-grid form-grid-4">
        <div className="field">
          <label htmlFor="filter-bus-type">{t('search.busType')}</label>
          <select
            id="filter-bus-type"
            className="select"
            value={busType}
            onChange={(e) => {
              setBusType(e.target.value);
              updateFilter('busType', e.target.value);
            }}
          >
            <option value="">{t('search.allTypes')}</option>
            <option value="VIP">VIP</option>
            <option value="STANDARD">STANDARD</option>
            <option value="MINIBUS">MINIBUS</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="filter-window">{t('search.departureWindow')}</label>
          <select
            id="filter-window"
            className="select"
            value={departureWindow}
            onChange={(e) => {
              setDepartureWindow(e.target.value);
              updateFilter('departureWindow', e.target.value);
            }}
          >
            <option value="">{t('search.allWindows')}</option>
            <option value="MORNING">{t('search.morning')}</option>
            <option value="AFTERNOON">{t('search.afternoon')}</option>
            <option value="EVENING">{t('search.evening')}</option>
            <option value="NIGHT">{t('search.night')}</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="sort-by">{t('search.sortBy')}</label>
          <select
            id="sort-by"
            className="select"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              updateFilter('sortBy', e.target.value);
            }}
          >
            <option value="departure_asc">{t('search.sortDeparture')}</option>
            <option value="price_asc">{t('search.sortPriceAsc')}</option>
            <option value="price_desc">{t('search.sortPriceDesc')}</option>
            <option value="duration_asc">{t('search.sortDuration')}</option>
            <option value="rating_desc">{t('search.sortRating')}</option>
          </select>
        </div>
      </section>

      {error && <div className="alert alert-error">{error}</div>}
      {loading && <div className="card">{t('common.loading')}</div>}

      {!loading && results.length === 0 && !error && (
        <div className="card muted">{t('search.noResults')}</div>
      )}

      <div className="stack">
        {results.map((item) => (
          <article key={item.scheduleId} className="card row-between">
            <div className="stack" style={{ gap: '0.35rem' }}>
              <div className="row">
                <strong style={{ fontSize: '1.05rem' }}>{item.operator.name}</strong>
                <span className="badge badge-neutral">{item.busType}</span>
                {item.rating && (
                  <span className="badge badge-success">
                    ★ {item.rating.average} ({item.rating.count})
                  </span>
                )}
              </div>
              <div>
                <strong>{formatAddisDateTime(item.departureAt, { language, useEthiopian })}</strong> →{' '}
                {formatAddisDateTime(item.arrivalAt, { language, useEthiopian })} (
                {formatDuration(item.durationMinutes)})
              </div>
              <div className="muted">
                {item.origin.terminal || item.origin.city} →{' '}
                {item.destination.terminal || item.destination.city}
                {item.facilities?.length > 0 ? ` • ${item.facilities.join(', ')}` : ''}
              </div>
            </div>

            <div className="stack" style={{ gap: '0.4rem', alignItems: 'flex-end' }}>
              <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--primary)' }}>
                {formatSantimToETB(item.price)}
              </div>
              <div className="muted">
                {item.isSoldOut ? (
                  <span className="badge badge-danger">{t('search.soldOut')}</span>
                ) : (
                  `${item.seatsLeft} ${t('search.seatsLeft')}`
                )}
              </div>
              <Link
                to={`/schedules/${item.scheduleId}/book`}
                className={`btn btn-primary btn-sm ${item.isSoldOut ? 'disabled' : ''}`}
                aria-disabled={item.isSoldOut}
              >
                {t('search.selectSeats')}
              </Link>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
