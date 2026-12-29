import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../utils/api';
import { isValidEthiopianPhone } from '../utils/format';

export default function AuthPage({ mode = 'login' }) {
  const { t, language } = useI18n();
  const { login, registerPassenger, refreshMe } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [verifyPending, setVerifyPending] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    if (!isValidEthiopianPhone(phone)) {
      setError(t('auth.invalidPhone'));
      return;
    }
    setLoading(true);
    try {
      const data = await login(phone.trim(), password);
      if (data.user.role === 'SUPER_ADMIN') navigate('/admin');
      else if (['TENANT_ADMIN', 'STAFF'].includes(data.user.role)) navigate('/operator');
      else navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    if (!isValidEthiopianPhone(phone)) {
      setError(t('auth.invalidPhone'));
      return;
    }
    if (password.length < 8) {
      setError(t('auth.passwordShort'));
      return;
    }
    setLoading(true);
    try {
      const data = await registerPassenger({
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        password,
        language,
      });
      setVerifyPending(true);
      if (data.devOtp) setDevOtpHint(data.devOtp);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/auth/verify-phone/confirm', {
        method: 'POST',
        body: { code: otpCode.trim() },
      });
      await refreshMe();
      navigate('/');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRequestReset = async () => {
    setError('');
    if (!isValidEthiopianPhone(phone)) {
      setError(t('auth.invalidPhone'));
      return;
    }
    try {
      const res = await apiRequest('/api/auth/password/reset-request', {
        method: 'POST',
        body: { phone: phone.trim() },
        auth: false,
      });
      setNotice(res.message);
      if (res.devOtp) setDevOtpHint(res.devOtp);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleConfirmReset = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest('/api/auth/password/reset-confirm', {
        method: 'POST',
        body: { phone: phone.trim(), code: resetCode.trim(), newPassword },
        auth: false,
      });
      setNotice(res.message);
      setResetMode(false);
    } catch (err) {
      setError(err.message);
    }
  };

  if (verifyPending) {
    return (
      <div className="card stack" style={{ maxWidth: '460px', margin: '0 auto' }}>
        <h1 style={{ margin: 0 }}>{t('auth.verifyPhoneTitle')}</h1>
        {devOtpHint && <div className="alert alert-info">Dev OTP: {devOtpHint}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        <form className="stack" onSubmit={handleVerifyOtp}>
          <div className="field">
            <label htmlFor="otp-code">{t('auth.otpCode')}</label>
            <input
              id="otp-code"
              className="input"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              required
            />
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary">
              {t('auth.verifyBtn')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/')}>
              Skip for now
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="card stack" style={{ maxWidth: '460px', margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>
        {resetMode
          ? t('auth.resetPassword')
          : mode === 'register'
            ? t('auth.registerTitle')
            : t('auth.loginTitle')}
      </h1>

      {notice && <div className="alert alert-success">{notice}</div>}
      {devOtpHint && <div className="alert alert-info">Dev OTP: {devOtpHint}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      {resetMode ? (
        <form className="stack" onSubmit={handleConfirmReset}>
          <div className="field">
            <label htmlFor="reset-phone">{t('auth.phone')}</label>
            <input
              id="reset-phone"
              className="input"
              placeholder="+251911223344"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleRequestReset}>
            {t('auth.sendResetOtp')}
          </button>
          <div className="field">
            <label htmlFor="reset-code">{t('auth.otpCode')}</label>
            <input
              id="reset-code"
              className="input"
              value={resetCode}
              onChange={(e) => setResetCode(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="reset-new-pw">{t('auth.newPassword')}</label>
            <input
              id="reset-new-pw"
              type="password"
              className="input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <div className="row">
            <button type="submit" className="btn btn-primary">
              {t('auth.confirmResetBtn')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setResetMode(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
      ) : mode === 'register' ? (
        <form className="stack" onSubmit={handleRegister}>
          <div className="field">
            <label htmlFor="reg-name">{t('auth.fullName')}</label>
            <input
              id="reg-name"
              className="input"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="reg-phone">{t('auth.phone')}</label>
            <input
              id="reg-phone"
              className="input"
              placeholder="+251911223344"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="reg-email">{t('auth.emailOptional')}</label>
            <input
              id="reg-email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="reg-pw">{t('auth.password')}</label>
            <input
              id="reg-pw"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {t('nav.register')}
          </button>
          <div className="muted">
            <Link to="/login">{t('nav.login')}</Link>
          </div>
        </form>
      ) : (
        <form className="stack" onSubmit={handleLogin}>
          <div className="field">
            <label htmlFor="login-phone">{t('auth.phone')}</label>
            <input
              id="login-phone"
              className="input"
              placeholder="+251911223344"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="login-pw">{t('auth.password')}</label>
            <input
              id="login-pw"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {t('nav.login')}
          </button>
          <div className="row-between muted">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setResetMode(true)}>
              {t('auth.resetPassword')}
            </button>
            <Link to="/register">{t('nav.register')}</Link>
          </div>
        </form>
      )}
    </div>
  );
}
