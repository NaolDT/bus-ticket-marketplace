import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { apiRequest } from '../utils/api';
import { formatSantimToETB, todayAddisInputValue } from '../utils/format';

export default function SuperAdminPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState('overview');
  const [dashboard, setDashboard] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [cities, setCities] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [recon, setRecon] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [users, setUsers] = useState([]);
  const [settings, setSettings] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [cityForm, setCityForm] = useState({ en: '', am: '', region: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [dash, ten, cty, pay, rec, bkg, usr, setRes, logs] = await Promise.all([
        apiRequest('/api/admin/reports/dashboard'),
        apiRequest('/api/tenants'),
        apiRequest('/api/master/cities', { auth: false }),
        apiRequest('/api/payments/payouts'),
        apiRequest('/api/payments/reconciliation'),
        apiRequest('/api/admin/bookings'),
        apiRequest('/api/admin/users'),
        apiRequest('/api/admin/settings'),
        apiRequest('/api/admin/audit-logs'),
      ]);
      setDashboard(dash);
      setTenants(ten.tenants || []);
      setCities(cty.cities || []);
      setPayouts(pay.payouts || []);
      setRecon(rec);
      setBookings(bkg.bookings || []);
      setUsers(usr.users || []);
      setSettings(setRes.settings);
      setAuditLogs(logs.logs || []);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const tenantAction = async (id, action, body = undefined) => {
    setError('');
    try {
      await apiRequest(`/api/tenants/${id}/${action}`, { method: 'PATCH', body });
      setNotice(`Tenant ${action} succeeded`);
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddCity = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/master/cities', {
        method: 'POST',
        body: { name: { en: cityForm.en, am: cityForm.am }, region: cityForm.region },
      });
      setCityForm({ en: '', am: '', region: '' });
      setNotice('City created');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!settings) return;
    setError('');
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: {
          defaultCommissionRate: Number(settings.defaultCommissionRate),
          holdMinutes: Number(settings.holdMinutes),
          maxSeatsPerBooking: Number(settings.maxSeatsPerBooking),
        },
      });
      setNotice('Settings updated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleGeneratePayout = async (tenantId) => {
    setError('');
    try {
      await apiRequest('/api/payments/payouts/generate', {
        method: 'POST',
        body: {
          tenantId,
          startDate: todayAddisInputValue(-7),
          endDate: todayAddisInputValue(0),
        },
      });
      setNotice('Payout statement generated');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="stack">
      <div className="row-between">
        <h1 style={{ margin: 0 }}>{t('admin.title')}</h1>
        <button type="button" className="btn btn-secondary btn-sm" onClick={loadAll}>
          {t('common.refresh')}
        </button>
      </div>

      <div className="tabs">
        {['overview', 'tenants', 'master', 'payouts', 'bookingsUsers', 'governance'].map((k) => (
          <button key={k} type="button" className={`tab-btn ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>
            {t(`admin.tabs.${k}`)}
          </button>
        ))}
      </div>

      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      {tab === 'overview' && dashboard && (
        <div className="grid-3">
          <div className="card">
            <div className="muted">Gross Sales (30d)</div>
            <div className="kpi-value">{formatSantimToETB(dashboard.grossSalesSantim)}</div>
          </div>
          <div className="card">
            <div className="muted">Commission Revenue</div>
            <div className="kpi-value">{formatSantimToETB(dashboard.commissionRevenueSantim)}</div>
          </div>
          <div className="card">
            <div className="muted">Active Operators</div>
            <div className="kpi-value">{dashboard.activeTenantsCount}</div>
          </div>
        </div>
      )}

      {tab === 'tenants' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Slug</th>
                <th>Commission</th>
                <th>{t('common.status')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {tenants.map((ten) => (
                <tr key={ten._id}>
                  <td>{ten.name}</td>
                  <td>{ten.slug}</td>
                  <td>{ten.commissionRate}%</td>
                  <td>{ten.status}</td>
                  <td className="row">
                    {ten.status !== 'ACTIVE' && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => tenantAction(ten._id, 'approve')}>
                        Approve
                      </button>
                    )}
                    {ten.status === 'PENDING' && (
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => tenantAction(ten._id, 'reject', { reason: 'Incomplete documents' })}>
                        Reject
                      </button>
                    )}
                    {ten.status === 'ACTIVE' && (
                      <>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => tenantAction(ten._id, 'suspend', { reason: 'Suspended by admin' })}>
                          Suspend
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleGeneratePayout(ten._id)}>
                          Gen Payout
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'master' && (
        <div className="stack">
          <form className="card form-grid form-grid-4" onSubmit={handleAddCity}>
            <div className="field">
              <label htmlFor="city-en">City (English)</label>
              <input id="city-en" className="input" value={cityForm.en} onChange={(e) => setCityForm({ ...cityForm, en: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="city-am">City (Amharic)</label>
              <input id="city-am" className="input" value={cityForm.am} onChange={(e) => setCityForm({ ...cityForm, am: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="city-reg">Region</label>
              <input id="city-reg" className="input" value={cityForm.region} onChange={(e) => setCityForm({ ...cityForm, region: e.target.value })} required />
            </div>
            <button type="submit" className="btn btn-primary">{t('common.create')}</button>
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>English</th>
                  <th>Amharic</th>
                  <th>Region</th>
                </tr>
              </thead>
              <tbody>
                {cities.map((c) => (
                  <tr key={c._id}>
                    <td>{c.name.en}</td>
                    <td>{c.name.am}</td>
                    <td>{c.region}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'payouts' && (
        <div className="stack">
          {recon && (
            <div className={`alert ${recon.reconciled ? 'alert-success' : 'alert-error'}`}>
              Provider Net: {formatSantimToETB(recon.provider.netCollected)} | Ledger Net:{' '}
              {formatSantimToETB(recon.ledger.netSales)} | Discrepancy: {recon.discrepancySantim} santim
            </div>
          )}
          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Operator</th>
                  <th>Net Payable</th>
                  <th>{t('common.status')}</th>
                  <th>Bank Ref</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p._id}>
                    <td>{p.tenantId?.name || p.tenantId}</td>
                    <td>{formatSantimToETB(p.netPayable)}</td>
                    <td>{p.status}</td>
                    <td>{p.bankReference || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'bookingsUsers' && (
        <div className="stack">
          <div className="card table-wrap">
            <h3 style={{ marginTop: 0 }}>Recent Bookings</h3>
            <table>
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Passenger</th>
                  <th>Amount</th>
                  <th>{t('common.status')}</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b._id}>
                    <td>{b.reference}</td>
                    <td>{b.user?.fullName}</td>
                    <td>{formatSantimToETB(b.totalAmount)}</td>
                    <td>{b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card table-wrap">
            <h3 style={{ marginTop: 0 }}>Users</h3>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Role</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u._id}>
                    <td>{u.fullName}</td>
                    <td>{u.phone}</td>
                    <td>{u.role}</td>
                    <td>{u.isActive ? 'YES' : 'NO'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'governance' && (
        <div className="stack">
          {settings && (
            <form className="card form-grid form-grid-4" onSubmit={handleSaveSettings}>
              <div className="field">
                <label htmlFor="set-comm">Default Commission (%)</label>
                <input id="set-comm" type="number" className="input" value={settings.defaultCommissionRate} onChange={(e) => setSettings({ ...settings, defaultCommissionRate: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="set-hold">Hold Minutes</label>
                <input id="set-hold" type="number" className="input" value={settings.holdMinutes} onChange={(e) => setSettings({ ...settings, holdMinutes: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="set-max">Max Seats/Booking</label>
                <input id="set-max" type="number" className="input" value={settings.maxSeatsPerBooking} onChange={(e) => setSettings({ ...settings, maxSeatsPerBooking: e.target.value })} />
              </div>
              <button type="submit" className="btn btn-primary">{t('common.save')}</button>
            </form>
          )}

          <div className="card table-wrap">
            <h3 style={{ marginTop: 0 }}>Audit Log</h3>
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Actor</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l._id}>
                    <td>{l.action}</td>
                    <td>{l.targetType} ({l.targetId})</td>
                    <td>{l.actorId?.fullName || l.actorRole}</td>
                    <td>{String(l.createdAt).slice(0, 19).replace('T', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
