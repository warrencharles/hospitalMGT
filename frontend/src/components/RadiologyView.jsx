import { useEffect, useState } from 'react';
import { apiFetch, getToken, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

export default function RadiologyView({ user, clinicName, notify }) {
  const [requests, setRequests] = useState([]);
  const [editing, setEditing] = useState(null);
  const [report, setReport] = useState(null);
  const [form, setForm] = useState({
    scheduled_at: '',
    room: '',
    radiographer: '',
    pregnancy_screen: 'N/A',
    technique: '',
    status: 'Scheduled',
    findings: '',
    impression: '',
    report_text: '',
    is_critical: false,
    amendment_reason: '',
  });
  const [file, setFile] = useState(null);

  async function loadRad() {
    try {
      setRequests(await apiFetch('/api/radiology'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadRad();
  }, []);

  useRealtimeSync(loadRad);

  function openEdit(r) {
    setEditing(r);
    setFile(null);
    setForm({
      scheduled_at: r.scheduled_at || '',
      room: r.room || 'Imaging Room 1',
      radiographer: r.radiographer || user.full_name || '',
      pregnancy_screen: r.pregnancy_screen || 'N/A',
      technique: r.technique || '',
      status: r.status || 'Scheduled',
      findings: r.findings || '',
      impression: r.impression || '',
      report_text: r.report_text || '',
      is_critical: Boolean(r.is_critical),
      amendment_reason: '',
    });
  }

  async function saveRad(e) {
    e.preventDefault();
    try {
      await apiFetch(`/api/radiology/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      if (file) {
        const fd = new FormData();
        fd.append('image', file);
        const res = await fetch(`/api/radiology/${editing.id}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${getToken()}` },
          body: fd,
        });
        if (!res.ok) throw new Error('Image upload failed');
      }
      notify(`Imaging request ${editing.request_no} updated`);
      setEditing(null);
      loadRad();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h3>Radiology &amp; Diagnostic Imaging ({requests.length})</h3>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Rad #</th><th>Patient (MRN / Visit)</th><th>Examination</th><th>Status</th><th>Impression</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {requests.length === 0 ? (
              <tr><td colSpan="6" style={{ color: 'var(--muted)' }}>No imaging requests yet.</td></tr>
            ) : (
              requests.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.request_no}</strong></td>
                  <td><strong>{r.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.mrn} · {r.visit_no}</div></td>
                  <td>{r.exam_name} <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.modality}</div></td>
                  <td>
                    <span className={`badge ${r.status === 'Verified' ? 'badge-success' : 'badge-warning'}`}>{r.status}</span>
                    {Boolean(r.is_critical) && <span className="badge badge-danger" style={{ marginLeft: 4 }}>CRITICAL</span>}
                  </td>
                  <td>{r.impression || r.findings || '-'}</td>
                  <td>
                    <div className="toolbar">
                      {hasPerm(user, 'radiology.process') && (
                        <button className="btn btn-primary btn-sm" onClick={() => openEdit(r)}>Update / Upload</button>
                      )}
                      <button className="btn btn-secondary btn-sm" onClick={() => setReport(r)}>Report</button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginTop: 0 }}>{editing.request_no} — {editing.exam_name}</h3>
            <form onSubmit={saveRad}>
              <div className="form-grid">
                <div className="form-field"><label>Schedule Date/Time</label><input type="datetime-local" className="input" value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} /></div>
                <div className="form-field">
                  <label>Status</label>
                  <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="Requested">Requested</option>
                    <option value="Scheduled">Scheduled</option>
                    <option value="Exam Completed">Exam Completed</option>
                    <option value="Verified">Report Verified</option>
                  </select>
                </div>
                <div className="form-field"><label>Room</label><input className="input" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} /></div>
                <div className="form-field"><label>Reporting Radiologist / Tech</label><input className="input" value={form.radiographer} onChange={(e) => setForm({ ...form, radiographer: e.target.value })} /></div>
                <div className="form-field">
                  <label>Pregnancy Screening</label>
                  <select className="select" value={form.pregnancy_screen} onChange={(e) => setForm({ ...form, pregnancy_screen: e.target.value })}>
                    <option value="N/A">N/A</option>
                    <option value="Negative">Negative</option>
                    <option value="Positive">Positive (Caution)</option>
                  </select>
                </div>
                <div className="form-field"><label>Examination Technique</label><input className="input" value={form.technique} onChange={(e) => setForm({ ...form, technique: e.target.value })} /></div>
                <div className="form-field full"><label>Radiological Findings</label><textarea className="textarea" rows="2" value={form.findings} onChange={(e) => setForm({ ...form, findings: e.target.value })} /></div>
                <div className="form-field full"><label>Impression / Conclusion</label><textarea className="textarea" rows="2" value={form.impression} onChange={(e) => setForm({ ...form, impression: e.target.value })} /></div>
                <div className="form-field full">
                  <label>Attach Scan Image / PDF (optional)</label>
                  <input type="file" accept=".png,.jpg,.jpeg,.webp,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
                </div>
                <div className="form-field full">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input type="checkbox" checked={form.is_critical} onChange={(e) => setForm({ ...form, is_critical: e.target.checked })} />
                    Flag as Critical Finding
                  </label>
                </div>
                {editing.status === 'Verified' && (
                  <div className="form-field full">
                    <label>Amendment Reason * (required to modify a verified report)</label>
                    <input className="input" value={form.amendment_reason} onChange={(e) => setForm({ ...form, amendment_reason: e.target.value })} required />
                  </div>
                )}
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Radiology Report</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {report && (
        <div className="modal-backdrop">
          <div className="modal">
            <h2 style={{ margin: '0 0 4px' }}>{clinicName} — Radiology Report</h2>
            <small style={{ color: 'var(--muted)' }}>{report.request_no} · Visit {report.visit_no}</small>
            <hr />
            <p><strong>Patient:</strong> {report.patient_name} ({report.mrn})</p>
            <p><strong>Exam:</strong> {report.exam_name} {report.technique ? `(${report.technique})` : ''}</p>
            <p><strong>Clinical Indication:</strong> {report.clinical_notes || '-'}</p>
            <p><strong>Findings:</strong> {report.findings || 'Pending'}</p>
            <p><strong>Impression / Conclusion:</strong> {report.impression || report.report_text || 'Pending'}</p>
            <p><strong>Reporting Personnel:</strong> {report.radiographer || '-'}</p>
            {report.image_path && (
              <div style={{ marginTop: 10 }}>
                <a href={report.image_path} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
                  View Attached Scan
                </a>
              </div>
            )}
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
