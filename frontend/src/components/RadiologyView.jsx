import { useEffect, useState } from 'react';
import { awaitingPayment } from '../charge.js';
import { useConfirm } from '../confirm.jsx';
import { apiFetch, getToken, hasPerm } from '../api.js';
import { escHtml, printDocument } from '../printDoc.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Modal from '../Modal.jsx';
import Drawer from '../Drawer.jsx';
import ActionMenu from '../ActionMenu.jsx';
import Thread from '../Thread.jsx';
import { RAD_FLOW, Pipeline, statusFor, statusTone } from '../statusFlow.jsx';

export default function RadiologyView({ user, clinicName, notify }) {
  const confirm = useConfirm();
  const [requests, setRequests] = useState([]);
  const [tab, setTab] = useState('todo');
  const [editing, setEditing] = useState(null);
  const [report, setReport] = useState(null);
  const [threadFor, setThreadFor] = useState(null);
  const [counts, setCounts] = useState({});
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
      try { setCounts(await apiFetch('/api/comments?type=radiology&counts=1')); } catch { /* optional */ }
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadRad();
  }, []);

  useRealtimeSync(loadRad);

  function openEdit(r, nextStatus) {
    setEditing(r);
    setFile(null);
    setForm({
      scheduled_at: r.scheduled_at || '',
      room: r.room || 'Imaging Room 1',
      radiographer: r.radiographer || user.full_name || '',
      pregnancy_screen: r.pregnancy_screen || 'N/A',
      technique: r.technique || '',
      status: nextStatus || (['Requested', 'Repeat Requested'].includes(r.status) ? 'Scheduled' : r.status || 'Scheduled'),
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

  const FILTERS = {
    todo: ['Requested', 'Scheduled', 'Exam Completed', 'Repeat Requested'],
    sent: ['Verified'],
    done: ['Completed'],
  };
  const shown = tab === 'all' ? requests : requests.filter((r) => (FILTERS[tab] || []).includes(r.status));
  const n = (k) => requests.filter((r) => FILTERS[k].includes(r.status)).length;
  const canProcess = hasPerm(user, 'radiology.process');
  const canDoctor = hasPerm(user, 'consultation.write');
  const [docReview, setDocReview] = useState(null);

  async function runDoctorAction(r, action, note = '') {
    try {
      await apiFetch(`/api/radiology/${r.id}`, { method: 'PATCH', body: JSON.stringify({ doctor_action: action, note }) });
      notify(action === 'expedite' ? 'Urgent reminder sent to radiology' : action === 'request_repeat' ? 'Repeat exam requested' : action === 'accept_and_close' ? 'Report accepted & visit closed' : 'Report accepted');
      setDocReview(null);
      loadRad();
    } catch (err) {
      notify(err.message);
    }
  }

  async function cancelOrder(r) {
    const ok = await confirm({ title: `Cancel ${r.exam_name}?`, message: 'Only unscheduled Requested orders can be cancelled. The unpaid charge is removed.', confirmLabel: 'Cancel order', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/radiology/${r.id}`, { method: 'DELETE' });
      notify(`Cancelled ${r.request_no}`);
      loadRad();
    } catch (err) {
      notify(err.message);
    }
  }

  function rowActions(r) {
    const next = {
      Requested: ['Schedule exam', 'Scheduled'],
      Scheduled: ['Record report', 'Exam Completed'],
      'Exam Completed': ['Verify & send', 'Verified'],
      'Repeat Requested': ['Redo exam', 'Scheduled'],
    }[r.status];
    const msgLabel = canProcess ? 'Message the doctor' : 'Message radiology';
    const isFinal = r.status === 'Verified' || r.status === 'Completed';
    const primary = canProcess && next
      ? { label: next[0], onClick: () => openEdit(r, next[1]) }
      : canProcess && r.status === 'Verified'
        ? { label: 'Amend report', onClick: () => openEdit(r) }
        : canDoctor && r.status === 'Verified'
          ? { label: 'Review report', onClick: () => setDocReview({ row: r, action: 'accept', note: '' }) }
          : canDoctor && !isFinal && r.status !== 'Repeat Requested'
            ? { label: 'Remind radiology', onClick: () => runDoctorAction(r, 'expedite') }
            : { label: 'View report', onClick: () => setReport(r) };

    return (
      <ActionMenu
        primary={primary}
        items={[
          canProcess && { group: 'Work on this exam', label: 'Open full form', onClick: () => openEdit(r) },
          canDoctor && r.status === 'Verified' && { group: 'Doctor review', label: 'Accept report', onClick: () => setDocReview({ row: r, action: 'accept', note: '' }) },
          canDoctor && r.status === 'Verified' && { group: 'Doctor review', label: 'Accept & close visit', onClick: () => setDocReview({ row: r, action: 'accept_and_close', note: '' }) },
          canDoctor && isFinal && { group: 'Doctor review', label: 'Request repeat exam', onClick: () => setDocReview({ row: r, action: 'request_repeat', note: '' }) },
          { group: 'Report', label: 'View / print report', onClick: () => setReport(r) },
          canDoctor && !isFinal && r.status !== 'Repeat Requested' && { group: 'Team', label: 'Remind radiology (urgent)', onClick: () => runDoctorAction(r, 'expedite') },
          { group: 'Team', label: `${msgLabel}${counts[String(r.id)] ? ` (${counts[String(r.id)]})` : ''}`, onClick: () => setThreadFor(r) },
          canDoctor && r.status === 'Requested' && { group: 'Order', label: 'Cancel order', tone: 'danger', onClick: () => cancelOrder(r) },
        ]}
      />
    );
  }

  const booked = requests.filter((r) => r.scheduled_at && !['Verified', 'Completed'].includes(r.status)).sort((x, y) => String(x.scheduled_at).localeCompare(String(y.scheduled_at)));
  const unbooked = requests.filter((r) => !r.scheduled_at && !['Verified', 'Completed'].includes(r.status));
  const days = [...new Set(booked.map((r) => String(r.scheduled_at).slice(0, 10)))];

  return (
    <>
      <div className="tabs">
        <button className={`tab-btn ${tab === 'todo' ? 'active' : ''}`} onClick={() => setTab('todo')}>{canProcess ? 'To do' : 'In progress'} ({n('todo')})</button>
        <button className={`tab-btn ${tab === 'schedule' ? 'active' : ''}`} onClick={() => setTab('schedule')}>Schedule</button>
        <button className={`tab-btn ${tab === 'sent' ? 'active' : ''}`} onClick={() => setTab('sent')}>{canProcess ? 'Sent, awaiting doctor' : 'Ready for review'} ({n('sent')})</button>
        <button className={`tab-btn ${tab === 'done' ? 'active' : ''}`} onClick={() => setTab('done')}>Reviewed ({n('done')})</button>
        <button className={`tab-btn ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>All ({requests.length})</button>
      </div>

      {tab === 'schedule' ? (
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
                    {canProcess && <button className="btn btn-secondary btn-sm" onClick={() => openEdit(r)}>Open</button>}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="card">
            <div className="card-header"><h3>Needs scheduling ({unbooked.length})</h3></div>
            {unbooked.length === 0 && <div className="empty-state">Everything is scheduled.</div>}
            {unbooked.map((r) => (
              <div key={r.id} className="queue-row">
                <div>{r.exam_name}<div className="muted" style={{ fontSize: 12 }}>{r.patient_name} · {r.request_no}</div></div>
                {canProcess && <button className="btn btn-primary btn-sm" onClick={() => openEdit(r, 'Scheduled')}>Schedule</button>}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Request</th><th>Patient</th><th>Examination</th><th>Status</th><th>Impression</th><th></th></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan="6" className="empty-cell">Nothing in this list.</td></tr>}
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.request_no}</strong></td>
                    <td><strong>{r.patient_name}</strong><div className="muted" style={{ fontSize: 11 }}>{r.mrn} · {r.visit_no}</div></td>
                    <td>{r.exam_name}<div className="muted" style={{ fontSize: 11 }}>{r.modality}{r.scheduled_at ? ` · ${String(r.scheduled_at).slice(0, 16)}` : ''}</div>
                      {awaitingPayment(r) && r.status !== 'Verified' && <span className="badge badge-warning">Awaiting payment</span>}
                      {r.is_urgent_ping ? <span className="badge badge-danger" style={{ marginLeft: 4 }}>Doctor is waiting</span> : null}</td>
                    <td>
                      <span className={`badge ${statusTone(r.status)}`}>{statusFor(r.status, canProcess ? 'lab' : 'doctor')}</span>
                      {Boolean(r.is_critical) && <span className="badge badge-danger" style={{ marginLeft: 4 }}>CRITICAL</span>}
                      {r.doctor_review_notes && <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>Doctor: {r.doctor_review_notes}</div>}
                    </td>
                    <td>{String(r.impression || '').startsWith('Pending Verification') ? <span className="muted">Not verified yet</span> : r.impression || r.findings || '-'}</td>
                    <td className="row-actions">{rowActions(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Drawer
        isOpen={Boolean(editing)}
        onClose={() => setEditing(null)}
        width={720}
        title={editing ? editing.exam_name : ''}
        subtitle={editing ? `${editing.request_no} · ${editing.patient_name} (${editing.mrn}) · ${editing.visit_no}` : ''}
        badge={editing && <span className={`badge ${statusTone(editing.status)}`}>{statusFor(editing.status, 'lab')}</span>}
        footer={editing && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" form="rad-form" className="btn btn-primary">{form.status === 'Verified' ? 'Verify & send to doctor' : 'Save update'}</button>
          </>
        )}
      >
        {editing && (
          <>
            <form id="rad-form" onSubmit={saveRad}>
              <div className="section"><Pipeline flow={RAD_FLOW} status={editing.status} /></div>
              {editing.doctor_review_status && (
                <div className={`review-banner ${editing.status === 'Repeat Requested' ? 'danger' : ''}`}>
                  <span><strong>Doctor&apos;s feedback ({editing.doctor_review_status}):</strong> {editing.doctor_review_notes || 'No note'}</span>
                </div>
              )}
              {editing.clinical_notes && <div className="alert-warning"><strong>Doctor&apos;s clinical indication:</strong> {editing.clinical_notes}</div>}
              <div className="section">
                <div className="form-grid">
                <div className="form-field"><label>Schedule Date/Time</label><input type="datetime-local" className="input" value={form.scheduled_at} onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })} /></div>
                <div className="form-field">
                  <label>Status</label>
                  <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="Requested">Requested</option>
                    <option value="Scheduled">Scheduled</option>
                    <option value="Exam Completed">Exam Completed</option>
                    <option value="Verified">Report verified (send to doctor)</option>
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
                    <label>Amendment reason * (required to change a verified report)</label>
                    <input className="input" value={form.amendment_reason} onChange={(e) => setForm({ ...form, amendment_reason: e.target.value })} required />
                  </div>
                )}
                </div>
              </div>
            </form>
            <div className="section">
              <h4>Messages with the doctor</h4>
              <Thread type="radiology" id={editing.id} user={user} notify={notify} placeholder="e.g. Please confirm the patient is not pregnant" />
            </div>
          </>
        )}
      </Drawer>

      <Modal isOpen={Boolean(threadFor)} onClose={() => setThreadFor(null)} title={threadFor ? `Messages · ${threadFor.request_no}` : ''} maxWidth={560}>
        {threadFor && <Thread type="radiology" id={threadFor.id} user={user} notify={notify} />}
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

      <Modal isOpen={Boolean(docReview)} onClose={() => setDocReview(null)} title={docReview ? `${docReview.row.exam_name} · ${docReview.row.request_no}` : ''}>
        {docReview && (
          <form onSubmit={(e) => { e.preventDefault(); runDoctorAction(docReview.row, docReview.action, docReview.note); }}>
            <div className="form-field" style={{ marginBottom: 10 }}>
              <label>Decision</label>
              <select className="select" value={docReview.action} onChange={(e) => setDocReview({ ...docReview, action: e.target.value })}>
                {docReview.row.status === 'Verified' && <option value="accept">Accept report (keep visit open)</option>}
                {docReview.row.status === 'Verified' && <option value="accept_and_close">Accept report &amp; close visit</option>}
                <option value="request_repeat">Request repeat exam</option>
              </select>
            </div>
            <div className="form-field">
              <label>{docReview.action === 'request_repeat' ? 'Reason for repeat *' : 'Clinical note (optional)'}</label>
              <textarea className="textarea" rows="3" required={docReview.action === 'request_repeat'} value={docReview.note} onChange={(e) => setDocReview({ ...docReview, note: e.target.value })} />
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setDocReview(null)}>Cancel</button>
              <button type="submit" className={`btn ${docReview.action === 'request_repeat' ? 'btn-danger' : 'btn-primary'}`}>Confirm</button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
