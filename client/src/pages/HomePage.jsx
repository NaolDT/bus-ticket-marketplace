import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';
import { todayAddisInputValue } from '../utils/format';

export default function HomePage() {
  const { t, language } = useI18n();
  const navigate = useNavigate();

  const [cities, setCities] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [origin, setOrigin] = useState('Addis Ababa');
  const [destination, setDestination] = useState('Bahir Dar');
  const [date, setDate] = useState(() => todayAddisInputValue(1));

  useEffect(() => {
    apiRequest('/api/master/cities', { auth: false })
      .then((res) => setCities(res.cities || []))
      .catch(() => {});
    apiRequest('/api/announcements', { auth: false })
      .then((res) => setAnnouncements(res.announcements || []))
      .catch(() => {});
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    const params = new URLSearchParams({
      origin: origin.trim(),
      destination: destination.trim(),
      date,
    });
    navigate(`/search?${params.toString()}`);
  };

  return (
    <div className="stack">
      <section className="hero stack">
        <div>
          <h1>{t('home.title')}</h1>
          <p>{t('home.subtitle')}</p>
        </div>

        <form className="card form-grid form-grid-4" onSubmit={handleSubmit} style={{ color: 'var(--text)' }}>
          <div className="field">
            <label htmlFor="origin-input">{t('home.origin')}</label>
            <input
              id="origin-input"
              list="ethiopia-cities"
              className="input"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="destination-input">{t('home.destination')}</label>
            <input
              id="destination-input"
              list="ethiopia-cities"
              className="input"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="date-input">{t('home.date')}</label>
            <input
              id="date-input"
              type="date"
              className="input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary">
            {t('home.searchBtn')}
          </button>

          <datalist id="ethiopia-cities">
            {cities.map((c) => (
              <option key={c._id} value={c.name.en}>
                {language === 'am' ? c.name.am : c.name.en}
              </option>
            ))}
          </datalist>
        </form>

        <small style={{ color: '#ccfbf1' }}>{t('home.popularHint')}</small>
      </section>

      {announcements.length > 0 && (
        <section className="card stack">
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>{t('home.announcementsTitle')}</h2>
          {announcements.map((a) => (
            <div key={a._id} className="alert alert-info">
              <strong>{language === 'am' && a.title?.am ? a.title.am : a.title?.en}</strong>
              <div>{language === 'am' && a.body?.am ? a.body.am : a.body?.en}</div>
            </div>
          ))}
        </section>
      )}

      <section className="card row-between">
        <div>
          <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.1rem' }}>{t('home.operatorCtaTitle')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {t('home.operatorCtaDesc')}
          </p>
        </div>
        <Link to="/operator/register" className="btn btn-secondary">
          {t('nav.becomeOperator')}
        </Link>
      </section>
    </div>
  );
}
