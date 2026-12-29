import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { useAuth } from '../context/AuthContext';

export default function Layout({ children }) {
  const { t, toggleLanguage, useEthiopian, toggleEthiopian } = useI18n();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const isOperator = user && ['TENANT_ADMIN', 'STAFF'].includes(user.role);
  const isSuperAdmin = user && user.role === 'SUPER_ADMIN';

  return (
    <div>
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" className="brand" aria-label={t('brand')}>
            <img src="/icon.svg" alt="" width="28" height="28" />
            <span>{t('brand')}</span>
          </Link>

          <nav className="nav-links" aria-label="Main navigation">
            <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              {t('nav.search')}
            </NavLink>
            <NavLink to="/lookup" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              {t('nav.lookup')}
            </NavLink>
            <NavLink to="/offline-tickets" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              {t('nav.offlineTickets')}
            </NavLink>
            {user && (
              <NavLink to="/my-bookings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                {t('nav.myBookings')}
              </NavLink>
            )}
            {isOperator && (
              <NavLink to="/operator" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                {t('nav.operatorPortal')}
              </NavLink>
            )}
            {isSuperAdmin && (
              <NavLink to="/admin" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                {t('nav.adminConsole')}
              </NavLink>
            )}
            {!user && (
              <NavLink to="/operator/register" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                {t('nav.becomeOperator')}
              </NavLink>
            )}
          </nav>

          <div className="controls-bar">
            {installPrompt && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleInstall}>
                {t('controls.installPwa')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={toggleEthiopian}
              aria-pressed={useEthiopian}
            >
              {useEthiopian ? t('controls.ethCalendarOn') : t('controls.ethCalendarOff')}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={toggleLanguage}>
              {t('controls.language')}
            </button>
            {user ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={handleLogout}>
                {t('nav.logout')} ({user.fullName.split(' ')[0]})
              </button>
            ) : (
              <>
                <Link to="/login" className="btn btn-secondary btn-sm">
                  {t('nav.login')}
                </Link>
                <Link to="/register" className="btn btn-primary btn-sm">
                  {t('nav.register')}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="container main-content">{children}</main>

      <footer className="footer">
        <div className="container row-between">
          <span>
            {t('brand')} — {t('tagline')}
          </span>
          <span>ETB (Santim) • Africa/Addis_Ababa (UTC+3)</span>
        </div>
      </footer>
    </div>
  );
}
