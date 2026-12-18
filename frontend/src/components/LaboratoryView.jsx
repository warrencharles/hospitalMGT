import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

const LAB_BADGE = {
  Requested: 'badge-info',
  'Specimen Collected': 'badge-warning',
  Processing: 'badge-warning',
  'Results Entered': 'badge-info',
  Verified: 'badge-success',
  Rejected: 'badge-danger',
};

export default function LaboratoryView({ user, clinicName, notify }) {
  const [requests, setRequests] = useState([]);
  const [editing, setEditing] = useState(null);
  const [report, setReport] = useState(null);
  const [form, setForm] = useState({
    specimen_type: 'Blood',
    specimen_id: '',
    sample_condition: 'Good',
    test_method: '',
    equipment_used: '',
    status: 'Specimen Collected',
    result_value: '',
    unit: '',
    reference_range: '',
    abnormal_flag: 'Normal',
    lab_remarks: '',
    is_critical: false,
    notified_doctor: '',
    rejection_reason: '',
    amendment_reason: '',
  });

  async function loadLabs() {
    try {
      setRequests(await apiFetch('/api/lab'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadLabs();
  }, []);

  useRealtimeSync(loadLabs);

  function openProcess(r) {
    setEditing(r);
    setForm({
      specimen_type: r.specimen_type || 'Blood',
      specimen_id: r.specimen_id || `SPC-${r.id}`,
      sample_condition: r.sample_condition || 'Good',
      test_method: r.test_method || '',
      equipment_used: r.equipment_used || '',
      status: r.status === 'Requested' ? 'Specimen Collected' : r.status,
      result_value: r.result_value || '',
      unit: r.unit || '',
      reference_range: r.reference_range || '',
      abnormal_flag: r.abnormal_flag || 'Normal',
      lab_remarks: r.lab_remarks || '',
      is_critical: Boolean(r.is_critical),
      notified_doctor: r.notified_doctor || '',
      rejection_reason: r.rejection_reason || '',
      amendment_reason: '',
    });
  }

  async function saveLab(e) {
    e.preventDefault();
    try {
      await apiFetch(`/api/lab/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...form,
          collected_at: editing.collected_at || new Date().toISOString().slice(0, 16).replace('T', ' '),
          received_at: form.status === 'Processing' ? new Date().toISOString().slice(0, 16).replace('T', ' ') : editing.received_at,
        }),
      });
      notify(`Lab request ${editing.request_no} updated`);
      setEditing(null);
      loadLabs();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h3>Laboratory Management ({requests.length})</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Lab #</th>
              <th>Patient (MRN / Visit)</th>
              <th>Test Name</th>
              <th>Sample ID</th>
              <th>Result</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.request_no}</strong></td>
                <td><strong>{r.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.mrn} · {r.visit_no}</div></td>
                <td>{r.test_name} <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.priority}</div></td>
                <td>{r.specimen_id ? `${r.specimen_type} (${r.specimen_id})` : '-'}</td>
                <td>
                  {r.result_value ? <strong>{r.result_value} {r.unit}</strong> : '-'}
                  {r.abnormal_flag && r.abnormal_flag !== 'Normal' && (
                    <span className="badge badge-warning" style={{ marginLeft: 4 }}>{r.abnormal_flag}</span>
                  )}
                  {Boolean(r.is_critical) && <span className="badge badge-danger" style={{ marginLeft: 4 }}>CRITICAL</span>}
                </td>
                <td><span className={`badge ${LAB_BADGE[r.status] || 'badge-muted'}`}>{r.status}</span></td>
                <td>
                  <div className="toolbar">
                    {hasPerm(user, 'lab.process') && (
                      <button className="btn btn-primary btn-sm" onClick={() => openProcess(r)}>Process / Verify</button>
                    )}
                    <button className="btn btn-secondary btn-sm" onClick={() => setReport(r)}>Report</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginTop: 0 }}>{editing.request_no} — {editing.test_name}</h3>
            <form onSubmit={saveLab}>
              <div className="form-grid">
                <div className="form-field"><label>Specimen Type</label><input className="input" value={form.specimen_type} onChange={(e) => setForm({ ...form, specimen_type: e.target.value })} /></div>
                <div className="form-field"><label>Sample ID</label><input className="input" value={form.specimen_id} onChange={(e) => setForm({ ...form, specimen_id: e.target.value })} /></div>
                <div className="form-field">
                  <label>Sample Condition</label>
                  <select className="select" value={form.sample_condition} onChange={(e) => setForm({ ...form, sample_condition: e.target.value })}>
                    <option value="Good">Good / Acceptable</option>
                    <option value="Hemolyzed">Hemolyzed</option>
                    <option value="Insufficient">Insufficient Volume</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Workflow Status</label>
                  <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="Requested">Requested</option>
                    <option value="Specimen Collected">Specimen Collected</option>
                    <option value="Processing">Processing</option>
                    <option value="Results Entered">Results Entered</option>
                    <option value="Verified">Verified &amp; Authorized</option>
                    <option value="Rejected">Rejected Specimen</option>
                  </select>
                </div>
                <div className="form-field"><label>Test Method</label><input className="input" value={form.test_method} onChange={(e) => setForm({ ...form, test_method: e.target.value })} /></div>
                <div className="form-field"><label>Equipment Used</label><input className="input" value={form.equipment_used} onChange={(e) => setForm({ ...form, equipment_used: e.target.value })} /></div>
                <div className="form-field"><label>Result Value</label><input className="input" value={form.result_value} onChange={(e) => setForm({ ...form, result_value: e.target.value })} /></div>
                <div className="form-field">
                  <label>Abnormal Flag</label>
                  <select className="select" value={form.abnormal_flag} onChange={(e) => setForm({ ...form, abnormal_flag: e.target.value })}>
                    <option value="Normal">Normal</option>
                    <option value="High">High</option>
                    <option value="Low">Low</option>
                    <option value="Positive">Positive / Abnormal</option>
                  </select>
                </div>
                <div className="form-field"><label>Measurement Unit</label><input className="input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></div>
                <div className="form-field"><label>Reference Range</label><input className="input" value={form.reference_range} onChange={(e) => setForm({ ...form, reference_range: e.target.value })} /></div>
                <div className="form-field full"><label>Laboratory Remarks</label><input className="input" value={form.lab_remarks} onChange={(e) => setForm({ ...form, lab_remarks: e.target.value })} /></div>
                {form.status === 'Rejected' && (
                  <div className="form-field full"><label>Rejection Reason</label><input className="input" value={form.rejection_reason} onChange={(e) => setForm({ ...form, rejection_reason: e.target.value })} /></div>
                )}
                <div className="form-field full">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input type="checkbox" checked={form.is_critical} onChange={(e) => setForm({ ...form, is_critical: e.target.checked })} />
                    Flag as Critical Result
                  </label>
                </div>
                {form.is_critical && (
                  <div className="form-field full"><label>Notified Doctor</label><input className="input" value={form.notified_doctor} onChange={(e) => setForm({ ...form, notified_doctor: e.target.value })} /></div>
                )}
                {editing.status === 'Verified' && (
                  <div className="form-field full">
                    <label>Amendment Reason * (required to modify a verified result)</label>
                    <input className="input" value={form.amendment_reason} onChange={(e) => setForm({ ...form, amendment_reason: e.target.value })} required />
                  </div>
                )}
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Lab Update</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {report && (
        <div className="modal-backdrop">
          <div className="modal">
            <h2 style={{ margin: '0 0 4px' }}>{clinicName} — Laboratory Report</h2>
            <small style={{ color: 'var(--muted)' }}>Request: {report.request_no} · Visit: {report.visit_no}</small>
            <hr />
            <p><strong>Patient:</strong> {report.patient_name} ({report.mrn})</p>
            <p><strong>Test:</strong> {report.test_name} {report.test_method ? `(${report.test_method})` : ''}</p>
            <p><strong>Specimen:</strong> {report.specimen_type} ({report.specimen_id || 'N/A'})</p>
            <p><strong>Result:</strong> <strong>{report.result_value || 'Pending'} {report.unit}</strong> ({report.abnormal_flag || 'Normal'}) {Boolean(report.is_critical) && <span className="badge badge-danger">CRITICAL</span>}</p>
            <p><strong>Reference Range:</strong> {report.reference_range || 'N/A'}</p>
            {report.lab_remarks && <p><strong>Comments:</strong> {report.lab_remarks}</p>}
            <p><strong>Status:</strong> {report.status} {report.verified_at ? `(Verified: ${report.verified_at})` : ''}</p>
            <div className="modal-actions no-print">
              <button className="btn btn-secondary" onClick={() => setReport(null)}>Close</button>
              <button className="btn btn-primary" onClick={() => window.print()}>Print Report</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
