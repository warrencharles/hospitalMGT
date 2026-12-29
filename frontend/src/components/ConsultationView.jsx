import { useEffect, useState } from 'react';
import { useConfirm } from '../confirm.jsx';
import { apiFetch, hasPerm } from '../api.js';
import { escHtml, printDocument } from '../printDoc.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Modal from '../Modal.jsx';
import Drawer from '../Drawer.jsx';
import EmergencyPanel from './EmergencyPanel.jsx';
import ActionMenu from '../ActionMenu.jsx';
import Thread from '../Thread.jsx';
import { LAB_FLOW, RAD_FLOW, Pipeline, statusFor, statusTone } from '../statusFlow.jsx';

export default function ConsultationView({ user, notify, pendingVisitId, onClearPendingVisit }) {
  const confirm = useConfirm();
  const [queueTab, setQueueTab] = useState('active');
  const [workTab, setWorkTab] = useState('clinical');
  const [queue, setQueue] = useState([]);
  const [completedVisits, setCompletedVisits] = useState([]);
  const [allLabs, setAllLabs] = useState([]);
  const [allRads, setAllRads] = useState([]);
  const [allRxs, setAllRxs] = useState([]);
  const [activeVisit, setActiveVisit] = useState(null);
  const [existingCompleted, setExistingCompleted] = useState(false);
  const [amendmentReason, setAmendmentReason] = useState('');
  const [patientRecord, setPatientRecord] = useState(null);
  const [vitals, setVitals] = useState([]);
  const [subs, setSubs] = useState([]);
  const [results, setResults] = useState({ lab: [], rad: [] });
  const [visitRxs, setVisitRxs] = useState([]);
  const [viewReport, setViewReport] = useState(null);
  const [labServices, setLabServices] = useState([]);
  const [radServices, setRadServices] = useState([]);
  const [drugs, setDrugs] = useState([]);
  const [certOpen, setCertOpen] = useState(false);
  const [rxCart, setRxCart] = useState([]);
  const [review, setReview] = useState(null);
  const [threadFor, setThreadFor] = useState(null);
  const [commentCounts, setCommentCounts] = useState({ lab: {}, radiology: {} });

  const [form, setForm] = useState({
    chief_complaint: '',
    hpi: '',
    past_medical_history: '',
    family_history: '',
    drug_history: '',
    physical_exam: '',
    systemic_exam: '',
    diagnosis: '',
    secondary_diagnosis: '',
    icd10_code: '',
    treatment_plan: '',
    clinical_notes: '',
    follow_up_date: '',
    referral_notes: '',
    certificate_type: '',
    certificate_notes: '',
  });
  const [labServiceId, setLabServiceId] = useState('');
  const [radServiceId, setRadServiceId] = useState('');
  const [rxForm, setRxForm] = useState({
    drug_id: '',
    dosage: '1 tab',
    route: 'Oral',
    frequency: 'TDS (3x daily)',
    duration_days: 5,
    qty_prescribed: 15,
    instructions: 'After meals',
  });

  async function loadSubs() {
    try {
      setSubs((await apiFetch('/api/substitutions')).filter((s) => s.sub_status === 'Pending'));
    } catch {
      setSubs([]);
    }
  }

  async function decideSub(s, status) {
    const ok = await confirm({
      title: `${status === 'Approved' ? 'Approve' : 'Decline'} substitution?`,
      message: `${s.drug_name} → ${s.sub_drug_name} for ${s.patient_name}. Reason: ${s.sub_reason}`,
      confirmLabel: status === 'Approved' ? 'Approve' : 'Decline',
      tone: status === 'Approved' ? 'primary' : 'danger',
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/substitutions/${s.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      notify(`Substitution ${status.toLowerCase()}`);
      loadSubs();
    } catch (err) {
      notify(err.message);
    }
  }

  async function loadQueue() {
    loadSubs();
    try {
      const [encs, labs, rads, drgs, labReqs, radReqs, rxs] = await Promise.all([
        apiFetch('/api/encounters'),
        apiFetch('/api/services?category=Laboratory'),
        apiFetch('/api/services?category=Radiology'),
        apiFetch('/api/pharmacy/drugs'),
        apiFetch('/api/lab'),
        apiFetch('/api/radiology'),
        apiFetch('/api/pharmacy/prescriptions'),
      ]);
      setQueue(encs.filter((e) => e.status === 'Waiting Doctor' || e.status === 'In Consultation'));
      setCompletedVisits(encs.filter((e) => e.status === 'Completed'));
      setAllLabs(labReqs);
      setAllRads(radReqs);
      setAllRxs(rxs);
      if (activeVisit) {
        setResults({
          lab: labReqs.filter((r) => r.encounter_id === activeVisit.id),
          rad: radReqs.filter((r) => r.encounter_id === activeVisit.id),
        });
        setVisitRxs(rxs.filter((r) => r.encounter_id === activeVisit.id));
      }
      try {
        const [cl, cr] = await Promise.all([apiFetch('/api/comments?type=lab&counts=1'), apiFetch('/api/comments?type=radiology&counts=1')]);
        setCommentCounts({ lab: cl, radiology: cr });
      } catch { /* counts are optional */ }
      setLabServices(labs);
      setRadServices(rads);
      setDrugs(drgs);
      if (labs[0] && !labServiceId) setLabServiceId(String(labs[0].id));
      if (rads[0] && !radServiceId) setRadServiceId(String(rads[0].id));
      if (drgs[0] && !rxForm.drug_id) setRxForm((r) => ({ ...r, drug_id: String(drgs[0].id) }));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadQueue();
  }, []);

  useRealtimeSync(loadQueue);

  useEffect(() => {
    if (!pendingVisitId) return;
    const found = [...queue, ...completedVisits].find((v) => v.id === pendingVisitId);
    if (found) {
      openConsultation(found);
      onClearPendingVisit?.();
    } else {
      apiFetch('/api/encounters')
        .then((encs) => {
          const match = (encs || []).find((v) => v.id === pendingVisitId);
          if (match) openConsultation(match);
        })
        .catch(() => {})
        .finally(() => onClearPendingVisit?.());
    }
  }, [pendingVisitId, queue.length, completedVisits.length]);

  async function loadResults(encounterId) {
    try {
      const [lab, rad, rxs] = await Promise.all([
        apiFetch('/api/lab'),
        apiFetch('/api/radiology'),
        apiFetch('/api/pharmacy/prescriptions'),
      ]);
      setResults({
        lab: lab.filter((r) => r.encounter_id === encounterId),
        rad: rad.filter((r) => r.encounter_id === encounterId),
      });
      setVisitRxs(rxs.filter((r) => r.encounter_id === encounterId));
    } catch {
      setResults({ lab: [], rad: [] });
      setVisitRxs([]);
    }
  }

  async function acknowledge(kind, id) {
    try {
      await apiFetch(`/api/ack/${kind}/${id}`, { method: 'POST', body: '{}' });
      notify('Critical result acknowledged');
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
  }

  async function openConsultation(visit) {
    setActiveVisit(visit);
    setWorkTab('clinical');
    setAmendmentReason('');
    try {
      const [pat, vits, cons] = await Promise.all([
        apiFetch(`/api/patients/${visit.patient_id}`),
        apiFetch(`/api/nursing?encounter_id=${visit.id}`),
        apiFetch(`/api/consultations?encounter_id=${visit.id}`),
      ]);
      setPatientRecord(pat);
      setVitals(vits);
      loadResults(visit.id);
      const latest = Array.isArray(cons) && cons.length > 0 ? cons[0] : null;
      const isSigned = Array.isArray(cons) && cons.some((c) => c.status === 'Completed');
      setExistingCompleted(isSigned);
      setForm({
        chief_complaint: latest?.chief_complaint || visit.chief_reason || '',
        hpi: latest?.hpi || '',
        past_medical_history: latest?.past_medical_history || pat.chronic_conditions || '',
        family_history: latest?.family_history || '',
        drug_history: latest?.drug_history || '',
        physical_exam: latest?.physical_exam || '',
        systemic_exam: latest?.systemic_exam || '',
        diagnosis: latest?.diagnosis || '',
        secondary_diagnosis: latest?.secondary_diagnosis || '',
        icd10_code: latest?.icd10_code || '',
        treatment_plan: latest?.treatment_plan || '',
        clinical_notes: latest?.clinical_notes || '',
        follow_up_date: latest?.follow_up_date || '',
        referral_notes: latest?.referral_notes || '',
        certificate_type: latest?.certificate_type || '',
        certificate_notes: latest?.certificate_notes || '',
      });
    } catch (err) {
      notify(err.message);
    }
  }

  function applyResultToPlan(line) {
    setForm((prev) => ({
      ...prev,
      treatment_plan: prev.treatment_plan ? `${prev.treatment_plan}\n${line}` : line,
    }));
    setWorkTab('clinical');
    notify('Added finding to Treatment Plan');
  }

  async function saveConsultation(complete) {
    if (existingCompleted && !amendmentReason.trim()) {
      notify('Enter an amendment reason to save changes to a completed consultation.');
      return;
    }
    if (complete) {
      const open = [...results.lab, ...results.rad].filter((r) => !r.is_final).length;
      const ok = await confirm({
        title: existingCompleted ? 'Save clinical amendment?' : 'Complete this consultation?',
        message: open > 0
          ? `${open} investigation(s) still have no verified result. You can still review and respond to them later.`
          : 'The consultation will be signed and saved.',
        confirmLabel: existingCompleted ? 'Save Amendment' : 'Complete Consultation',
      });
      if (!ok) return;
    }
    try {
      await apiFetch('/api/consultations', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          amendment_reason: amendmentReason,
          encounter_id: activeVisit.id,
          complete_consultation: complete,
        }),
      });
      notify(existingCompleted ? 'Clinical amendment saved' : complete ? 'Consultation completed' : 'Consultation progress saved');
      if (complete) {
        setActiveVisit(null);
      } else {
        setAmendmentReason('');
      }
      loadQueue();
    } catch (err) {
      notify(err.message);
    }
  }

  async function orderLab() {
    if (!labServiceId) return;
    try {
      const res = await apiFetch('/api/lab', {
        method: 'POST',
        body: JSON.stringify({
          encounter_id: activeVisit.id,
          service_id: Number(labServiceId),
          priority: 'Routine',
          clinical_notes: form.diagnosis || form.chief_complaint,
        }),
      });
      notify(`Lab requested: ${res.request_no}`);
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
  }

  async function orderRadiology() {
    if (!radServiceId) return;
    try {
      const res = await apiFetch('/api/radiology', {
        method: 'POST',
        body: JSON.stringify({
          encounter_id: activeVisit.id,
          service_id: Number(radServiceId),
          clinical_notes: form.diagnosis || form.chief_complaint,
        }),
      });
      notify(`Imaging requested: ${res.request_no}`);
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
  }

  function addToCart() {
    const d = drugs.find((x) => String(x.id) === String(rxForm.drug_id));
    if (!d) return;
    if (!rxForm.dosage.trim() || !rxForm.frequency.trim()) {
      notify('Enter the dosage and frequency for this medicine.');
      return;
    }
    setRxCart((c) => [...c, { ...rxForm, drug_name: d.name, unit_price: Number(d.unit_price || 0), duration_days: Number(rxForm.duration_days), qty_prescribed: Number(rxForm.qty_prescribed) }]);
  }

  const cartTotal = rxCart.reduce((sum, i) => sum + i.unit_price * i.qty_prescribed, 0);

  async function sendPrescription() {
    if (rxCart.length === 0) return;
    const ok = await confirm({
      title: `Send ${rxCart.length} medicine${rxCart.length > 1 ? 's' : ''} to the pharmacy?`,
      message: `They go together as one prescription with one total of ${cartTotal.toLocaleString()}. You can still add more medicines to it until it is dispensed.`,
      confirmLabel: 'Send prescription',
    });
    if (!ok) return;
    try {
      const res = await apiFetch('/api/pharmacy/prescriptions', {
        method: 'POST',
        body: JSON.stringify({ encounter_id: activeVisit.id, items: rxCart.map((i) => ({ ...i, drug_id: Number(i.drug_id) })) }),
      });
      notify(`Prescription ${res.rx_no} sent to Pharmacy`);
      setRxCart([]);
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
  }

  async function cancelRx(rx) {
    const ok = await confirm({ title: `Cancel prescription ${rx.rx_no}?`, message: 'Only prescriptions that have not been dispensed or paid can be cancelled. Its unpaid invoice is removed.', confirmLabel: 'Cancel prescription', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/pharmacy/prescriptions/${rx.id}`, { method: 'DELETE' });
      notify('Prescription cancelled');
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
  }

  async function removeRxItem(rx, it) {
    const ok = await confirm({ title: `Remove ${it.drug_name}?`, message: 'It is taken off the prescription and the total is reduced.', confirmLabel: 'Remove', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/pharmacy/prescriptions/${rx.id}?action=remove_item`, { method: 'PATCH', body: JSON.stringify({ item_id: it.id }) });
      notify('Medicine removed');
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
  }

  async function cancelOrder(kind, row) {
    const name = kind === 'lab' ? row.test_name : row.exam_name;
    const ok = await confirm({ title: `Cancel ${name}?`, message: 'Only orders that have not started can be cancelled. The unpaid charge is removed.', confirmLabel: 'Cancel order', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/${kind === 'lab' ? 'lab' : 'radiology'}/${row.id}`, { method: 'DELETE' });
      notify('Order cancelled');
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
  }

  async function doctorAction(kind, row, action, note = '') {
    try {
      await apiFetch(`/api/${kind === 'lab' ? 'lab' : 'radiology'}/${row.id}`, { method: 'PATCH', body: JSON.stringify({ doctor_action: action, note }) });
      const msg = { expedite: 'Reminder sent', accept: 'Result accepted', accept_and_close: 'Result accepted and visit closed', request_repeat: 'Repeat requested' }[action] || 'Done';
      notify(msg);
      if (action === 'accept_and_close') setActiveVisit(null);
      else loadResults(activeVisit.id);
      loadQueue();
    } catch (err) {
      notify(err.message);
    }
  }

  async function submitReview(e) {
    e.preventDefault();
    const { kind, row, action, note } = review;
    if (action === 'request_repeat' && !note.trim()) {
      notify('Say why a repeat is needed.');
      return;
    }
    await doctorAction(kind, row, action, note.trim());
    setReview(null);
  }

  function printMedicalCertificate() {
    if (!activeVisit) return;
    const certType = form.certificate_type || 'Sick Leave';
    printDocument({
      title: `${certType} Certificate`,
      subtitle: `Visit ${activeVisit.visit_no} · Date ${new Date().toISOString().slice(0, 10)}`,
      bodyHtml: `
        <div class="kv-grid">
          <div><strong>Patient Name:</strong> ${escHtml(activeVisit.patient_name)}</div>
          <div><strong>MRN:</strong> ${escHtml(activeVisit.mrn)}</div>
          <div><strong>Visit Number:</strong> ${escHtml(activeVisit.visit_no)}</div>
          <div><strong>Certificate Type:</strong> ${escHtml(certType)}</div>
        </div>
        <h4>Clinical Findings &amp; Recommendation</h4>
        <div class="box">${escHtml(form.certificate_notes || form.treatment_plan || 'Examined at Jupiter Polyclinic.')}</div>
        <div class="sig-row">
          <div class="sig-box">Attending Clinician (${escHtml(user.full_name)})</div>
          <div class="sig-box">Official Clinic Stamp</div>
        </div>
      `,
    });
  }

  const unreviewedVisitIds = new Set([...allLabs, ...allRads].filter((r) => r.status === 'Verified' || r.status === 'Repeat Requested').map((r) => r.encounter_id));
  const needsReview = [...queue, ...completedVisits].filter((v) => unreviewedVisitIds.has(v.id));
  const listFor = { active: queue, review: needsReview, completed: completedVisits };
  const canWrite = hasPerm(user, 'consultation.write');

  function resultCard(kind, r) {
    const isLab = kind === 'lab';
    const name = isLab ? r.test_name : r.exam_name;
    const flow = isLab ? LAB_FLOW : RAD_FLOW;
    const ready = r.status === 'Verified' || r.status === 'Completed';
    const awaiting = r.status === 'Verified';
    const notStarted = r.status === 'Requested';
    const dept = isLab ? 'Laboratory' : 'Radiology';
    const count = commentCounts[isLab ? 'lab' : 'radiology']?.[String(r.id)] || 0;
    const items = [
      awaiting && canWrite && { group: 'Review', label: 'Accept result', hint: 'Keep the visit open', onClick: () => setReview({ kind, row: r, action: 'accept', note: '' }) },
      awaiting && canWrite && { group: 'Review', label: 'Accept and close visit', hint: 'Nothing more to do for this patient', onClick: () => setReview({ kind, row: r, action: 'accept_and_close', note: '' }) },
      ready && canWrite && { group: 'Review', label: 'Request repeat', hint: 'Ask the department to redo it', onClick: () => setReview({ kind, row: r, action: 'request_repeat', note: '' }) },
      ready && { group: 'Use this result', label: 'Add finding to treatment plan', onClick: () => applyResultToPlan(isLab ? `[Lab ${name}]: ${r.result_value} ${r.unit || ''} (${r.abnormal_flag || 'Normal'})` : `[Radiology ${name}]: ${r.impression || r.findings || ''}`) },
      ready && canWrite && { group: 'Use this result', label: 'Prescribe medicine', hint: 'Go to the prescription tab', onClick: () => setWorkTab('rx') },
      ready && canWrite && { group: 'Use this result', label: 'Order a follow-up test', onClick: () => document.getElementById('new-order')?.scrollIntoView({ behavior: 'smooth' }) },
      ready && { group: 'Report', label: 'View full report', onClick: () => setViewReport({ kind: isLab ? 'Laboratory' : 'Radiology', ...r }) },
      !ready && canWrite && r.status !== 'Repeat Requested' && { group: 'Team', label: `Remind ${dept.toLowerCase()} (urgent)`, onClick: () => doctorAction(kind, r, 'expedite', '') },
      { group: 'Team', label: `Message ${dept.toLowerCase()}${count ? ` (${count})` : ''}`, onClick: () => setThreadFor({ type: isLab ? 'lab' : 'radiology', id: r.id, title: `${name} · ${r.request_no}` }) },
      r.is_final && r.is_critical && !r.ack_at && canWrite && { group: 'Team', label: 'Acknowledge critical result', tone: 'danger', onClick: () => acknowledge(isLab ? 'lab' : 'radiology', r.id) },
      notStarted && canWrite && { group: 'Order', label: 'Cancel order', tone: 'danger', onClick: () => cancelOrder(kind, r) },
    ].filter(Boolean);
    const primary = awaiting && canWrite
      ? { label: 'Review result', onClick: () => setReview({ kind, row: r, action: 'accept', note: '' }) }
      : ready
        ? { label: 'View report', onClick: () => setViewReport({ kind: isLab ? 'Laboratory' : 'Radiology', ...r }) }
        : canWrite && r.status !== 'Repeat Requested' && r.status !== 'Rejected'
          ? { label: `Remind ${isLab ? 'lab' : 'radiology'}`, onClick: () => doctorAction(kind, r, 'expedite', '') }
          : { label: `Message ${dept.toLowerCase()}`, onClick: () => setThreadFor({ type: isLab ? 'lab' : 'radiology', id: r.id, title: `${name} · ${r.request_no}` }) };
    return (
      <div key={`${kind}${r.id}`} className="section" style={{ marginBottom: 12 }}>
        <div className="toolbar" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <strong>{name}</strong> <span className="muted" style={{ fontSize: 12 }}>· {dept} · {r.request_no}</span>
            <div style={{ marginTop: 4 }}>
              <span className={`badge ${statusTone(r.status)}`}>{statusFor(r.status)}</span>
              {r.is_urgent_ping ? <span className="badge badge-warning" style={{ marginLeft: 6 }}>Reminder sent</span> : null}
              {r.is_critical ? <span className="badge badge-danger" style={{ marginLeft: 6 }}>Critical</span> : null}
              {count > 0 && <span className="badge badge-muted" style={{ marginLeft: 6 }}>{count} message{count > 1 ? 's' : ''}</span>}
            </div>
          </div>
          <ActionMenu primary={primary} items={items} />
        </div>
        <div style={{ margin: '10px 0' }}><Pipeline flow={flow} status={r.status} /></div>
        {ready ? (
          <div className="review-banner" style={{ marginBottom: 0 }}>
            <div>
              {isLab
                ? <><strong>{r.result_value} {r.unit}</strong> ({r.abnormal_flag || 'Normal'}){r.reference_range ? <span className="muted"> · ref {r.reference_range}</span> : null}{r.lab_remarks ? <div className="muted" style={{ fontSize: 12 }}>{r.lab_remarks}</div> : null}</>
                : <>{r.impression || r.findings || 'Report available'}{r.image_path ? <> · <a href={r.image_path} target="_blank" rel="noreferrer">Open scan</a></> : null}</>}
              {r.doctor_review_status && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Your review: <strong>{r.doctor_review_status}</strong>{r.doctor_review_notes ? ` — ${r.doctor_review_notes}` : ''}</div>}
            </div>
          </div>
        ) : r.status === 'Repeat Requested' ? (
          <div className="review-banner warn" style={{ marginBottom: 0 }}>Repeat requested: {r.doctor_review_notes || 'no reason given'}. {dept} will redo it.</div>
        ) : (
          <div className="muted" style={{ fontSize: 13 }}>{r.status === 'Rejected' ? 'The specimen was rejected. Message the lab or order again.' : 'No result yet. You will be told here as soon as it is verified.'}</div>
        )}
      </div>
    );
  }

  const readyCountVisit = [...results.lab, ...results.rad].filter((r) => r.is_final).length;
  const toReview = [...results.lab, ...results.rad].filter((r) => r.status === 'Verified').length;

  return (
    <>
      <EmergencyPanel user={user} notify={notify} onChanged={() => (typeof loadAll === 'function' ? loadAll() : typeof loadQueue === 'function' ? loadQueue() : null)} />
      {subs.length > 0 && (
        <div className="card">
          <div className="card-header"><h3>Medicine Substitution Requests ({subs.length})</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Patient</th><th>Prescribed</th><th>Substitute</th><th>Reason</th><th>Pharmacist</th><th></th></tr></thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.patient_name}</strong><div className="muted" style={{ fontSize: 12 }}>{s.mrn} · {s.rx_no}</div></td>
                    <td>{s.drug_name}</td>
                    <td><strong>{s.sub_drug_name}</strong></td>
                    <td>{s.sub_reason}</td>
                    <td>{s.requested_by_name}</td>
                    <td className="row-actions">
                      <ActionMenu primary={{ label: 'Approve', onClick: () => decideSub(s, 'Approved') }} items={[{ label: 'Decline substitution', tone: 'danger', onClick: () => decideSub(s, 'Rejected') }]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="tabs">
        <button className={`tab-btn ${queueTab === 'active' ? 'active' : ''}`} onClick={() => setQueueTab('active')}>Active Queue ({queue.length})</button>
        <button className={`tab-btn ${queueTab === 'review' ? 'active' : ''}`} onClick={() => setQueueTab('review')}>Results to Review ({needsReview.length})</button>
        <button className={`tab-btn ${queueTab === 'completed' ? 'active' : ''}`} onClick={() => setQueueTab('completed')}>Completed Visits ({completedVisits.length})</button>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Visit</th><th>Patient</th><th>Reason</th><th>Investigations</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {listFor[queueTab].length === 0 ? (
                <tr><td colSpan="6" className="empty-cell">{queueTab === 'review' ? 'No results are waiting for your review.' : 'No visits in this list.'}</td></tr>
              ) : (
                listFor[queueTab].map((v) => {
                  const vAll = [...allLabs, ...allRads].filter((x) => x.encounter_id === v.id);
                  const ready = vAll.filter((x) => x.is_final).length;
                  const pending = vAll.filter((x) => !x.is_final).length;
                  const toRev = vAll.filter((x) => x.status === 'Verified' || x.status === 'Repeat Requested').length;
                  return (
                    <tr key={v.id}>
                      <td><strong>{v.visit_no}</strong></td>
                      <td><strong>{v.patient_name}</strong><div className="muted" style={{ fontSize: 11 }}>{v.mrn}</div></td>
                      <td>{v.chief_reason || '-'}</td>
                      <td>
                        {toRev > 0 && <span className="badge badge-info" style={{ marginRight: 4 }}>{toRev} to review</span>}
                        {ready - toRev > 0 && <span className="badge badge-success" style={{ marginRight: 4 }}>{ready - toRev} reviewed</span>}
                        {pending > 0 && <span className="badge badge-warning">{pending} in progress</span>}
                        {vAll.length === 0 && <span className="muted">None</span>}
                      </td>
                      <td><span className={`badge ${v.status === 'Completed' ? 'badge-success' : 'badge-warning'}`}>{v.status}</span></td>
                      <td className="row-actions">
                        {canWrite && (
                          <ActionMenu
                            primary={{ label: v.status === 'Completed' ? (toRev > 0 ? 'Review results' : 'Review / Amend') : toRev > 0 ? 'Review results' : 'Open consultation', onClick: () => { openConsultation(v); if (toRev > 0) setWorkTab('results'); } }}
                            items={[
                              { group: 'Open at', label: 'Clinical notes', onClick: () => openConsultation(v) },
                              { group: 'Open at', label: 'Orders and results', onClick: () => { openConsultation(v); setWorkTab('results'); } },
                              { group: 'Open at', label: 'Prescription', onClick: () => { openConsultation(v); setWorkTab('rx'); } },
                            ]}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Drawer
        isOpen={Boolean(activeVisit)}
        onClose={() => setActiveVisit(null)}
        width={980}
        title={activeVisit ? `${activeVisit.patient_name}` : ''}
        subtitle={activeVisit ? `${activeVisit.mrn} · ${activeVisit.visit_no}${activeVisit.chief_reason ? ` · ${activeVisit.chief_reason}` : ''}` : ''}
        badge={activeVisit && (
          <>
            <span className={`badge ${activeVisit.approval_status === 'Approved' ? 'badge-success' : 'badge-warning'}`}>Payment {activeVisit.approval_status === 'Approved' ? 'cleared' : 'not yet cleared'}</span>
            {existingCompleted && <span className="badge badge-info">Signed</span>}
          </>
        )}
        footer={activeVisit && (
          <>
            <button className="btn btn-secondary" onClick={() => setCertOpen(true)}>Medical certificate</button>
            <button className="btn btn-secondary" onClick={() => setActiveVisit(null)}>Close</button>
            {!existingCompleted && <button className="btn btn-secondary" onClick={() => saveConsultation(false)}>Save progress</button>}
            <button className="btn btn-primary" onClick={() => saveConsultation(true)}>{existingCompleted ? 'Save clinical amendment' : 'Complete consultation'}</button>
          </>
        )}
      >
        {activeVisit && (
          <>
            {patientRecord?.allergies && patientRecord.allergies !== 'None' && <div className="alert-error"><strong>Allergies:</strong> {patientRecord.allergies}</div>}
            {vitals.length > 0 && (
              <div className="alert-warning">
                <strong>Nursing vitals:</strong> BP {vitals[0].bp_systolic}/{vitals[0].bp_diastolic} · Pulse {vitals[0].pulse_rate} · Temp {vitals[0].temperature}°C · SpO2 {vitals[0].spo2}% · BMI {vitals[0].bmi} · Triage {vitals[0].triage_category}
              </div>
            )}
            {toReview > 0 && (
              <div className="review-banner">
                <span><strong>{toReview}</strong> result{toReview > 1 ? 's are' : ' is'} ready for your review.</span>
                <button className="btn btn-primary btn-sm" onClick={() => setWorkTab('results')}>Go to results</button>
              </div>
            )}

            <div className="consult-tabs-bar">
              <div className="tabs" style={{ marginBottom: 0 }}>
                <button className={`tab-btn ${workTab === 'clinical' ? 'active' : ''}`} onClick={() => setWorkTab('clinical')}>1. Clinical notes</button>
                <button className={`tab-btn ${workTab === 'results' ? 'active' : ''}`} onClick={() => setWorkTab('results')}>2. Orders &amp; results ({readyCountVisit}/{results.lab.length + results.rad.length} ready)</button>
                <button className={`tab-btn ${workTab === 'rx' ? 'active' : ''}`} onClick={() => setWorkTab('rx')}>3. Prescription ({visitRxs.length + (rxCart.length ? 1 : 0)})</button>
                <button className={`tab-btn ${workTab === 'msgs' ? 'active' : ''}`} onClick={() => setWorkTab('msgs')}>4. Visit messages</button>
              </div>
            </div>

            {workTab === 'clinical' && (
              <div className="section">
                <div className="form-grid">
                  <div className="form-field"><label>Chief complaint</label><input className="input" value={form.chief_complaint} onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })} /></div>
                  <div className="form-field"><label>ICD-10 code</label><input className="input" placeholder="e.g. J06.9" value={form.icd10_code} onChange={(e) => setForm({ ...form, icd10_code: e.target.value })} /></div>
                  <div className="form-field"><label>Primary diagnosis</label><input className="input" value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} /></div>
                  <div className="form-field"><label>Secondary diagnosis</label><input className="input" value={form.secondary_diagnosis} onChange={(e) => setForm({ ...form, secondary_diagnosis: e.target.value })} /></div>
                  <div className="form-field full"><label>History of present illness</label><textarea className="textarea" rows="2" value={form.hpi} onChange={(e) => setForm({ ...form, hpi: e.target.value })} /></div>
                  <div className="form-field"><label>Past medical history</label><input className="input" value={form.past_medical_history} onChange={(e) => setForm({ ...form, past_medical_history: e.target.value })} /></div>
                  <div className="form-field"><label>Family / drug history</label><input className="input" value={form.family_history} onChange={(e) => setForm({ ...form, family_history: e.target.value })} /></div>
                  <div className="form-field"><label>General examination</label><textarea className="textarea" rows="2" value={form.physical_exam} onChange={(e) => setForm({ ...form, physical_exam: e.target.value })} /></div>
                  <div className="form-field"><label>Systemic examination</label><textarea className="textarea" rows="2" value={form.systemic_exam} onChange={(e) => setForm({ ...form, systemic_exam: e.target.value })} /></div>
                  <div className="form-field full"><label>Treatment plan &amp; clinical notes</label><textarea className="textarea" rows="4" value={form.treatment_plan} onChange={(e) => setForm({ ...form, treatment_plan: e.target.value })} /></div>
                  <div className="form-field"><label>Follow-up date</label><input type="date" className="input" value={form.follow_up_date} onChange={(e) => setForm({ ...form, follow_up_date: e.target.value })} /></div>
                  <div className="form-field"><label>Referral facility / department</label><input className="input" value={form.referral_notes} onChange={(e) => setForm({ ...form, referral_notes: e.target.value })} /></div>
                  {existingCompleted && (
                    <div className="form-field full">
                      <label>Amendment reason * (required to change a signed consultation)</label>
                      <input className="input" placeholder="e.g. Diagnosis updated after lab results" value={amendmentReason} onChange={(e) => setAmendmentReason(e.target.value)} />
                    </div>
                  )}
                </div>
              </div>
            )}

            {workTab === 'results' && (
              <>
                <div className="section" id="new-order">
                  <h4>New order</h4>
                  <div className="form-grid">
                    <div className="toolbar">
                      <select className="select" style={{ flex: 1 }} value={labServiceId} onChange={(e) => setLabServiceId(e.target.value)}>
                        {labServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      <button className="btn btn-primary btn-sm" type="button" onClick={orderLab}>Order lab test</button>
                    </div>
                    <div className="toolbar">
                      <select className="select" style={{ flex: 1 }} value={radServiceId} onChange={(e) => setRadServiceId(e.target.value)}>
                        {radServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      <button className="btn btn-primary btn-sm" type="button" onClick={orderRadiology}>Order imaging</button>
                    </div>
                  </div>
                </div>
                {results.lab.length === 0 && results.rad.length === 0 && <div className="empty-state">No lab or imaging orders for this visit yet.</div>}
                {results.lab.map((r) => resultCard('lab', r))}
                {results.rad.map((r) => resultCard('radiology', r))}
              </>
            )}

            {workTab === 'rx' && (
              <>
                <div className="section rx-cart">
                  <h4>Add medicines</h4>
                  <div className="form-grid" style={{ gap: 10 }}>
                    <div className="form-field full"><label>Medicine</label>
                      <select className="select" value={rxForm.drug_id} onChange={(e) => setRxForm({ ...rxForm, drug_id: e.target.value })}>
                        {drugs.map((d) => <option key={d.id} value={d.id}>{d.name} · {Number(d.unit_price || 0).toLocaleString()} each · stock {d.total_stock}</option>)}
                      </select>
                    </div>
                    <div className="form-field"><label>Route</label>
                      <select className="select" value={rxForm.route} onChange={(e) => setRxForm({ ...rxForm, route: e.target.value })}>
                        <option value="Oral">Oral</option><option value="IV">IV</option><option value="IM">IM</option><option value="Topical">Topical</option>
                      </select>
                    </div>
                    <div className="form-field"><label>Dosage</label><input className="input" placeholder="e.g. 1 tab" value={rxForm.dosage} onChange={(e) => setRxForm({ ...rxForm, dosage: e.target.value })} /></div>
                    <div className="form-field"><label>Frequency</label><input className="input" placeholder="e.g. TDS (3x daily)" value={rxForm.frequency} onChange={(e) => setRxForm({ ...rxForm, frequency: e.target.value })} /></div>
                    <div className="form-field"><label>Days</label><input type="number" min="1" className="input" value={rxForm.duration_days} onChange={(e) => setRxForm({ ...rxForm, duration_days: e.target.value })} /></div>
                    <div className="form-field"><label>Quantity to dispense</label><input type="number" min="1" className="input" value={rxForm.qty_prescribed} onChange={(e) => setRxForm({ ...rxForm, qty_prescribed: e.target.value })} /></div>
                  </div>
                  <div style={{ marginTop: 12 }}><button className="btn btn-secondary" type="button" onClick={addToCart}>+ Add to list</button></div>

                  {rxCart.length > 0 && (
                    <div style={{ marginTop: 14 }}>
                      <h4>To send ({rxCart.length})</h4>
                      <div className="table-wrap">
                        <table>
                          <thead><tr><th>Medicine</th><th>Dose</th><th>Qty</th><th>Amount</th><th></th></tr></thead>
                          <tbody>
                            {rxCart.map((i, idx) => (
                              <tr key={idx}>
                                <td><strong>{i.drug_name}</strong><div className="muted" style={{ fontSize: 12 }}>{i.route} · {i.duration_days} days</div></td>
                                <td>{i.dosage} {i.frequency}</td>
                                <td>{i.qty_prescribed}</td>
                                <td>{(i.unit_price * i.qty_prescribed).toLocaleString()}</td>
                                <td><button className="link-btn" onClick={() => setRxCart((c) => c.filter((_, k) => k !== idx))}>Remove</button></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="total-row"><span>Total due for this prescription</span><span>{cartTotal.toLocaleString()}</span></div>
                      <div style={{ marginTop: 10 }}><button className="btn btn-primary" type="button" onClick={sendPrescription}>Send all {rxCart.length} to pharmacy</button></div>
                    </div>
                  )}
                </div>

                <div className="section">
                  <h4>Sent to pharmacy</h4>
                  {visitRxs.length === 0 && <div className="empty-state">Nothing sent yet.</div>}
                  {visitRxs.map((rx) => (
                    <div key={rx.id} style={{ marginBottom: 14 }}>
                      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
                        <div><strong>{rx.rx_no}</strong> <span className={`badge ${rx.status === 'Fully dispensed' || rx.status === 'Dispensed' ? 'badge-success' : 'badge-warning'}`}>{rx.status}</span>
                          {Number(rx.charge_balance) > 0.01 ? <span className="badge badge-warning" style={{ marginLeft: 6 }}>Unpaid {Number(rx.charge_balance).toLocaleString()}</span> : rx.charge_total ? <span className="badge badge-success" style={{ marginLeft: 6 }}>Paid</span> : null}
                        </div>
                        <ActionMenu items={[
                          { group: 'Team', label: 'Message pharmacist', onClick: () => setThreadFor({ type: 'prescription', id: rx.id, title: rx.rx_no }) },
                          rx.status === 'Pending' && { group: 'Prescription', label: 'Cancel whole prescription', tone: 'danger', onClick: () => cancelRx(rx) },
                        ]} />
                      </div>
                      <div className="table-wrap">
                        <table>
                          <tbody>
                            {(rx.items || []).map((it) => (
                              <tr key={it.id}>
                                <td><strong>{it.drug_name}</strong>{it.original_drug_name ? <span className="muted"> (replaced {it.original_drug_name})</span> : null}<div className="muted" style={{ fontSize: 12 }}>{it.dosage} {it.frequency} · {it.duration_days} days</div></td>
                                <td>{it.qty_dispensed || 0}/{it.qty_prescribed}</td>
                                <td>{(Number(it.unit_price || 0) * it.qty_prescribed).toLocaleString()}</td>
                                <td>{rx.status === 'Pending' && (rx.items || []).length > 1 && <button className="link-btn" onClick={() => removeRxItem(rx, it)}>Remove</button>}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="total-row"><span>Total due</span><span>{Number(rx.charge_total || 0).toLocaleString()}</span></div>
                      {rx.status === 'Pending' && <div className="hint">Need another medicine? Add it above and send. It joins this prescription and the same bill until the pharmacy dispenses.</div>}
                    </div>
                  ))}
                </div>
              </>
            )}

            {workTab === 'msgs' && (
              <div className="section">
                <h4>Messages about this visit (reception, nursing, doctor)</h4>
                <Thread type="visit" id={activeVisit.id} user={user} notify={notify} placeholder="e.g. Patient has gone to the lab" />
              </div>
            )}
          </>
        )}
      </Drawer>

      <Modal isOpen={Boolean(review)} onClose={() => setReview(null)} title="Review result" maxWidth={520}>
        {review && (
          <form onSubmit={submitReview}>
            <p className="hint" style={{ marginTop: 0 }}><strong>{review.kind === 'lab' ? review.row.test_name : review.row.exam_name}</strong> · {review.row.request_no}</p>
            {[
              ['accept', 'Accept result', 'Result reviewed. The visit stays open for more work.'],
              ['accept_and_close', 'Accept and close visit', 'Nothing more is needed. The visit is closed.'],
              ['request_repeat', 'Request a repeat', 'Send it back. A reason is required.'],
            ].map(([val, label, desc]) => (
              <label key={val} className={`review-banner option-row ${review.action === val ? '' : 'warn'}`}>
                <input type="radio" name="act" checked={review.action === val} onChange={() => setReview({ ...review, action: val })} />
                <span><strong>{label}</strong><div className="muted" style={{ fontSize: 12 }}>{desc}</div></span>
              </label>
            ))}
            <div className="form-field">
              <label>Note {review.action === 'request_repeat' ? '*' : '(optional)'}</label>
              <textarea className="textarea" rows="2" value={review.note} onChange={(e) => setReview({ ...review, note: e.target.value })} placeholder="Visible to the lab / radiology team" />
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setReview(null)}>Cancel</button>
              <button type="submit" className={`btn ${review.action === 'request_repeat' ? 'btn-danger' : 'btn-primary'}`}>Confirm</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={Boolean(threadFor)} onClose={() => setThreadFor(null)} title={threadFor ? `Messages · ${threadFor.title}` : ''} maxWidth={560}>
        {threadFor && <Thread type={threadFor.type} id={threadFor.id} user={user} notify={notify} />}
      </Modal>

      <Modal isOpen={Boolean(viewReport)} onClose={() => setViewReport(null)} title={viewReport ? `${viewReport.kind} report — ${viewReport.request_no}` : ''}>
        {viewReport && (
          <>
            <p><strong>Patient:</strong> {activeVisit?.patient_name} ({activeVisit?.mrn})</p>
            {viewReport.kind === 'Laboratory' ? (
              <>
                <p><strong>Test:</strong> {viewReport.test_name} {viewReport.test_method ? `(${viewReport.test_method})` : ''}</p>
                <p><strong>Result:</strong> <strong>{viewReport.result_value} {viewReport.unit}</strong> ({viewReport.abnormal_flag || 'Normal'})</p>
                <p><strong>Reference range:</strong> {viewReport.reference_range || 'N/A'}</p>
                {viewReport.lab_remarks && <p><strong>Comments:</strong> {viewReport.lab_remarks}</p>}
              </>
            ) : (
              <>
                <p><strong>Examination:</strong> {viewReport.exam_name} ({viewReport.modality})</p>
                <p><strong>Findings:</strong> {viewReport.findings || '-'}</p>
                <p><strong>Impression:</strong> {viewReport.impression || viewReport.report_text || '-'}</p>
                {viewReport.image_path && <p><a href={viewReport.image_path} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">Open attached scan</a></p>}
              </>
            )}
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setViewReport(null)}>Close</button>
            </div>
          </>
        )}
      </Modal>

      <Modal isOpen={certOpen} onClose={() => setCertOpen(false)} title="JUPITER POLYCLINIC — Medical Certificate">
        {activeVisit && (
          <>
            <p><strong>Patient:</strong> {activeVisit.patient_name} ({activeVisit.mrn}) · Visit {activeVisit.visit_no}</p>
            <div className="form-field" style={{ marginBottom: 10 }}>
              <label>Certificate type</label>
              <select className="select" value={form.certificate_type} onChange={(e) => setForm({ ...form, certificate_type: e.target.value })}>
                <option value="Sick Leave">Sick leave certificate</option>
                <option value="Medical Fitness">Medical fitness certificate</option>
                <option value="Attendance">Clinic attendance note</option>
              </select>
            </div>
            <div className="form-field" style={{ marginBottom: 10 }}>
              <label>Clinical findings / recommendation</label>
              <textarea className="textarea" rows="3" value={form.certificate_notes} onChange={(e) => setForm({ ...form, certificate_notes: e.target.value })} />
            </div>
            <div className="modal-actions no-print">
              <button className="btn btn-secondary" onClick={() => setCertOpen(false)}>Close</button>
              <button className="btn btn-primary" onClick={() => printMedicalCertificate()}>Print certificate</button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
