import { useEffect, useState } from 'react';
import { awaitingPayment } from '../charge.js';
import { useConfirm } from '../confirm.jsx';
import { apiFetch, getToken, hasPerm } from '../api.js';
import { escHtml, printDocument } from '../printDoc.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Modal from '../Modal.jsx';

export default function RadiologyView({ user, clinicName, notify }) {
  const confirm = useConfirm();
  const [requests, setRequests] = useState([]);
  const [tab, setTab] = useState('worklist');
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
    if (form.status === 'Verified' && editing.status !== 'Verified') {
      const ok = await confirm({ title: 'Verify and release this report?', message: `${editing.exam_name} for ${editing.patient_name} becomes final and visible to the doctor. Later changes need an amendment reason.`, confirmLabel: 'Verify & release' });
      if (!ok) return;
    }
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

  function printRadReport(r) {
    printDocument({
      clinicName,
      title: 'Diagnostic Radiology Report',
      subtitle: `${r.request_no} · Visit ${r.visit_no}`,
      bodyHtml: `
        <div class="kv-grid">
          <div><strong>Patient:</strong> ${escHtml(r.patient_name)}</div>
          <div><strong>MRN:</strong> ${escHtml(r.mrn)}</div>
          <div><strong>Examination:</strong> ${escHtml(r.exam_name)} (${escHtml(r.modality || '-')})</div>
          <div><strong>Technique:</strong> ${escHtml(r.technique || '-')}</div>
          <div><strong>Clinical Indication:</strong> ${escHtml(r.clinical_notes || '-')}</div>
          <div><strong>Status:</strong> ${escHtml(r.status)}</div>
        </div>
        <h4>Radiological Findings</h4>
        <div class="box">${escHtml(r.findings || 'Pending')}</div>
        <h4>Impression / Conclusion</h4>
        <div class="box">${escHtml(r.impression || r.report_text || 'Pending')}</div>
        <div class="sig-row">
          <div class="sig-box">Reporting Radiologist: ${escHtml(r.radiographer || '')}</div>
          <div class="sig-box">Verified Date: ${escHtml(r.verified_at || 'Pending')}</div>
        </div>
      `,
    });
  }

  return (
    <>
    <div className="tabs">
      <button className={`tab-btn ${tab === 'worklist' ? 'active' : ''}`} onClick={() => setTab('worklist')}>Worklist</button>
      <button className={`tab-btn ${tab === 'schedule' ? 'active' : ''}`} onClick={() => setTab('schedule')}>Schedule</button>
    </div>
    {tab === 'schedule' && (() => {
        const booked = requests.filter((r) => r.scheduled_at && r.status !== 'Verified').sort((x, y) => String(x.scheduled_at).localeCompare(String(y.scheduled_at)));
        const unbooked = requests.filter((r) => !r.scheduled_at && r.status !== 'Verified');
        const days = [...new Set(booked.map((r) => String(r.scheduled_at).slice(0, 10)))];
        function printRadReport(r) {
    printDocument({
      clinicName,
      title: 'Diagnostic Radiology Report',
      subtitle: `${r.request_no} · Visit ${r.visit_no}`,
      bodyHtml: `
        <div class="kv-grid">
          <div><strong>Patient:</strong> ${escHtml(r.patient_name)}</div>
          <div><strong>MRN:</strong> ${escHtml(r.mrn)}</div>
          <div><strong>Examination:</strong> ${escHtml(r.exam_name)} (${escHtml(r.modality || '-')})</div>
          <div><strong>Technique:</strong> ${escHtml(r.technique || '-')}</div>
          <div><strong>Clinical Indication:</strong> ${escHtml(r.clinical_notes || '-')}</div>
          <div><strong>Status:</strong> ${escHtml(r.status)}</div>
        </div>
        <h4>Radiological Findings</h4>
        <div class="box">${escHtml(r.findings || 'Pending')}</div>
        <h4>Impression / Conclusion</h4>
        <div class="box">${escHtml(r.impression || r.report_text || 'Pending')}</div>
        <div class="sig-row">
          <div class="sig-box">Reporting Radiologist: ${escHtml(r.radiographer || '')}</div>
          <div class="sig-box">Verified Date: ${escHtml(r.verified_at || 'Pending')}</div>
        </div>
      `,
    });
  }

  return (
          <div className="grid-2">
            <div className="card">
              <div className="card-header"><h3>Appointments</h3></div>
              {days.length === 0 && <div className="empty-state">No examinations are scheduled.</div>}
              {days.map((d) => (
                <div key={d} style={{ marginBottom: 14 }}>
                  <div className="nav-group-title" style={{ padding: 0, color: 'var(--muted)' }}>{d}</div>
                  {booked.filter((r) => String(r.scheduled_at).startsWith(d)).map((r) => (
                    <div key={r.id} className="queue-row">
                      <div><strong>{String(r.scheduled_at).slice(11, 16) || '--:--'}</strong> {r.exam_name}<div className="muted" style={{ fontSize: 12 }}>{r.patient_name} · {r.room || 'No room'} · {r.radiographer || 'Unassigned'}</div></div>
                      {hasPerm(user, 'radiology.process') && <button className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>Open</button>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="card">
              <div className="card-header"><h3>Needs Scheduling ({unbooked.length})</h3></div>
              {unbooked.length === 0 && <div className="empty-state">Everything is scheduled.</div>}
              {unbooked.map((r) => (
                <div key={r.id} className="queue-row">
                  <div>{r.exam_name}<div className="muted" style={{ fontSize: 12 }}>{r.patient_name} · {r.request_no}</div></div>
                  {hasPerm(user, 'radiology.process') && <button className="btn btn-primary btn-sm" onClick={() => openEdit(r)}>Schedule</button>}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

    <div className="card" style={tab === 'schedule' ? { padding: 0, border: 0, boxShadow: 'none', background: 'transparent', margin: 0 } : undefined}>
      <div className="card-header" style={tab === 'schedule' ? { display: 'none' } : undefined}>
        <h3>Radiology &amp; Diagnostic Imaging ({requests.length})</h3>
      </div>
      {tab === 'worklist' && (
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
                  <td>{r.exam_name} <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.modality}</div>{awaitingPayment(r) && r.status !== 'Verified' && <span className="badge badge-warning">Awaiting payment</span>}</td>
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

      )}

      <Modal
        isOpen={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `${editing.request_no} — ${editing.exam_name}` : ''}
      >
        {editing && (
          <form onSubmit={saveRad}>
            {editing.clinical_notes && (
              <div className="alert-warning" style={{ marginBottom: 12 }}>
                <strong>Doctor&apos;s Clinical Indication:</strong> {editing.clinical_notes}
              </div>
            )}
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
        )}
      </Modal>

      <Modal
        isOpen={Boolean(report)}
        onClose={() => setReport(null)}
        title={report ? `${clinicName} — Radiology Report` : ''}
      >
        {report && (
          <>
            <p className="muted" style={{ marginTop: 0 }}>{report.request_no} · Visit {report.visit_no}</p>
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
              <button className="btn btn-primary" onClick={() => printRadReport(report)}>Print Report</button>
            </div>
          </>
        )}
      </Modal>
    </div>
    </>
  );
}
