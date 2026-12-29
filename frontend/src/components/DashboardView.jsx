import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import DepartmentSummary from './DepartmentSummary.jsx';
import { useRealtimeSync } from '../useRealtimeSync.js';

const STATUS_BADGE = {
  Registered: 'badge-info',
  Triage: 'badge-warning',
  'Waiting Doctor': 'badge-warning',
  'In Consultation': 'badge-info',
  Completed: 'badge-success',
};

export default function DashboardView({ user, currency, notify, goTo }) {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState(null);

  async function loadDashboard() {
    try {
      setData(await apiFetch('/api/dashboard'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  useRealtimeSync(loadDashboard);

  async function handleQuickSearch(e) {
    e.preventDefault();
    if (!search.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      setSearchResults(await apiFetch(`/api/patients?q=${encodeURIComponent(search.trim())}`));
    } catch (err) {
      notify(err.message);
    }
  }

  function nav(tab) {
    if (goTo) goTo(tab);
  }

  function routeForVisit(status) {
    if ((status === 'Registered' || status === 'Triage') && hasPerm(user, 'nursing.view')) return 'nursing';
    if ((status === 'Waiting Doctor' || status === 'In Consultation') && hasPerm(user, 'consultation.view')) return 'consultation';
    return 'registration';
  }

  if (!data) return <div className="card">Loading...</div>;
  const { stats, active_queue: queue, recent_activities: logs } = data;

  const ordersTarget = stats.pending_labs !== null && hasPerm(user, 'lab.view')
    ? 'laboratory'
    : stats.pending_radiology !== null && hasPerm(user, 'radiology.view')
      ? 'radiology'
      : 'pharmacy';

  const visibleStatCount = [
    stats.total_patients,
    stats.today_visits,
    stats.waiting_triage,
    stats.waiting_doctor,
    (stats.pending_labs !== null || stats.pending_radiology !== null || stats.pending_rx !== null) ? 1 : null,
    stats.today_revenue,
    stats.unpaid_balance,
  ].filter((v) => v !== null).length;

  const showQueue = hasPerm(user, 'visits.create', 'nursing.view', 'consultation.view', 'audit.view');
  const showAudit = hasPerm(user, 'audit.view');

  const deptStaff = hasPerm(user, 'lab.process', 'radiology.process', 'pharmacy.dispense');

  return (
    <>
      {deptStaff && <DepartmentSummary user={user} goTo={goTo} />}
      <div className={`stats-grid ${visibleStatCount <= 2 ? 'stats-grid-few' : ''}`}>
        {stats.total_patients !== null && (
          <button type="button" className="stat-card stat-card-link" onClick={() => nav('registration')}>
            <div className="stat-label">Registered Patients</div>
            <div className="stat-value">{stats.total_patients}</div>
          </button>
        )}
        {stats.today_visits !== null && (
          <button type="button" className="stat-card stat-card-link" onClick={() => nav('registration')}>
            <div className="stat-label">Visits Today</div>
            <div className="stat-value">{stats.today_visits}</div>
          </button>
        )}
        {stats.waiting_triage !== null && (
          <button type="button" className="stat-card stat-card-link" onClick={() => nav('nursing')}>
            <div className="stat-label">Awaiting Triage</div>
            <div className="stat-value">{stats.waiting_triage}</div>
          </button>
        )}
        {stats.waiting_doctor !== null && (
          <button type="button" className="stat-card stat-card-link" onClick={() => nav('consultation')}>
            <div className="stat-label">Waiting Doctor</div>
            <div className="stat-value">{stats.waiting_doctor}</div>
          </button>
        )}
        {(stats.pending_labs !== null || stats.pending_radiology !== null || stats.pending_rx !== null) && (
          <button type="button" className="stat-card stat-card-link" onClick={() => nav(ordersTarget)}>
            <div className="stat-label">Pending Orders</div>
            <div className="stat-value" style={{ fontSize: 17 }}>
              {stats.pending_labs !== null ? `${stats.pending_labs} Lab ` : ''}
              {stats.pending_radiology !== null ? `${stats.pending_radiology} Rad ` : ''}
              {stats.pending_rx !== null ? `${stats.pending_rx} Rx` : ''}
            </div>
          </button>
        )}
        {stats.today_revenue !== null && (
          <button
            type="button"
            className="stat-card stat-card-link"
            onClick={() => nav(hasPerm(user, 'billing.view') ? 'billing' : 'reports')}
          >
            <div className="stat-label">Today&apos;s Revenue ({currency})</div>
            <div className="stat-value" style={{ fontSize: 20, color: 'var(--success)' }}>
              {Number(stats.today_revenue).toLocaleString()}
            </div>
          </button>
        )}
        {stats.unpaid_balance !== null && (
          <button
            type="button"
            className="stat-card stat-card-link"
            onClick={() => nav(hasPerm(user, 'billing.view') ? 'billing' : 'reports')}
          >
            <div className="stat-label">Outstanding Balance ({currency})</div>
            <div className="stat-value" style={{ fontSize: 20, color: 'var(--warning)' }}>
              {Number(stats.unpaid_balance).toLocaleString()}
            </div>
          </button>
        )}
      </div>

      {hasPerm(user, 'patients.view') && (
        <div className="card">
          <div className="card-header">
            <h3>Patient Lookup</h3>
            <form className="toolbar" onSubmit={handleQuickSearch}>
              <input
                className="input input-inline"
                placeholder="MRN, Name, Phone, or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button className="btn btn-primary" type="submit">Search</button>
              {searchResults && (
                <button className="btn btn-secondary" type="button" onClick={() => { setSearch(''); setSearchResults(null); }}>
                  Clear
                </button>
              )}
            </form>
          </div>

          {searchResults && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>MRN</th>
                    <th>Patient Name</th>
                    <th>Gender / DOB</th>
                    <th>Phone</th>
                    <th>Category</th>
                  </tr>
                </thead>
                <tbody>
                  {searchResults.length === 0 ? (
                    <tr><td colSpan="5" style={{ color: 'var(--muted)' }}>No matching patient found.</td></tr>
                  ) : (
                    searchResults.map((p) => (
                      <tr key={p.id} className="row-link" onClick={() => nav('registration')}>
                        <td><strong>{p.mrn}</strong></td>
                        <td><strong>{p.full_name}</strong></td>
                        <td>{p.gender} {p.dob ? `(${p.dob})` : ''}</td>
                        <td>{p.phone || '-'}</td>
                        <td><span className="badge badge-info">{p.payment_category}</span></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className={showQueue && showAudit ? 'form-grid' : ''}>
        {showQueue && (
          <div className="card">
            <div className="card-header">
              <h3>Active Queue</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => nav('registration')}>View All</button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Visit #</th><th>Patient</th><th>Department</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {queue.length === 0 ? (
                    <tr><td colSpan="4" style={{ color: 'var(--muted)' }}>No active visits.</td></tr>
                  ) : (
                    queue.map((e) => (
                      <tr key={e.id} className="row-link" onClick={() => nav(routeForVisit(e.status))}>
                        <td><strong>{e.visit_no}</strong></td>
                        <td>{e.patient_name} <div style={{ fontSize: 11, color: 'var(--muted)' }}>{e.mrn}</div></td>
                        <td>{e.department}</td>
                        <td><span className={`badge ${STATUS_BADGE[e.status] || 'badge-muted'}`}>{e.status}</span></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {showAudit && (
          <div className="card">
            <div className="card-header">
              <h3>Recent Activity</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => nav('audit')}>Audit Trail</button>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Action</th><th>User</th></tr></thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} className="row-link" onClick={() => nav('audit')}>
                      <td style={{ fontSize: 11, color: 'var(--muted)', whiteSpace: 'nowrap' }}>{l.created_at}</td>
                      <td>
                        <strong>{l.action}</strong>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{l.details}</div>
                      </td>
                      <td>{l.username}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
