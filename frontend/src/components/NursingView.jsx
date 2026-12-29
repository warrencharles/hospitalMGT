import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Drawer from '../Drawer.jsx';
import Modal from '../Modal.jsx';
import ActionMenu from '../ActionMenu.jsx';
import EmergencyPanel from './EmergencyPanel.jsx';
import Thread from '../Thread.jsx';

const EMPTY_VITALS = {
  bp_systolic: '',
  bp_diastolic: '',
  pulse_rate: '',
  respiratory_rate: '',
  temperature: '',
  spo2: '',
  weight_kg: '',
  height_cm: '',
  pain_score: '0',
  triage_category: 'Standard',
  initial_assessment: '',
  nursing_notes: '',
  refer_to_doctor: true,
};

export default function NursingView({ user, notify, onOpenConsultation }) {
  const [encounters, setEncounters] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [selectedVisit, setSelectedVisit] = useState(null);
  const [viewVitals, setViewVitals] = useState(null);
  const [threadVisit, setThreadVisit] = useState(null);
  const [form, setForm] = useState(EMPTY_VITALS);
  const [extraVitals, setExtraVitals] = useState([]);
  const [allergies, setAllergies] = useState('');
  const [history, setHistory] = useState([]);

  async function loadAll() {
    try {
      const [encs, asses] = await Promise.all([apiFetch('/api/encounters'), apiFetch('/api/nursing')]);
      // Only show Approved patients (paid / approved at reception/cashier)
      setEncounters(encs.filter((e) => e.approval_status === 'Approved' && (e.status === 'Registered' || e.status === 'Triage')));
      setAssessments(asses);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useRealtimeSync(loadAll);

  useEffect(() => {
    if (!selectedVisit) return;
    setAllergies('');
    setHistory([]);
    apiFetch(`/api/patients/${selectedVisit.patient_id}`).then((p) => setAllergies(p.allergies && p.allergies !== 'None' ? p.allergies : '')).catch(() => {});
    setHistory(assessments.filter((a) => a.patient_id === selectedVisit.patient_id).slice(0, 3));
  }, [selectedVisit]);

  const w = parseFloat(form.weight_kg);
  const h = parseFloat(form.height_cm);
  const liveBmi = w > 0 && h > 0 ? (w / ((h / 100) * (h / 100))).toFixed(2) : '-';

  function addExtraVital() {
    setExtraVitals([...extraVitals, { label: '', value: '', unit: '' }]);
  }

  async function submitVitals(e) {
    e.preventDefault();
    try {
      const cleanExtras = extraVitals.filter((v) => v.label.trim() && v.value.trim());
      const res = await apiFetch('/api/nursing', {
        method: 'POST',
        body: JSON.stringify({ ...form, allergies: allergies.trim() || 'None', extra_vitals: cleanExtras, encounter_id: selectedVisit.id }),
      });
      notify(`Vitals recorded (BMI: ${res.bmi || 'N/A'}) and sent to Doctor`);
      setSelectedVisit(null);
      setForm(EMPTY_VITALS);
      setExtraVitals([]);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <>
      <EmergencyPanel user={user} notify={notify} onChanged={() => (typeof loadAll === 'function' ? loadAll() : typeof loadQueue === 'function' ? loadQueue() : null)} />
      <div className="card">
        <div className="card-header">
          <h3>Approved Patients Awaiting Vitals ({encounters.length})</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Visit #</th><th>Patient (MRN)</th><th>Reason</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {encounters.length === 0 ? (
                <tr><td colSpan="5" style={{ color: 'var(--muted)' }}>No approved patients waiting in triage.</td></tr>
              ) : (
                encounters.map((v) => (
                  <tr key={v.id}>
                    <td><strong>{v.visit_no}</strong></td>
                    <td><strong>{v.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{v.mrn}</div></td>
                    <td>{v.chief_reason || '-'}</td>
                    <td><span className="badge badge-success">Approved</span></td>
                    <td className="row-actions">
                      <ActionMenu
                        primary={
                          hasPerm(user, 'nursing.record')
                            ? { label: 'Select & Record Vitals', onClick: () => { setSelectedVisit(v); setForm(EMPTY_VITALS); setExtraVitals([]); } }
                            : hasPerm(user, 'consultation.write')
                              ? { label: 'Open consultation', onClick: () => onOpenConsultation?.(v.id) }
                              : { label: 'Message nurse', onClick: () => setThreadVisit(v) }
                        }
                        items={[
                          hasPerm(user, 'consultation.write') && hasPerm(user, 'nursing.record') && { group: 'Clinical', label: 'Open consultation', onClick: () => onOpenConsultation?.(v.id) },
                          { group: 'Team', label: hasPerm(user, 'nursing.record') ? 'Message team' : 'Message nurse', onClick: () => setThreadVisit(v) },
                        ]}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-header"><h3>Recent Nursing Assessments</h3></div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Visit #</th><th>Patient</th><th>BP / Pulse</th><th>Temp / SpO2 / RR</th><th>BMI</th><th>Triage</th><th>Nurse</th><th></th></tr>
            </thead>
            <tbody>
              {assessments.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.visit_no}</strong></td>
                  <td>{a.patient_name} <div style={{ fontSize: 11, color: 'var(--muted)' }}>{a.mrn}</div></td>
                  <td>{a.bp_systolic || '-'}/{a.bp_diastolic || '-'} mmHg · {a.pulse_rate || '-'} bpm</td>
                  <td>{a.temperature || '-'} °C · {a.spo2 || '-'}% · RR {a.respiratory_rate || '-'}</td>
                  <td><strong>{a.bmi || '-'}</strong></td>
                  <td>
                    <span className={`badge ${a.triage_category === 'Emergency' ? 'badge-danger' : a.triage_category === 'Urgent' ? 'badge-warning' : 'badge-success'}`}>
                      {a.triage_category}
                    </span>
                  </td>
                  <td>{a.nurse_name || '-'}</td>
                  <td className="row-actions">
                    <ActionMenu
                      primary={
                        hasPerm(user, 'consultation.write')
                          ? { label: 'Open consultation', onClick: () => onOpenConsultation?.(a.encounter_id) }
                          : { label: 'View vitals', onClick: () => setViewVitals(a) }
                      }
                      items={[
                        { group: 'Assessment', label: 'View full vitals & notes', onClick: () => setViewVitals(a) },
                        { group: 'Team', label: hasPerm(user, 'nursing.record') ? 'Message doctor / team' : 'Message nurse', onClick: () => setThreadVisit({ id: a.encounter_id, visit_no: a.visit_no, patient_name: a.patient_name }) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Drawer
        isOpen={Boolean(selectedVisit)}
        onClose={() => setSelectedVisit(null)}
        width={760}
        title={selectedVisit ? selectedVisit.patient_name : ''}
        subtitle={selectedVisit ? `${selectedVisit.mrn} · ${selectedVisit.visit_no} · Nursing triage` : ''}
        footer={selectedVisit && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setSelectedVisit(null)}>Cancel</button>
            <button type="submit" form="triage-form" className="btn btn-primary">{form.refer_to_doctor ? 'Save & send to doctor' : 'Save'}</button>
          </>
        )}
      >
        {selectedVisit && (
          <>
            {allergies && <div className="alert-error"><strong>Known allergies:</strong> {allergies}</div>}
            {history.length > 0 && (
              <div className="alert-warning" style={{ fontSize: 13 }}>
                <strong>Previous visits:</strong>{' '}
                {history.map((h) => `${String(h.created_at).slice(0, 10)}: BP ${h.bp_systolic || '-'}/${h.bp_diastolic || '-'}, Pulse ${h.pulse_rate || '-'}, Wt ${h.weight_kg || '-'}kg`).join(' · ')}
              </div>
            )}
            <form id="triage-form" onSubmit={submitVitals}>
              <div className="form-grid-3">
                <div className="form-field"><label>BP Systolic (mmHg)</label><input type="number" className="input" value={form.bp_systolic} onChange={(e) => setForm({ ...form, bp_systolic: e.target.value })} /></div>
                <div className="form-field"><label>BP Diastolic (mmHg)</label><input type="number" className="input" value={form.bp_diastolic} onChange={(e) => setForm({ ...form, bp_diastolic: e.target.value })} /></div>
                <div className="form-field"><label>Pulse Rate (bpm)</label><input type="number" className="input" value={form.pulse_rate} onChange={(e) => setForm({ ...form, pulse_rate: e.target.value })} /></div>
                <div className="form-field"><label>Resp. Rate (/min)</label><input type="number" className="input" value={form.respiratory_rate} onChange={(e) => setForm({ ...form, respiratory_rate: e.target.value })} /></div>
                <div className="form-field"><label>Temperature (°C)</label><input type="number" step="0.1" className="input" value={form.temperature} onChange={(e) => setForm({ ...form, temperature: e.target.value })} /></div>
                <div className="form-field"><label>SpO₂ (%)</label><input type="number" className="input" value={form.spo2} onChange={(e) => setForm({ ...form, spo2: e.target.value })} /></div>
                <div className="form-field"><label>Weight (kg)</label><input type="number" step="0.1" className="input" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} /></div>
                <div className="form-field"><label>Height (cm)</label><input type="number" step="0.1" className="input" value={form.height_cm} onChange={(e) => setForm({ ...form, height_cm: e.target.value })} /></div>
                <div className="form-field"><label>BMI (kg/m²)</label><div style={{ padding: '7px 4px', fontWeight: 700 }}>{liveBmi}</div></div>
                <div className="form-field"><label>Pain Score (0–10)</label><input type="number" min="0" max="10" className="input" value={form.pain_score} onChange={(e) => setForm({ ...form, pain_score: e.target.value })} /></div>
                <div className="form-field">
                  <label>Triage Category</label>
                  <select className="select" value={form.triage_category} onChange={(e) => setForm({ ...form, triage_category: e.target.value })}>
                    <option value="Standard">Standard (Green)</option>
                    <option value="Urgent">Urgent (Yellow)</option>
                    <option value="Emergency">Emergency (Red)</option>
                  </select>
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <div className="toolbar" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <strong style={{ fontSize: 12 }}>Additional Vital Signs (optional)</strong>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={addExtraVital}>+ Add Vital Sign</button>
                </div>
                {extraVitals.map((ev, idx) => (
                  <div key={idx} className="form-grid-3" style={{ marginBottom: 8 }}>
                    <input className="input" placeholder="Parameter (e.g. RBG)" value={ev.label} onChange={(e) => setExtraVitals(extraVitals.map((x, i) => i === idx ? { ...x, label: e.target.value } : x))} />
                    <input className="input" placeholder="Value" value={ev.value} onChange={(e) => setExtraVitals(extraVitals.map((x, i) => i === idx ? { ...x, value: e.target.value } : x))} />
                    <input className="input" placeholder="Unit (e.g. mmol/L)" value={ev.unit} onChange={(e) => setExtraVitals(extraVitals.map((x, i) => i === idx ? { ...x, unit: e.target.value } : x))} />
                  </div>
                ))}
              </div>

              <div className="form-grid" style={{ marginTop: 10 }}>
                <div className="form-field full"><label>Known Allergies (leave blank if none)</label><input className="input" placeholder="e.g. Penicillin, sulfa drugs" value={allergies} onChange={(e) => setAllergies(e.target.value)} /></div>
                <div className="form-field full"><label>Initial Assessment</label><input className="input" value={form.initial_assessment} onChange={(e) => setForm({ ...form, initial_assessment: e.target.value })} /></div>
                <div className="form-field full"><label>Nursing Notes (optional)</label><textarea className="textarea" rows="2" value={form.nursing_notes} onChange={(e) => setForm({ ...form, nursing_notes: e.target.value })} /></div>
                <div className="form-field full">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input type="checkbox" checked={form.refer_to_doctor} onChange={(e) => setForm({ ...form, refer_to_doctor: e.target.checked })} />
                    Send patient details to Doctor Queue on save
                  </label>
                </div>
              </div>
            </form>
            <div className="section" style={{ marginTop: 16 }}>
              <h4>Messages about this visit</h4>
              <Thread type="visit" id={selectedVisit.id} user={user} notify={notify} placeholder="e.g. Patient needs an interpreter" />
            </div>
          </>
        )}
      </Drawer>

      <Modal isOpen={Boolean(viewVitals)} onClose={() => setViewVitals(null)} title={viewVitals ? `Nursing Assessment — ${viewVitals.patient_name} (${viewVitals.visit_no})` : ''}>
        {viewVitals && (
          <>
            <dl className="kv" style={{ marginBottom: 12 }}>
              <dt>Blood Pressure</dt><dd>{viewVitals.bp_systolic || '-'}/{viewVitals.bp_diastolic || '-'} mmHg</dd>
              <dt>Pulse / Resp. Rate</dt><dd>{viewVitals.pulse_rate || '-'} bpm · {viewVitals.respiratory_rate || '-'} /min</dd>
              <dt>Temperature / SpO₂</dt><dd>{viewVitals.temperature || '-'} °C · {viewVitals.spo2 || '-'}%</dd>
              <dt>Weight / Height / BMI</dt><dd>{viewVitals.weight_kg || '-'} kg · {viewVitals.height_cm || '-'} cm · BMI {viewVitals.bmi || '-'}</dd>
              <dt>Pain / Triage</dt><dd>{viewVitals.pain_score ?? 0}/10 · <strong>{viewVitals.triage_category}</strong></dd>
              <dt>Initial Assessment</dt><dd>{viewVitals.initial_assessment || '-'}</dd>
              <dt>Nursing Notes</dt><dd>{viewVitals.nursing_notes || '-'}</dd>
              <dt>Recorded By</dt><dd>{viewVitals.nurse_name || '-'} ({viewVitals.created_at})</dd>
            </dl>
            <div className="modal-actions">
              {hasPerm(user, 'consultation.write') && (
                <button type="button" className="btn btn-primary" onClick={() => { const eid = viewVitals.encounter_id; setViewVitals(null); onOpenConsultation?.(eid); }}>
                  Open consultation
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={() => setViewVitals(null)}>Close</button>
            </div>
          </>
        )}
      </Modal>

      <Modal isOpen={Boolean(threadVisit)} onClose={() => setThreadVisit(null)} title={threadVisit ? `Messages · ${threadVisit.visit_no} · ${threadVisit.patient_name}` : ''} maxWidth={560}>
        {threadVisit && <Thread type="visit" id={threadVisit.id} user={user} notify={notify} placeholder="e.g. Please recheck temperature or send patient to Room 2" />}
      </Modal>
    </>
  );
}
