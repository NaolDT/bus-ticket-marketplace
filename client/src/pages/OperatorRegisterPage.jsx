import { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';

export default function OperatorRegisterPage() {
  const { t } = useI18n();
  const [form, setForm] = useState({
    name: '',
    slug: '',
    contactPhone: '',
    contactEmail: '',
    licenseNumber: '',
    adminFullName: '',
    adminPhone: '',
    adminPassword: '',
  });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const setField = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/tenants/register', {
        method: 'POST',
        body: form,
        auth: false,
      });
      setMessage(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: '640px', margin: '0 auto' }}>
      <h1 style={{ margin: 0 }}>{t('operator.registerTitle')}</h1>
      {message && <div className="alert alert-success">{message}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <form className="form-grid form-grid-2" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="op-name">{t('operator.businessName')}</label>
          <input id="op-name" className="input" value={form.name} onChange={(e) => setField('name', e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="op-slug">{t('operator.slug')}</label>
          <input id="op-slug" className="input" placeholder="selam-bus" value={form.slug} onChange={(e) => setField('slug', e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="op-phone">{t('operator.contactPhone')}</label>
          <input id="op-phone" className="input" placeholder="+251911223344" value={form.contactPhone} onChange={(e) => setField('contactPhone', e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="op-email">{t('operator.contactEmail')}</label>
          <input id="op-email" type="email" className="input" value={form.contactEmail} onChange={(e) => setField('contactEmail', e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="op-lic">{t('operator.licenseNumber')}</label>
          <input id="op-lic" className="input" value={form.licenseNumber} onChange={(e) => setField('licenseNumber', e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="op-admin-name">{t('operator.adminName')}</label>
          <input id="op-admin-name" className="input" value={form.adminFullName} onChange={(e) => setField('adminFullName', e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="op-admin-phone">{t('operator.adminPhone')}</label>
          <input id="op-admin-phone" className="input" placeholder="+251911223345" value={form.adminPhone} onChange={(e) => setField('adminPhone', e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="op-admin-pw">{t('operator.adminPassword')}</label>
          <input id="op-admin-pw" type="password" className="input" value={form.adminPassword} onChange={(e) => setField('adminPassword', e.target.value)} required />
        </div>

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {t('operator.submitApp')}
        </button>
      </form>
    </div>
  );
}
