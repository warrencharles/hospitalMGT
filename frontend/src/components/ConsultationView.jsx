import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

export default function ConsultationView({ user, notify }) {
  const [queue, setQueue] = useState([]);
  const [activeVisit, setActiveVisit] = useState(null);
  const [patientRecord, setPatientRecord] = useState(null);
  const [vitals, setVitals] = useState([]);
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
  const [rxForm, setRxForm] = useState({ drug_id: '', dosage: '1 tab', route: 'Oral', frequency: 'TDS (3x daily)', duration_days: 5, qty_prescribed: 15, instructions: 'After meals' });

  async function loadQueue() {
    try {
      const [encs, labs, rads, drgs] = await Promise.all([
        apiFetch('/api/encounters'),
        apiFetch('/api/services?category=Laboratory'),
        apiFetch('/api/services?category=Radiology'),
        apiFetch('/api/pharmacy/drugs'),
      ]);
      setQueue(encs.filter((e) => e.status === 'Waiting Doctor' || e.status === 'In Consultation'));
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

  async function openConsultation(visit) {
    setActiveVisit(visit);
    try {
      const [pat, vits] = await Promise.all([
        apiFetch(`/api/patients/${visit.patient_id}`),
        apiFetch(`/api/nursing?encounter_id=${visit.id}`),
      ]);
      setPatientRecord(pat);
      setVitals(vits);
      setForm({
        chief_complaint: visit.chief_reason || '',
        hpi: '',
        past_medical_history: pat.chronic_conditions || '',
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
    } catch (err) {
      notify(err.message);
    }
  }

  async function saveConsultation(complete) {
    try {
      await apiFetch('/api/consultations', {
        method: 'POST',
        body: JSON.stringify({ ...form, encounter_id: activeVisit.id, complete_consultation: complete }),
      });
      notify(complete ? 'Consultation completed' : 'Consultation saved');
      if (complete) setActiveVisit(null);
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
        body: JSON.stringify({ encounter_id: activeVisit.id, service_id: Number(labServiceId), priority: 'Routine', clinical_notes: form.diagnosis || form.chief_complaint }),
      });
      notify(`Lab requested: ${res.request_no}`);
    } catch (err) {
      notify(err.message);
    }
  }

  async function orderRadiology() {
    if (!radServiceId) return;
    try {
      const res = await apiFetch('/api/radiology', {
        method: 'POST',
        body: JSON.stringify({ encounter_id: activeVisit.id, service_id: Number(radServiceId), clinical_notes: form.diagnosis || form.chief_complaint }),
      });
      notify(`Imaging requested: ${res.request_no}`);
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
          items: [{ ...rxForm, drug_id: Number(rxForm.drug_id), duration_days: Number(rxForm.duration_days), qty_prescribed: Number(rxForm.qty_prescribed) }],
        }),
      });
      notify(`Prescription sent: ${res.rx_no}`);
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <h3>Doctor Patient Queue ({queue.length})</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Visit #</th><th>Patient (MRN)</th><th>Chief Reason</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {queue.length === 0 ? (
                <tr><td colSpan="5" style={{ color: 'var(--muted)' }}>No patients waiting for consultation.</td></tr>
              ) : (
                queue.map((v) => (
                  <tr key={v.id}>
                    <td><strong>{v.visit_no}</strong></td>
                    <td><strong>{v.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{v.mrn}</div></td>
                    <td>{v.chief_reason || '-'}</td>
                    <td><span className="badge badge-warning">{v.status}</span></td>
                    <td>
                      {hasPerm(user, 'consultation.write') && (
                        <button className="btn btn-primary btn-sm" onClick={() => openConsultation(v)}>Open Consultation</button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {activeVisit && (
        <div className="card">
          <div className="card-header">
            <h3>Consultation — {activeVisit.patient_name} ({activeVisit.mrn} · {activeVisit.visit_no})</h3>
            <div className="toolbar">
              <button className="btn btn-secondary btn-sm" onClick={() => setCertOpen(true)}>Medical Certificate</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setActiveVisit(null)}>Close</button>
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
            <div className="form-field full"><label>Treatment Plan &amp; Clinical Notes</label><textarea className="textarea" rows="2" value={form.treatment_plan} onChange={(e) => setForm({ ...form, treatment_plan: e.target.value })} /></div>
            <div className="form-field"><label>Follow-up Date</label><input type="date" className="input" value={form.follow_up_date} onChange={(e) => setForm({ ...form, follow_up_date: e.target.value })} /></div>
            <div className="form-field"><label>Referral Facility / Department</label><input className="input" value={form.referral_notes} onChange={(e) => setForm({ ...form, referral_notes: e.target.value })} /></div>
          </div>

          <div className="toolbar" style={{ marginBottom: 16 }}>
            <button className="btn btn-secondary" onClick={() => saveConsultation(false)}>Save Progress</button>
            <button className="btn btn-primary" onClick={() => saveConsultation(true)}>Complete Consultation</button>
          </div>

          <div className="form-grid">
            <div className="card" style={{ marginBottom: 0 }}>
              <h4 style={{ marginTop: 0 }}>Investigation Orders</h4>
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
              <h4 style={{ marginTop: 0 }}>Prescription</h4>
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
              <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} type="button" onClick={sendPrescription}>
                + Send Prescription
              </button>
            </div>
          </div>
        </div>
      )}

      {certOpen && activeVisit && (
        <div className="modal-backdrop">
          <div className="modal">
            <h2 style={{ margin: '0 0 4px' }}>JUPITER POLYCLINIC — Medical Certificate</h2>
            <small style={{ color: 'var(--muted)' }}>Visit: {activeVisit.visit_no} · Date: {new Date().toISOString().slice(0, 10)}</small>
            <hr />
            <p><strong>Patient:</strong> {activeVisit.patient_name} ({activeVisit.mrn})</p>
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
              <button className="btn btn-primary" onClick={() => window.print()}>Print Certificate</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
