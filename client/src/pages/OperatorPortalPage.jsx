import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../utils/api';
import { formatAddisDateTime, formatSantimToETB, todayAddisInputValue } from '../utils/format';

export default function OperatorPortalPage() {
  const { t, language, useEthiopian } = useI18n();
  const { user } = useAuth();
  const [slug, setSlug] = useState(() => localStorage.getItem('guzo_operator_slug') || 'selam-bus');
  const [tab, setTab] = useState(user?.role === 'STAFF' ? 'ops' : 'overview');

  const [dashboard, setDashboard] = useState(null);
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [staff, setStaff] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [manifest, setManifest] = useState(null);
  const [cashRecon, setCashRecon] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Forms
  const [busForm, setBusForm] = useState({ plateNumber: '', busType: 'STANDARD', totalSeats: 45, facilities: 'AC, WiFi' });
  const [routeForm, setRouteForm] = useState({ originCity: 'Addis Ababa', destinationCity: 'Hawassa', durationMinutes: 240, basePriceEtb: 450 });
  const [schForm, setSchForm] = useState({ busId: '', routeId: '', departureAt: '' });
  const [staffForm, setStaffForm] = useState({ fullName: '', phone: '', password: '' });
  const [scanForm, setScanForm] = useState({ scheduleId: '', ticketCode: '' });
  const [counterForm, setCounterForm] = useState({ scheduleId: '', seatNumber: 1, passengerName: '' });

  const base = `/api/t/${slug.trim().toLowerCase()}`;

  const loadWorkspace = async () => {
    if (!slug.trim()) return;
    localStorage.setItem('guzo_operator_slug', slug.trim().toLowerCase());
    setError('');
    try {
      const [busRes, routeRes, schRes] = await Promise.all([
        apiRequest(`${base}/buses`),
        apiRequest(`${base}/routes`),
        apiRequest(`${base}/schedules`),
      ]);
      setBuses(busRes.buses || []);
      setRoutes(routeRes.routes || []);
      setSchedules(schRes.schedules || []);

      if (user?.role === 'TENANT_ADMIN') {
        const [dashRes, staffRes, payRes] = await Promise.all([
          apiRequest(`${base}/reports/dashboard`),
          apiRequest(`${base}/staff`),
          apiRequest(`${base}/payouts`),
        ]);
        setDashboard(dashRes);
        setStaff(staffRes.staff || []);
        setPayouts(payRes.payouts || []);
      }

      const reconRes = await apiRequest(`${base}/ops/cash-reconciliation?date=${todayAddisInputValue(0)}`);
      setCashRecon(reconRes);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadWorkspace();
  }, [slug]);

  const handleCreateBus = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`${base}/buses`, {
        method: 'POST',
        body: {
          plateNumber: busForm.plateNumber,
          busType: busForm.busType,
          totalSeats: Number(busForm.totalSeats),
          facilities: busForm.facilities.split(',').map((s) => s.trim()).filter(Boolean),
        },
      });
      setNotice('Bus added');
      setBusForm({ plateNumber: '', busType: 'STANDARD', totalSeats: 45, facilities: 'AC, WiFi' });
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateRoute = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`${base}/routes`, {
        method: 'POST',
        body: {
          origin: { city: routeForm.originCity },
          destination: { city: routeForm.destinationCity },
          durationMinutes: Number(routeForm.durationMinutes),
          basePrice: Math.round(Number(routeForm.basePriceEtb) * 100),
        },
      });
      setNotice('Route created');
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateSchedule = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`${base}/schedules`, {
        method: 'POST',
        body: {
          busId: schForm.busId || buses[0]?._id,
          routeId: schForm.routeId || routes[0]?._id,
          departureAt: new Date(schForm.departureAt).toISOString(),
        },
      });
      setNotice('Schedule published');
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCounterSale = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest(`${base}/ops/counter-sale`, {
        method: 'POST',
        body: {
          scheduleId: counterForm.scheduleId || schedules[0]?._id,
          passengers: [
            {
              seatNumber: Number(counterForm.seatNumber),
              passengerName: counterForm.passengerName,
            },
          ],
        },
      });
      setNotice(`Sold counter ticket: ${res.tickets?.[0]?.code} (Ref: ${res.booking.reference})`);
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleBoardScan = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest(`${base}/ops/boarding/scan`, {
        method: 'POST',
        body: {
          scheduleId: scanForm.scheduleId || schedules[0]?._id,
          ticketCode: scanForm.ticketCode,
        },
      });
      setNotice(`Boarded: ${res.ticket.passengerName} (Seat #${res.ticket.seatNumber})`);
      setScanForm((prev) => ({ ...prev, ticketCode: '' }));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleLoadManifest = async (scheduleId) => {
    setError('');
    try {
      const res = await apiRequest(`${base}/ops/schedules/${scheduleId}/manifest`);
      setManifest(res);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`${base}/staff`, { method: 'POST', body: staffForm });
      setNotice('Staff account created');
      setStaffForm({ fullName: '', phone: '', password: '' });
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="stack">
      <div className="row-between">
        <h1 style={{ margin: 0 }}>{t('operator.title')}</h1>
        <div className="row">
          <label htmlFor="op-slug-select" className="muted">
            {t('operator.slugLabel')}:
          </label>
          <input
            id="op-slug-select"
            className="input"
            style={{ width: '180px' }}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadWorkspace}>
            {t('common.refresh')}
          </button>
        </div>
      </div>

      <div className="tabs">
        {['overview', 'fleet', 'routes', 'schedules', 'ops', 'staff'].map((key) => (
          <button
            key={key}
            type="button"
            className={`tab-btn ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            {t(`operator.tabs.${key}`)}
          </button>
        ))}
      </div>

      {notice && <div className="alert alert-success">{notice}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      {tab === 'overview' && dashboard && (
        <div className="stack">
          <div className="grid-3">
            <div className="card">
              <div className="muted">Gross Sales</div>
              <div className="kpi-value">{formatSantimToETB(dashboard.revenue.grossSalesSantim)}</div>
            </div>
            <div className="card">
              <div className="muted">Tickets Sold</div>
              <div className="kpi-value">{dashboard.ticketsSold}</div>
            </div>
            <div className="card">
              <div className="muted">Outstanding Settlement</div>
              <div className="kpi-value">
                {formatSantimToETB(dashboard.nextSettlement.outstandingBalanceSantim)}
              </div>
            </div>
          </div>

          <div className="card table-wrap">
            <h3 style={{ marginTop: 0 }}>Occupancy by Route</h3>
            <table>
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Trips</th>
                  <th>Sold / Capacity</th>
                  <th>Occupancy</th>
                </tr>
              </thead>
              <tbody>
                {(dashboard.occupancyByRoute || []).map((r, i) => (
                  <tr key={i}>
                    <td>{r.origin} → {r.destination}</td>
                    <td>{r.schedulesCount}</td>
                    <td>{r.soldSeats} / {r.totalSeats}</td>
                    <td>{r.occupancyPercent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'fleet' && (
        <div className="stack">
          <form className="card form-grid form-grid-4" onSubmit={handleCreateBus}>
            <div className="field">
              <label htmlFor="bus-plate">Plate Number</label>
              <input id="bus-plate" className="input" value={busForm.plateNumber} onChange={(e) => setBusForm({ ...busForm, plateNumber: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="bus-type">Type</label>
              <select id="bus-type" className="select" value={busForm.busType} onChange={(e) => setBusForm({ ...busForm, busType: e.target.value })}>
                <option value="STANDARD">STANDARD</option>
                <option value="VIP">VIP</option>
                <option value="MINIBUS">MINIBUS</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="bus-seats">Seats</label>
              <input id="bus-seats" type="number" className="input" value={busForm.totalSeats} onChange={(e) => setBusForm({ ...busForm, totalSeats: e.target.value })} required />
            </div>
            <button type="submit" className="btn btn-primary">{t('common.create')}</button>
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Plate</th>
                  <th>Type</th>
                  <th>Seats</th>
                  <th>Facilities</th>
                  <th>{t('common.status')}</th>
                </tr>
              </thead>
              <tbody>
                {buses.map((b) => (
                  <tr key={b._id}>
                    <td>{b.plateNumber}</td>
                    <td>{b.busType}</td>
                    <td>{b.totalSeats}</td>
                    <td>{(b.facilities || []).join(', ')}</td>
                    <td>{b.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'routes' && (
        <div className="stack">
          <form className="card form-grid form-grid-4" onSubmit={handleCreateRoute}>
            <div className="field">
              <label htmlFor="rt-orig">Origin City</label>
              <input id="rt-orig" className="input" value={routeForm.originCity} onChange={(e) => setRouteForm({ ...routeForm, originCity: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="rt-dest">Destination City</label>
              <input id="rt-dest" className="input" value={routeForm.destinationCity} onChange={(e) => setRouteForm({ ...routeForm, destinationCity: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="rt-price">Base Price (ETB)</label>
              <input id="rt-price" type="number" className="input" value={routeForm.basePriceEtb} onChange={(e) => setRouteForm({ ...routeForm, basePriceEtb: e.target.value })} required />
            </div>
            <button type="submit" className="btn btn-primary">{t('common.create')}</button>
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Origin</th>
                  <th>Destination</th>
                  <th>Duration</th>
                  <th>Base Price</th>
                  <th>{t('common.status')}</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((r) => (
                  <tr key={r._id}>
                    <td>{r.origin.city}</td>
                    <td>{r.destination.city}</td>
                    <td>{r.durationMinutes}m</td>
                    <td>{formatSantimToETB(r.basePrice)}</td>
                    <td>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'schedules' && (
        <div className="stack">
          <form className="card form-grid form-grid-4" onSubmit={handleCreateSchedule}>
            <div className="field">
              <label htmlFor="sch-bus">Bus</label>
              <select id="sch-bus" className="select" value={schForm.busId || buses[0]?._id || ''} onChange={(e) => setSchForm({ ...schForm, busId: e.target.value })}>
                {buses.map((b) => (
                  <option key={b._id} value={b._id}>{b.plateNumber} ({b.busType})</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sch-route">Route</label>
              <select id="sch-route" className="select" value={schForm.routeId || routes[0]?._id || ''} onChange={(e) => setSchForm({ ...schForm, routeId: e.target.value })}>
                {routes.map((r) => (
                  <option key={r._id} value={r._id}>{r.origin.city} → {r.destination.city}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sch-dep">Departure</label>
              <input id="sch-dep" type="datetime-local" className="input" value={schForm.departureAt} onChange={(e) => setSchForm({ ...schForm, departureAt: e.target.value })} required />
            </div>
            <button type="submit" className="btn btn-primary">{t('common.create')}</button>
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Route</th>
                  <th>Departure</th>
                  <th>Bus</th>
                  <th>Price</th>
                  <th>{t('common.status')}</th>
                  <th>Manifest</th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((s) => (
                  <tr key={s._id}>
                    <td>{s.originCity} → {s.destinationCity}</td>
                    <td>{formatAddisDateTime(s.departureAt, { language, useEthiopian })}</td>
                    <td>{s.bus?.plateNumber}</td>
                    <td>{formatSantimToETB(s.price)}</td>
                    <td>{s.status}</td>
                    <td>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleLoadManifest(s._id)}>
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'ops' && (
        <div className="stack">
          <div className="grid-2">
            <form className="card stack" onSubmit={handleCounterSale}>
              <h3 style={{ margin: 0 }}>Counter Cash Sale (OPS-01)</h3>
              <div className="field">
                <label htmlFor="cnt-sch">Schedule</label>
                <select id="cnt-sch" className="select" value={counterForm.scheduleId || schedules[0]?._id || ''} onChange={(e) => setCounterForm({ ...counterForm, scheduleId: e.target.value })}>
                  {schedules.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.originCity} → {s.destinationCity} ({formatAddisDateTime(s.departureAt, { language, useEthiopian })})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-grid form-grid-2">
                <div className="field">
                  <label htmlFor="cnt-seat">Seat #</label>
                  <input id="cnt-seat" type="number" className="input" value={counterForm.seatNumber} onChange={(e) => setCounterForm({ ...counterForm, seatNumber: e.target.value })} required />
                </div>
                <div className="field">
                  <label htmlFor="cnt-name">Passenger Name</label>
                  <input id="cnt-name" className="input" value={counterForm.passengerName} onChange={(e) => setCounterForm({ ...counterForm, passengerName: e.target.value })} required />
                </div>
              </div>
              <button type="submit" className="btn btn-primary">Issue Cash Ticket</button>
            </form>

            <form className="card stack" onSubmit={handleBoardScan}>
              <h3 style={{ margin: 0 }}>Boarding Ticket Scanner (OPS-02)</h3>
              <div className="field">
                <label htmlFor="scan-sch">Schedule</label>
                <select id="scan-sch" className="select" value={scanForm.scheduleId || schedules[0]?._id || ''} onChange={(e) => setScanForm({ ...scanForm, scheduleId: e.target.value })}>
                  {schedules.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.originCity} → {s.destinationCity} ({formatAddisDateTime(s.departureAt, { language, useEthiopian })})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="scan-code">Ticket Code (or QR JSON)</label>
                <input id="scan-code" className="input" placeholder="TK-XXXXX-XXXXX" value={scanForm.ticketCode} onChange={(e) => setScanForm({ ...scanForm, ticketCode: e.target.value })} required />
              </div>
              <button type="submit" className="btn btn-primary">Verify & Board</button>
            </form>
          </div>

          {cashRecon && (
            <div className="card">
              <strong>Today's Cash Collection ({cashRecon.date}):</strong>{' '}
              {formatSantimToETB(cashRecon.grandTotalSantim)} ({cashRecon.transactionCount} transactions)
            </div>
          )}

          {manifest && (
            <div className="card table-wrap">
              <h3 style={{ marginTop: 0 }}>
                Manifest: {manifest.schedule.origin} → {manifest.schedule.destination} ({manifest.passengerCount})
              </h3>
              <table>
                <thead>
                  <tr>
                    <th>Seat</th>
                    <th>Passenger</th>
                    <th>Code</th>
                    <th>Ref</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {manifest.manifest.map((m) => (
                    <tr key={m.ticketCode}>
                      <td>#{m.seatNumber}</td>
                      <td>{m.passengerName}</td>
                      <td>{m.ticketCode}</td>
                      <td>{m.bookingReference}</td>
                      <td>{m.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'staff' && (
        <div className="stack">
          <form className="card form-grid form-grid-4" onSubmit={handleCreateStaff}>
            <div className="field">
              <label htmlFor="stf-name">Full Name</label>
              <input id="stf-name" className="input" value={staffForm.fullName} onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="stf-phone">Phone</label>
              <input id="stf-phone" className="input" placeholder="+2519..." value={staffForm.phone} onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="stf-pw">Password</label>
              <input id="stf-pw" type="password" className="input" value={staffForm.password} onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })} required />
            </div>
            <button type="submit" className="btn btn-primary">{t('common.create')}</button>
          </form>

          <div className="card table-wrap">
            <h3 style={{ marginTop: 0 }}>Staff & Payout Statements</h3>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>{t('common.status')}</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((s) => (
                  <tr key={s.id}>
                    <td>{s.fullName}</td>
                    <td>{s.phone}</td>
                    <td>{s.isActive ? 'ACTIVE' : 'INACTIVE'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card table-wrap">
            <h3 style={{ marginTop: 0 }}>Weekly Payout Statements</h3>
            <table>
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Gross</th>
                  <th>Commission</th>
                  <th>Refunds</th>
                  <th>Net Payable</th>
                  <th>{t('common.status')}</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p._id}>
                    <td>{String(p.periodStart).slice(0, 10)} → {String(p.periodEnd).slice(0, 10)}</td>
                    <td>{formatSantimToETB(p.grossSales)}</td>
                    <td>{formatSantimToETB(p.commission)}</td>
                    <td>{formatSantimToETB(p.refunds)}</td>
                    <td>{formatSantimToETB(p.netPayable)}</td>
                    <td>{p.status}</td>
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
