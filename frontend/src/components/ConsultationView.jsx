import { useEffect, useState } from 'react';
import { useConfirm } from '../confirm.jsx';
import { apiFetch, hasPerm } from '../api.js';
import { escHtml, printDocument } from '../printDoc.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Modal from '../Modal.jsx';

export default function ConsultationView({ user, notify }) {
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

  async function sendPrescription() {
    if (!rxForm.drug_id) return;
    try {
      const res = await apiFetch('/api/pharmacy/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          encounter_id: activeVisit.id,
          items: [{
            ...rxForm,
            drug_id: Number(rxForm.drug_id),
            duration_days: Number(rxForm.duration_days),
            qty_prescribed: Number(rxForm.qty_prescribed),
          }],
        }),
      });
      notify(`Prescription sent to Pharmacy: ${res.rx_no}`);
      loadResults(activeVisit.id);
    } catch (err) {
      notify(err.message);
    }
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

  // Dedicated Consultation Workspace (opens in place of the queue instead of below it)
  if (activeVisit) {
    const readyCount = [...results.lab, ...results.rad].filter((r) => r.is_final).length;
    return (
      <>
        <div className="card">
          <div className="card-header">
            <div className="toolbar">
              <button className="btn btn-secondary btn-sm" onClick={() => setActiveVisit(null)}>
                ← Back to Queue
              </button>
              <div>
                <h3 style={{ margin: 0 }}>
                  {activeVisit.patient_name} ({activeVisit.mrn} · {activeVisit.visit_no})
                </h3>
                <span className={`badge ${activeVisit.approval_status === 'Approved' ? 'badge-success' : 'badge-warning'}`} style={{ marginTop: 4 }}>
                  Payment {activeVisit.approval_status === 'Approved' ? 'cleared' : 'not yet cleared'}
                </span>
                {existingCompleted && (
                  <span className="badge badge-info" style={{ marginLeft: 6 }}>Signed Consultation</span>
                )}
              </div>
            </div>
            <div className="toolbar">
              <button className="btn btn-secondary btn-sm" onClick={() => setCertOpen(true)}>Medical Certificate</button>
            </div>
          </div>

          {vitals.length > 0 && (
            <div className="alert-warning">
              <strong>Nursing Vitals:</strong> BP {vitals[0].bp_systolic}/{vitals[0].bp_diastolic} · Pulse {vitals[0].pulse_rate} · Temp {vitals[0].temperature}°C · SpO2 {vitals[0].spo2}% · BMI {vitals[0].bmi} · Triage: <strong>{vitals[0].triage_category}</strong>
            </div>
          )}

          {patientRecord?.allergies && patientRecord.allergies !== 'None' && (
            <div className="alert-error"><strong>Allergies:</strong> {patientRecord.allergies}</div>
          )}

          <div className="tabs">
            <button className={`tab-btn ${workTab === 'clinical' ? 'active' : ''}`} onClick={() => setWorkTab('clinical')}>
              1. Clinical Notes &amp; Diagnosis
            </button>
            <button className={`tab-btn ${workTab === 'results' ? 'active' : ''}`} onClick={() => setWorkTab('results')}>
              2. Lab &amp; Radiology Results ({readyCount} Ready / {results.lab.length + results.rad.length} Total)
            </button>
            <button className={`tab-btn ${workTab === 'orders' ? 'active' : ''}`} onClick={() => setWorkTab('orders')}>
              3. Order Tests &amp; Prescribe ({visitRxs.length} Rx)
            </button>
          </div>

          {workTab === 'clinical' && (
            <>
              <div className="form-grid" style={{ marginBottom: 14 }}>
                <div className="form-field"><label>Chief Complaint</label><input className="input" value={form.chief_complaint} onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })} /></div>
                <div className="form-field"><label>ICD-10 Code</label><input className="input" placeholder="e.g. J06.9" value={form.icd10_code} onChange={(e) => setForm({ ...form, icd10_code: e.target.value })} /></div>
                <div className="form-field"><label>Primary Diagnosis</label><input className="input" value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} /></div>
                <div className="form-field"><label>Secondary Diagnosis</label><input className="input" value={form.secondary_diagnosis} onChange={(e) => setForm({ ...form, secondary_diagnosis: e.target.value })} /></div>
                <div className="form-field full"><label>History of Present Illness (HPI)</label><textarea className="textarea" rows="2" value={form.hpi} onChange={(e) => setForm({ ...form, hpi: e.target.value })} /></div>
                <div className="form-field"><label>Past Medical History</label><input className="input" value={form.past_medical_history} onChange={(e) => setForm({ ...form, past_medical_history: e.target.value })} /></div>
                <div className="form-field"><label>Family / Drug History</label><input className="input" value={form.family_history} onChange={(e) => setForm({ ...form, family_history: e.target.value })} /></div>
                <div className="form-field"><label>General Physical Examination</label><textarea className="textarea" rows="2" value={form.physical_exam} onChange={(e) => setForm({ ...form, physical_exam: e.target.value })} /></div>
                <div className="form-field"><label>Systemic Exam (CVS/Resp/Abd/Neuro)</label><textarea className="textarea" rows="2" value={form.systemic_exam} onChange={(e) => setForm({ ...form, systemic_exam: e.target.value })} /></div>
                <div className="form-field full"><label>Treatment Plan &amp; Clinical Notes</label><textarea className="textarea" rows="3" value={form.treatment_plan} onChange={(e) => setForm({ ...form, treatment_plan: e.target.value })} /></div>
                <div className="form-field"><label>Follow-up Date</label><input type="date" className="input" value={form.follow_up_date} onChange={(e) => setForm({ ...form, follow_up_date: e.target.value })} /></div>
                <div className="form-field"><label>Referral Facility / Department</label><input className="input" value={form.referral_notes} onChange={(e) => setForm({ ...form, referral_notes: e.target.value })} /></div>
                {existingCompleted && (
                  <div className="form-field full">
                    <label>Clinical Amendment Reason * (required to save changes to a completed consultation)</label>
                    <input className="input" placeholder="e.g., Updated diagnosis and prescription after lab/radiology results" value={amendmentReason} onChange={(e) => setAmendmentReason(e.target.value)} />
                  </div>
                )}
              </div>

              <div className="toolbar">
                {!existingCompleted && (
                  <button className="btn btn-secondary" onClick={() => saveConsultation(false)}>Save Progress</button>
                )}
                <button className="btn btn-primary" onClick={() => saveConsultation(true)}>
                  {existingCompleted ? 'Save Clinical Amendment' : 'Complete Consultation'}
                </button>
                <button className="btn btn-accent" type="button" onClick={() => setWorkTab('orders')}>
                  Go to Prescribe / Order Tests →
                </button>
              </div>
            </>
          )}

          {workTab === 'results' && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Request</th><th>Department</th><th>Status</th><th>Verified Findings</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {results.lab.length === 0 && results.rad.length === 0 ? (
                    <tr><td colSpan="5" className="empty-cell">No lab or radiology investigations ordered for this visit.</td></tr>
                  ) : (
                    <>
                      {results.lab.map((r) => (
                        <tr key={`l${r.id}`}>
                          <td><strong>{r.test_name}</strong><div className="muted" style={{ fontSize: 12 }}>{r.request_no}</div></td>
                          <td>Laboratory</td>
                          <td><span className={`badge ${r.is_final ? 'badge-success' : 'badge-warning'}`}>{r.status}</span></td>
                          <td>
                            {r.is_final
                              ? <><strong>{r.result_value} {r.unit}</strong> ({r.abnormal_flag || 'Normal'}) {r.is_critical ? <span className="badge badge-danger">Critical</span> : null}</>
                              : <span className="muted">Pending verification</span>}
                          </td>
                          <td>
                            <div className="toolbar">
                              {r.is_final && (
                                <>
                                  <button className="btn btn-secondary btn-sm" onClick={() => setViewReport({ kind: 'Laboratory', ...r })}>View Report</button>
                                  <button className="btn btn-primary btn-sm" onClick={() => applyResultToPlan(`[Lab ${r.test_name}]: ${r.result_value} ${r.unit || ''} (${r.abnormal_flag || 'Normal'})`)}>
                                    Add to Plan
                                  </button>
                                  <button className="btn btn-accent btn-sm" onClick={() => setWorkTab('orders')}>Prescribe</button>
                                </>
                              )}
                              {r.is_final && r.is_critical && !r.ack_at ? (
                                <button className="btn btn-danger btn-sm" onClick={() => acknowledge('lab', r.id)}>Acknowledge</button>
                              ) : r.ack_at ? <span className="muted">Acknowledged</span> : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {results.rad.map((r) => (
                        <tr key={`r${r.id}`}>
                          <td><strong>{r.exam_name}</strong><div className="muted" style={{ fontSize: 12 }}>{r.request_no}</div></td>
                          <td>Radiology</td>
                          <td><span className={`badge ${r.is_final ? 'badge-success' : 'badge-warning'}`}>{r.status}</span></td>
                          <td>
                            {r.is_final
                              ? <>{r.impression || r.findings || 'Report available'} {r.is_critical ? <span className="badge badge-danger">Critical</span> : null}</>
                              : <span className="muted">Pending verification</span>}
                          </td>
                          <td>
                            <div className="toolbar">
                              {r.is_final && (
                                <>
                                  <button className="btn btn-secondary btn-sm" onClick={() => setViewReport({ kind: 'Radiology', ...r })}>View Report</button>
                                  <button className="btn btn-primary btn-sm" onClick={() => applyResultToPlan(`[Radiology ${r.exam_name}]: ${r.impression || r.findings || ''}`)}>
                                    Add to Plan
                                  </button>
                                  <button className="btn btn-accent btn-sm" onClick={() => setWorkTab('orders')}>Prescribe</button>
                                </>
                              )}
                              {r.is_final && r.is_critical && !r.ack_at ? (
                                <button className="btn btn-danger btn-sm" onClick={() => acknowledge('radiology', r.id)}>Acknowledge</button>
                              ) : r.ack_at ? <span className="muted">Acknowledged</span> : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {workTab === 'orders' && (
            <div className="form-grid">
              <div className="card" style={{ marginBottom: 0 }}>
                <h4 style={{ marginTop: 0 }}>Order Lab &amp; Radiology</h4>
                <div className="toolbar" style={{ marginBottom: 10 }}>
                  <select className="select" style={{ flex: 1 }} value={labServiceId} onChange={(e) => setLabServiceId(e.target.value)}>
                    {labServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <button className="btn btn-accent btn-sm" type="button" onClick={orderLab}>+ Request Lab</button>
                </div>
                <div className="toolbar">
                  <select className="select" style={{ flex: 1 }} value={radServiceId} onChange={(e) => setRadServiceId(e.target.value)}>
                    {radServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <button className="btn btn-accent btn-sm" type="button" onClick={orderRadiology}>+ Request Imaging</button>
                </div>
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <h4 style={{ marginTop: 0 }}>Prescribe Medication (Sent to Pharmacy)</h4>
                <div className="form-grid" style={{ gap: 8 }}>
                  <select className="select" value={rxForm.drug_id} onChange={(e) => setRxForm({ ...rxForm, drug_id: e.target.value })}>
                    {drugs.map((d) => <option key={d.id} value={d.id}>{d.name} (Stock: {d.total_stock})</option>)}
                  </select>
                  <select className="select" value={rxForm.route} onChange={(e) => setRxForm({ ...rxForm, route: e.target.value })}>
                    <option value="Oral">Oral</option>
                    <option value="IV">IV</option>
                    <option value="IM">IM</option>
                    <option value="Topical">Topical</option>
                  </select>
                  <input className="input" placeholder="Dosage (e.g. 1 tab)" value={rxForm.dosage} onChange={(e) => setRxForm({ ...rxForm, dosage: e.target.value })} />
                  <input className="input" placeholder="Frequency (e.g. TDS)" value={rxForm.frequency} onChange={(e) => setRxForm({ ...rxForm, frequency: e.target.value })} />
                  <input type="number" min="1" className="input" placeholder="Days" value={rxForm.duration_days} onChange={(e) => setRxForm({ ...rxForm, duration_days: e.target.value })} />
                  <input type="number" min="1" className="input" placeholder="Qty" value={rxForm.qty_prescribed} onChange={(e) => setRxForm({ ...rxForm, qty_prescribed: e.target.value })} />
                </div>
                <button className="btn btn-primary btn-sm" style={{ marginTop: 10 }} type="button" onClick={sendPrescription}>
                  + Send Prescription to Pharmacy
                </button>

                {visitRxs.length > 0 && (
                  <div style={{ marginTop: 12, fontSize: 12 }}>
                    <strong>Prescriptions for this Visit:</strong>
                    {visitRxs.map((rx) => (
                      <div key={rx.id} style={{ marginTop: 4 }}>
                        <span className="badge badge-info">{rx.rx_no}</span>{' '}
                        {(rx.items || []).map((it) => `${it.drug_name} (${it.qty_prescribed})`).join(', ')}{' '}
                        — <em>{rx.status}</em>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <Modal isOpen={Boolean(viewReport)} onClose={() => setViewReport(null)} title={viewReport ? `${viewReport.kind} Report — ${viewReport.request_no}` : ''}>
          {viewReport && (
            <>
              <p><strong>Patient:</strong> {activeVisit?.patient_name} ({activeVisit?.mrn})</p>
              {viewReport.kind === 'Laboratory' ? (
                <>
                  <p><strong>Test:</strong> {viewReport.test_name} {viewReport.test_method ? `(${viewReport.test_method})` : ''}</p>
                  <p><strong>Result:</strong> <strong>{viewReport.result_value} {viewReport.unit}</strong> ({viewReport.abnormal_flag || 'Normal'})</p>
                  <p><strong>Reference Range:</strong> {viewReport.reference_range || 'N/A'}</p>
                  {viewReport.lab_remarks && <p><strong>Comments:</strong> {viewReport.lab_remarks}</p>}
                </>
              ) : (
                <>
                  <p><strong>Examination:</strong> {viewReport.exam_name} ({viewReport.modality})</p>
                  <p><strong>Findings:</strong> {viewReport.findings || '-'}</p>
                  <p><strong>Impression:</strong> {viewReport.impression || viewReport.report_text || '-'}</p>
                  {viewReport.image_path && (
                    <p><a href={viewReport.image_path} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">Open Attached Scan</a></p>
                  )}
                </>
              )}
              <div className="modal-actions">
                <button className="btn btn-secondary" onClick={() => setViewReport(null)}>Close</button>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    const line = viewReport.kind === 'Laboratory'
                      ? `[Lab ${viewReport.test_name}]: ${viewReport.result_value} ${viewReport.unit || ''} (${viewReport.abnormal_flag || 'Normal'})`
                      : `[Radiology ${viewReport.exam_name}]: ${viewReport.impression || viewReport.findings || ''}`;
                    setViewReport(null);
                    applyResultToPlan(line);
                  }}
                >
                  Use Finding in Treatment Plan
                </button>
              </div>
            </>
          )}
        </Modal>

        <Modal isOpen={certOpen} onClose={() => setCertOpen(false)} title="JUPITER POLYCLINIC — Medical Certificate">
          <p><strong>Patient:</strong> {activeVisit.patient_name} ({activeVisit.mrn}) · Visit {activeVisit.visit_no}</p>
          <div className="form-field" style={{ marginBottom: 10 }}>
            <label>Certificate Type</label>
            <select className="select" value={form.certificate_type} onChange={(e) => setForm({ ...form, certificate_type: e.target.value })}>
              <option value="Sick Leave">Sick Leave Certificate</option>
              <option value="Medical Fitness">Medical Fitness Certificate</option>
              <option value="Attendance">Clinic Attendance Note</option>
            </select>
          </div>
          <div className="form-field" style={{ marginBottom: 10 }}>
            <label>Clinical Findings / Recommendation</label>
            <textarea className="textarea" rows="3" value={form.certificate_notes} onChange={(e) => setForm({ ...form, certificate_notes: e.target.value })} />
          </div>
          <div className="modal-actions no-print">
            <button className="btn btn-secondary" onClick={() => setCertOpen(false)}>Close</button>
            <button className="btn btn-primary" onClick={() => printMedicalCertificate()}>Print Certificate</button>
          </div>
        </Modal>
      </>
    );
  }

  return (
    <>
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
                      <button className="btn btn-primary btn-sm" onClick={() => decideSub(s, 'Approved')}>Approve</button>
                      <button className="btn btn-danger btn-sm" onClick={() => decideSub(s, 'Rejected')}>Decline</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="tabs">
        <button className={`tab-btn ${queueTab === 'active' ? 'active' : ''}`} onClick={() => setQueueTab('active')}>
          Active Queue ({queue.length})
        </button>
        <button className={`tab-btn ${queueTab === 'completed' ? 'active' : ''}`} onClick={() => setQueueTab('completed')}>
          Completed &amp; Results Review ({completedVisits.length})
        </button>
      </div>

      <div className="card">
        <div className="card-header">
          <h3>{queueTab === 'active' ? `Doctor Patient Queue (${queue.length})` : `Completed Visits (${completedVisits.length})`}</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Visit #</th><th>Patient (MRN)</th><th>Chief Reason</th><th>Investigations</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {(queueTab === 'active' ? queue : completedVisits).length === 0 ? (
                <tr><td colSpan="6" style={{ color: 'var(--muted)' }}>No visits in this list.</td></tr>
              ) : (
                (queueTab === 'active' ? queue : completedVisits).map((v) => {
                  const vLabs = allLabs.filter((l) => l.encounter_id === v.id);
                  const vRads = allRads.filter((r) => r.encounter_id === v.id);
                  const readyCount = [...vLabs, ...vRads].filter((x) => x.is_final).length;
                  const pendingCount = [...vLabs, ...vRads].filter((x) => !x.is_final).length;
                  return (
                    <tr key={v.id}>
                      <td><strong>{v.visit_no}</strong></td>
                      <td><strong>{v.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{v.mrn}</div></td>
                      <td>{v.chief_reason || '-'}</td>
                      <td>
                        {readyCount > 0 && <span className="badge badge-success" style={{ marginRight: 4 }}>{readyCount} Ready</span>}
                        {pendingCount > 0 && <span className="badge badge-warning">{pendingCount} Pending</span>}
                        {readyCount === 0 && pendingCount === 0 && <span className="muted">None</span>}
                      </td>
                      <td><span className={`badge ${v.status === 'Completed' ? 'badge-success' : 'badge-warning'}`}>{v.status}</span></td>
                      <td>
                        {hasPerm(user, 'consultation.write') && (
                          <button className="btn btn-primary btn-sm" onClick={() => openConsultation(v)}>
                            {v.status === 'Completed' ? 'Review / Amend' : readyCount > 0 ? 'Respond to Results' : 'Open Consultation'}
                          </button>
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
    </>
  );
}
