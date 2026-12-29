import { useEffect, useState } from 'react';
import Portal from '../Portal.jsx';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

const money = (n, c) => `${c} ${Number(n || 0).toLocaleString()}`;

export default function ApprovalsView({ user, currency, notify, onChange }) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('Pending');
  const [decision, setDecision] = useState(null);

  async function load() {
    try {
      const [bill, stock, access, merges] = await Promise.all([
        hasPerm(user, 'billing.approve_adjustment') ? apiFetch('/api/adjustments') : [],
        hasPerm(user, 'pharmacy.approve_adjustment') ? apiFetch('/api/pharmacy/stock-adjustments') : [],
        hasPerm(user, 'admin.access_approve') ? apiFetch('/api/access-requests') : [],
        hasPerm(user, 'patients.approve_merge') ? apiFetch('/api/merge-requests') : [],
      ]);
      const all = [
        ...bill.map((a) => ({
          key: `b${a.id}`, kind: 'billing', id: a.id, type: a.request_type,
          subject: `${a.patient_name} (${a.mrn})`,
          detail: `Invoice ${a.invoice_no} · ${money(a.amount, currency)} of ${money(a.total_amount, currency)}`,
          reason: a.reason, by: a.requested_by_name, byId: a.requested_by, status: a.status, date: a.created_at, decidedBy: a.approved_by_name,
        })),
        ...stock.map((a) => ({
          key: `s${a.id}`, kind: 'stock', id: a.id, type: 'Stock Adjustment',
          subject: a.drug_name,
          detail: `Batch ${a.batch_no} · change ${a.qty_delta > 0 ? '+' : ''}${a.qty_delta}`,
          reason: a.reason, by: a.requested_by_name, byId: a.requested_by, status: a.status, date: a.created_at, decidedBy: a.approved_by_name,
        })),
        ...access.map((a) => ({
          key: `a${a.id}`, kind: 'access', id: a.id, type: a.request_type,
          subject: `${a.target_name} (${a.target_username})`,
          detail: a.request_type,
          reason: a.details, by: a.requested_by_name, byId: a.requested_by, status: a.status, date: a.created_at, decidedBy: a.approved_by_name,
        })),
        ...merges.map((a) => ({
          key: `m${a.id}`, kind: 'merge', id: a.id, type: 'Patient Merge',
          subject: `${a.duplicate_name} (${a.duplicate_mrn})`,
          detail: `Merge into ${a.primary_name} (${a.primary_mrn})`,
          reason: a.reason, by: a.requested_by_name, byId: a.requested_by, status: a.status, date: a.created_at, decidedBy: a.approved_by_name,
        })),
      ].sort((x, y) => String(y.date).localeCompare(String(x.date)));
      setRows(all);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => { load(); }, []);
  useRealtimeSync(load);

  async function submitDecision(e) {
    e.preventDefault();
    const { row, status, notes } = decision;
    const path = { billing: `/api/adjustments/${row.id}`, stock: `/api/pharmacy/stock-adjustments/${row.id}`, access: `/api/access-requests/${row.id}`, merge: `/api/merge-requests/${row.id}` }[row.kind];
    try {
      await apiFetch(path, { method: 'PATCH', body: JSON.stringify({ status, decision_notes: notes }) });
      notify(`Request ${status.toLowerCase()}`);
      setDecision(null);
      load();
      onChange?.();
    } catch (err) {
      notify(err.message);
    }
  }

  const visible = rows.filter((r) => (filter === 'Pending' ? r.status === 'Pending' : r.status !== 'Pending'));
  const pendingCount = rows.filter((r) => r.status === 'Pending').length;
  const badge = (s) => (s === 'Approved' ? 'badge-success' : s === 'Rejected' ? 'badge-danger' : 'badge-warning');

  return (
    <>
      <div className="tabs">
        <button className={`tab-btn ${filter === 'Pending' ? 'active' : ''}`} onClick={() => setFilter('Pending')}>Awaiting Decision ({pendingCount})</button>
        <button className={`tab-btn ${filter === 'Decided' ? 'active' : ''}`} onClick={() => setFilter('Decided')}>Decided</button>
      </div>
      <div className="card">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Request</th><th>Subject</th><th>Reason</th><th>Requested By</th><th>Date</th><th>{filter === 'Pending' ? '' : 'Outcome'}</th></tr></thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.key}>
                  <td><strong>{r.type}</strong><div className="muted" style={{ fontSize: 12 }}>{r.detail}</div></td>
                  <td>{r.subject}</td>
                  <td>{r.reason}</td>
                  <td>{r.by}</td>
                  <td>{String(r.date).slice(0, 16)}</td>
                  <td>
                    {filter === 'Pending' ? (
                      r.byId === user.id ? (
                        <span className="muted">Needs another approver</span>
                      ) : (
                        <div className="row-actions">
                          <button className="btn btn-primary btn-sm" onClick={() => setDecision({ row: r, status: 'Approved', notes: '' })}>Approve</button>
                          <button className="btn btn-danger btn-sm" onClick={() => setDecision({ row: r, status: 'Rejected', notes: '' })}>Reject</button>
                        </div>
                      )
                    ) : (
                      <><span className={`badge ${badge(r.status)}`}>{r.status}</span>{r.decidedBy && <div className="muted" style={{ fontSize: 12 }}>by {r.decidedBy}</div>}</>
                    )}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && <tr><td colSpan="6" className="empty-cell">{filter === 'Pending' ? 'Nothing is waiting for approval.' : 'No decisions yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {decision && (
        <Portal><div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>{decision.status === 'Approved' ? 'Approve' : 'Reject'} {decision.row.type}</h3>
            <p className="hint" style={{ marginTop: 0 }}>{decision.row.subject} · {decision.row.detail}</p>
            <form onSubmit={submitDecision}>
              <div className="form-field">
                <label>Decision notes {decision.status === 'Rejected' ? '*' : '(optional)'}</label>
                <textarea className="textarea" rows="3" value={decision.notes} required={decision.status === 'Rejected'} onChange={(e) => setDecision({ ...decision, notes: e.target.value })} />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setDecision(null)}>Cancel</button>
                <button type="submit" className={`btn ${decision.status === 'Approved' ? 'btn-primary' : 'btn-danger'}`}>Confirm {decision.status === 'Approved' ? 'Approval' : 'Rejection'}</button>
              </div>
            </form>
          </div>
        </div></Portal>
      )}
    </>
  );
}
