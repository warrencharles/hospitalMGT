import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';

export default function AuditTrailView({ currentUser, notify }) {
  const [tab, setTab] = useState('logs');
  const [logs, setLogs] = useState([]);
  const [findings, setFindings] = useState([]);
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState({ category: 'Financial', severity: 'Medium', finding: '' });
  const canRecordFinding = hasPerm(currentUser, 'audit.findings');

  async function loadData() {
    try {
      const [l, f] = await Promise.all([apiFetch('/api/audit-logs'), apiFetch('/api/audit-findings')]);
      setLogs(l);
      setFindings(f);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function submitFinding(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/audit-findings', { method: 'POST', body: JSON.stringify(form) });
      notify('Audit finding recorded');
      setForm({ category: 'Financial', severity: 'Medium', finding: '' });
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  const filtered = filter.trim()
    ? logs.filter((l) =>
        `${l.username} ${l.role} ${l.action} ${l.entity} ${l.details}`.toLowerCase().includes(filter.trim().toLowerCase())
      )
    : logs;

  return (
    <>
      <div className="tabs">
        <button className={`tab-btn ${tab === 'logs' ? 'active' : ''}`} onClick={() => setTab('logs')}>
          Immutable Audit Trail ({filtered.length})
        </button>
        <button className={`tab-btn ${tab === 'findings' ? 'active' : ''}`} onClick={() => setTab('findings')}>
          Audit Findings &amp; Observations ({findings.length})
        </button>
      </div>

      {tab === 'logs' && (
        <div className="card">
          <div className="card-header">
            <h3>System Audit Trail (Protected Read-Only)</h3>
            <div className="toolbar">
              <input
                className="input input-inline"
                placeholder="Filter by user, action, or detail..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <button className="btn btn-secondary" onClick={loadData}>Refresh</button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>User (Role)</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{l.created_at}</td>
                    <td><strong>{l.username}</strong> ({l.role})</td>
                    <td><span className="badge badge-info">{l.action}</span></td>
                    <td>{l.entity} {l.entity_id}</td>
                    <td>{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'findings' && (
        <div className="card">
          <div className="card-header"><h3>Audit Findings &amp; Compliance Observations</h3></div>
          {canRecordFinding && (
            <form onSubmit={submitFinding} className="form-grid" style={{ marginBottom: 16 }}>
              <div className="form-field">
                <label>Category</label>
                <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  <option value="Financial">Financial</option>
                  <option value="Clinical">Clinical</option>
                  <option value="Pharmacy">Pharmacy</option>
                  <option value="Security">Security &amp; Access</option>
                </select>
              </div>
              <div className="form-field">
                <label>Severity</label>
                <select className="select" value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </div>
              <div className="form-field full">
                <label>Audit Observation / Finding *</label>
                <textarea className="textarea" rows="2" value={form.finding} onChange={(e) => setForm({ ...form, finding: e.target.value })} required />
              </div>
              <div className="form-field full">
                <button className="btn btn-primary" type="submit" style={{ width: 'fit-content' }}>Record Audit Finding</button>
              </div>
            </form>
          )}
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Auditor</th><th>Category</th><th>Severity</th><th>Finding</th></tr></thead>
              <tbody>
                {findings.length === 0 ? (
                  <tr><td colSpan="5" style={{ color: 'var(--muted)' }}>No audit findings recorded yet.</td></tr>
                ) : (
                  findings.map((f) => (
                    <tr key={f.id}>
                      <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{f.created_at}</td>
                      <td>{f.auditor_name}</td>
                      <td>{f.category}</td>
                      <td><span className={`badge ${f.severity === 'High' ? 'badge-danger' : f.severity === 'Medium' ? 'badge-warning' : 'badge-info'}`}>{f.severity}</span></td>
                      <td>{f.finding}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
