import { useEffect, useState } from 'react';
import { awaitingPayment } from '../charge.js';
import { useConfirm } from '../confirm.jsx';
import { apiFetch, hasPerm } from '../api.js';
import { escHtml, printDocument } from '../printDoc.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Modal from '../Modal.jsx';
import Drawer from '../Drawer.jsx';
import ActionMenu from '../ActionMenu.jsx';
import Thread from '../Thread.jsx';
import { LAB_FLOW, Pipeline, statusFor, statusTone } from '../statusFlow.jsx';

const LAB_BADGE = {
  Requested: 'badge-info',
  'Specimen Collected': 'badge-warning',
  Processing: 'badge-warning',
  'Results Entered': 'badge-info',
  Verified: 'badge-success',
  Rejected: 'badge-danger',
};

export default function LaboratoryView({ user, clinicName, notify }) {
  const confirm = useConfirm();
  const [requests, setRequests] = useState([]);
  const [editing, setEditing] = useState(null);
  const [report, setReport] = useState(null);
  const [filter, setFilter] = useState('todo');
  const [threadFor, setThreadFor] = useState(null);
  const [counts, setCounts] = useState({});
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
      try { setCounts(await apiFetch('/api/comments?type=lab&counts=1')); } catch { /* optional */ }
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadLabs();
  }, []);

  useRealtimeSync(loadLabs);

  function openProcess(r, nextStatus) {
    setEditing(r);
    setForm({
      specimen_type: r.specimen_type || 'Blood',
      specimen_id: r.specimen_id || `SPC-${r.id}`,
      sample_condition: r.sample_condition || 'Good',
      test_method: r.test_method || '',
      equipment_used: r.equipment_used || '',
      status: nextStatus || (['Requested', 'Repeat Requested'].includes(r.status) ? 'Specimen Collected' : r.status),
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
    if (form.status === 'Verified' && editing.status !== 'Verified') {
      const ok = await confirm({ title: 'Verify and release this result?', message: `${editing.test_name} for ${editing.patient_name} becomes final and visible to the doctor. Later changes need an amendment reason.`, confirmLabel: 'Verify & release' });
      if (!ok) return;
    }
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

  function printLabReport(r) {
    printDocument({
      clinicName,
      title: 'Laboratory Investigation Report',
      subtitle: `Request: ${r.request_no} · Visit: ${r.visit_no}`,
      bodyHtml: `
        <div class="kv-grid">
          <div><strong>Patient:</strong> ${escHtml(r.patient_name)}</div>
          <div><strong>MRN:</strong> ${escHtml(r.mrn)}</div>
          <div><strong>Specimen:</strong> ${escHtml(r.specimen_type || '-')} (${escHtml(r.specimen_id || 'N/A')})</div>
          <div><strong>Status:</strong> ${escHtml(r.status)}</div>
        </div>
        <table>
          <thead><tr><th>Investigation</th><th>Method</th><th>Result</th><th>Flag</th><th>Reference Range</th></tr></thead>
          <tbody>
            <tr>
              <td><strong>${escHtml(r.test_name)}</strong></td>
              <td>${escHtml(r.test_method || '-')}</td>
              <td><strong>${escHtml(r.result_value || 'Pending')} ${escHtml(r.unit || '')}</strong></td>
              <td>${r.is_critical ? '<span class="badge badge-danger">CRITICAL</span>' : escHtml(r.abnormal_flag || 'Normal')}</td>
              <td>${escHtml(r.reference_range || 'N/A')}</td>
            </tr>
          </tbody>
        </table>
        ${r.lab_remarks ? `<div class="box"><strong>Laboratory Comments:</strong><br/>${escHtml(r.lab_remarks)}</div>` : ''}
        <div class="sig-row">
          <div class="sig-box">Performed By (Lab Technologist)</div>
          <div class="sig-box">Verified / Authorized By${r.verified_at ? ' (' + escHtml(r.verified_at) + ')' : ''}</div>
        </div>
      `,
    });
  }

  const FILTERS = {
    todo: ['Requested', 'Specimen Collected', 'Processing', 'Results Entered', 'Repeat Requested'],
    sent: ['Verified'],
    done: ['Completed'],
  };
  const shown = filter === 'all' ? requests : requests.filter((r) => FILTERS[filter].includes(r.status));
  const n = (k) => requests.filter((r) => FILTERS[k].includes(r.status)).length;
  const canProcess = hasPerm(user, 'lab.process');
  const canDoctor = hasPerm(user, 'consultation.write');
  const [docReview, setDocReview] = useState(null);

  async function runDoctorAction(r, action, note = '') {
    try {
      await apiFetch(`/api/lab/${r.id}`, { method: 'PATCH', body: JSON.stringify({ doctor_action: action, note }) });
      notify(action === 'expedite' ? 'Urgent reminder sent to laboratory' : action === 'request_repeat' ? 'Repeat test requested' : action === 'accept_and_close' ? 'Result accepted & visit closed' : 'Result accepted');
      setDocReview(null);
      loadLabs();
    } catch (err) {
      notify(err.message);
    }
  }

  async function cancelOrder(r) {
    const ok = await confirm({ title: `Cancel ${r.test_name}?`, message: 'Only uncollected Requested orders can be cancelled. The unpaid charge is removed.', confirmLabel: 'Cancel order', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/lab/${r.id}`, { method: 'DELETE' });
      notify(`Cancelled ${r.request_no}`);
      loadLabs();
    } catch (err) {
      notify(err.message);
    }
  }

  function rowActions(r) {
    const next = {
      Requested: ['Collect specimen', 'Specimen Collected'],
      'Specimen Collected': ['Start processing', 'Processing'],
      Processing: ['Enter results', 'Results Entered'],
      'Results Entered': ['Verify & send', 'Verified'],
      'Repeat Requested': ['Redo test', 'Specimen Collected'],
    }[r.status];
    const msgLabel = canProcess ? 'Message the doctor' : 'Message laboratory';
    const isFinal = r.status === 'Verified' || r.status === 'Completed';
    const primary = canProcess && next
      ? { label: next[0], onClick: () => openProcess(r, next[1]) }
      : canProcess && r.status === 'Verified'
        ? { label: 'Amend result', onClick: () => openProcess(r) }
        : canDoctor && r.status === 'Verified'
          ? { label: 'Review result', onClick: () => setDocReview({ row: r, action: 'accept', note: '' }) }
          : canDoctor && !isFinal && r.status !== 'Rejected' && r.status !== 'Repeat Requested'
            ? { label: 'Remind lab', onClick: () => runDoctorAction(r, 'expedite') }
            : { label: 'View report', onClick: () => setReport(r) };

    return (
      <ActionMenu
        primary={primary}
        items={[
          canProcess && { group: 'Work on this test', label: 'Open full form', onClick: () => openProcess(r) },
          canProcess && !['Rejected', 'Verified', 'Completed'].includes(r.status) && { group: 'Work on this test', label: 'Reject specimen', tone: 'danger', onClick: () => openProcess(r, 'Rejected') },
          canDoctor && r.status === 'Verified' && { group: 'Doctor review', label: 'Accept result', onClick: () => setDocReview({ row: r, action: 'accept', note: '' }) },
          canDoctor && r.status === 'Verified' && { group: 'Doctor review', label: 'Accept & close visit', onClick: () => setDocReview({ row: r, action: 'accept_and_close', note: '' }) },
          canDoctor && isFinal && { group: 'Doctor review', label: 'Request repeat test', onClick: () => setDocReview({ row: r, action: 'request_repeat', note: '' }) },
          { group: 'Report', label: 'View / print report', onClick: () => setReport(r) },
          canDoctor && !isFinal && r.status !== 'Repeat Requested' && { group: 'Team', label: 'Remind lab (urgent)', onClick: () => runDoctorAction(r, 'expedite') },
          { group: 'Team', label: `${msgLabel}${counts[String(r.id)] ? ` (${counts[String(r.id)]})` : ''}`, onClick: () => setThreadFor(r) },
          canDoctor && r.status === 'Requested' && { group: 'Order', label: 'Cancel order', tone: 'danger', onClick: () => cancelOrder(r) },
        ]}
      />
    );
  }

  return (
    <>
      <div className="tabs">
        <button className={`tab-btn ${filter === 'todo' ? 'active' : ''}`} onClick={() => setFilter('todo')}>{canProcess ? 'To do' : 'In progress'} ({n('todo')})</button>
        <button className={`tab-btn ${filter === 'sent' ? 'active' : ''}`} onClick={() => setFilter('sent')}>{canProcess ? 'Sent, awaiting doctor' : 'Ready for review'} ({n('sent')})</button>
        <button className={`tab-btn ${filter === 'done' ? 'active' : ''}`} onClick={() => setFilter('done')}>Reviewed ({n('done')})</button>
        <button className={`tab-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>All ({requests.length})</button>
      </div>
      <div className="card">
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Request</th><th>Patient</th><th>Test</th><th>Result</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan="6" className="empty-cell">Nothing in this list.</td></tr>}
            {shown.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.request_no}</strong></td>
                <td><strong>{r.patient_name}</strong><div className="muted" style={{ fontSize: 11 }}>{r.mrn} · {r.visit_no}</div></td>
                <td>{r.test_name}<div className="muted" style={{ fontSize: 11 }}>{r.priority}{r.specimen_id ? ` · ${r.specimen_type} ${r.specimen_id}` : ''}</div>
                  {awaitingPayment(r) && r.status !== 'Verified' && <span className="badge badge-warning">Awaiting payment</span>}
                  {r.is_urgent_ping ? <span className="badge badge-danger" style={{ marginLeft: 4 }}>Doctor is waiting</span> : null}</td>
                <td>
                  {String(r.result_value || '').startsWith('Pending Verification') ? <span className="muted">Not verified yet</span> : r.result_value ? <strong>{r.result_value} {r.unit}</strong> : '-'}
                  {r.abnormal_flag && r.abnormal_flag !== 'Normal' && <span className="badge badge-warning" style={{ marginLeft: 4 }}>{r.abnormal_flag}</span>}
                  {Boolean(r.is_critical) && <span className="badge badge-danger" style={{ marginLeft: 4 }}>CRITICAL</span>}
                </td>
                <td>
                  <span className={`badge ${statusTone(r.status)}`}>{statusFor(r.status, canProcess ? 'lab' : 'doctor')}</span>
                  {r.doctor_review_notes && <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>Doctor: {r.doctor_review_notes}</div>}
                </td>
                <td className="row-actions">{rowActions(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>

      <Drawer
        isOpen={Boolean(editing)}
        onClose={() => setEditing(null)}
        width={720}
        title={editing ? editing.test_name : ''}
        subtitle={editing ? `${editing.request_no} · ${editing.patient_name} (${editing.mrn}) · ${editing.visit_no}` : ''}
        badge={editing && <span className={`badge ${statusTone(editing.status)}`}>{statusFor(editing.status, 'lab')}</span>}
        footer={editing && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" form="lab-form" className="btn btn-primary">{form.status === 'Verified' ? 'Verify & send to doctor' : 'Save update'}</button>
            <Modal isOpen={Boolean(docReview)} onClose={() => setDocReview(null)} title={docReview ? `${docReview.row.test_name} · ${docReview.row.request_no}` : ''}>
        {docReview && (
          <form onSubmit={(e) => { e.preventDefault(); runDoctorAction(docReview.row, docReview.action, docReview.note); }}>
            <div className="form-field" style={{ marginBottom: 10 }}>
              <label>Decision</label>
              <select className="select" value={docReview.action} onChange={(e) => setDocReview({ ...docReview, action: e.target.value })}>
                {docReview.row.status === 'Verified' && <option value="accept">Accept result (keep visit open)</option>}
                {docReview.row.status === 'Verified' && <option value="accept_and_close">Accept result &amp; close visit</option>}
                <option value="request_repeat">Request repeat test</option>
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
        )}
      >
        {editing && (
          <form id="lab-form" onSubmit={saveLab}>
            <div className="section"><Pipeline flow={LAB_FLOW} status={editing.status} /></div>
            {editing.doctor_review_status && (
              <div className={`review-banner ${editing.status === 'Repeat Requested' ? 'danger' : ''}`}>
                <span><strong>Doctor&apos;s feedback ({editing.doctor_review_status}):</strong> {editing.doctor_review_notes || 'No note'}</span>
              </div>
            )}
            {editing.clinical_notes && (
              <div className="alert-warning" style={{ marginBottom: 12 }}>
                <strong>Doctor&apos;s Clinical Indication:</strong> {editing.clinical_notes}
              </div>
            )}
              <div className="form-grid">
                <h4 className="form-section-title">Specimen</h4>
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
                <h4 className="form-section-title">Test and result</h4>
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
            </form>
        )}
        {editing && (
          <div className="section" style={{ marginTop: 16 }}>
            <h4>Messages with the doctor</h4>
            <Thread type="lab" id={editing.id} user={user} notify={notify} placeholder="e.g. Specimen was clotted, please recollect" />
          </div>
        )}
      </Drawer>

      <Modal isOpen={Boolean(threadFor)} onClose={() => setThreadFor(null)} title={threadFor ? `Messages · ${threadFor.request_no}` : ''} maxWidth={560}>
        {threadFor && <Thread type="lab" id={threadFor.id} user={user} notify={notify} />}
      </Modal>

      <Modal
        isOpen={Boolean(report)}
        onClose={() => setReport(null)}
        title={report ? `${clinicName} — Laboratory Report` : ''}
      >
        {report && (
          <>
            <p className="muted" style={{ marginTop: 0 }}>Request: {report.request_no} · Visit: {report.visit_no}</p>
            <p><strong>Patient:</strong> {report.patient_name} ({report.mrn})</p>
            <p><strong>Test:</strong> {report.test_name} {report.test_method ? `(${report.test_method})` : ''}</p>
            <p><strong>Specimen:</strong> {report.specimen_type} ({report.specimen_id || 'N/A'})</p>
            <p><strong>Result:</strong> <strong>{report.result_value || 'Pending'} {report.unit}</strong> ({report.abnormal_flag || 'Normal'}) {Boolean(report.is_critical) && <span className="badge badge-danger">CRITICAL</span>}</p>
            <p><strong>Reference Range:</strong> {report.reference_range || 'N/A'}</p>
            {report.lab_remarks && <p><strong>Comments:</strong> {report.lab_remarks}</p>}
            <p><strong>Status:</strong> {report.status} {report.verified_at ? `(Verified: ${report.verified_at})` : ''}</p>
            <div className="modal-actions no-print">
              <button className="btn btn-secondary" onClick={() => setReport(null)}>Close</button>
              <button className="btn btn-primary" onClick={() => printLabReport(report)}>Print Report</button>
            </div>
          </>
        )}
      </Modal>
      <Modal isOpen={Boolean(docReview)} onClose={() => setDocReview(null)} title={docReview ? `${docReview.row.test_name} · ${docReview.row.request_no}` : ''}>
        {docReview && (
          <form onSubmit={(e) => { e.preventDefault(); runDoctorAction(docReview.row, docReview.action, docReview.note); }}>
            <div className="form-field" style={{ marginBottom: 10 }}>
              <label>Decision</label>
              <select className="select" value={docReview.action} onChange={(e) => setDocReview({ ...docReview, action: e.target.value })}>
                {docReview.row.status === 'Verified' && <option value="accept">Accept result (keep visit open)</option>}
                {docReview.row.status === 'Verified' && <option value="accept_and_close">Accept result &amp; close visit</option>}
                <option value="request_repeat">Request repeat test</option>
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
