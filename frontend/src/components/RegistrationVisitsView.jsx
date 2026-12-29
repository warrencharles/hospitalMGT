import { useEffect, useState } from 'react';
import { useConfirm } from '../confirm.jsx';
import ActionMenu from '../ActionMenu.jsx';
import Thread from '../Thread.jsx';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Modal from '../Modal.jsx';

const EMPTY_PATIENT = {
  first_name: '',
  middle_name: '',
  last_name: '',
  dob: '',
  gender: 'Female',
  marital_status: '',
  nationality: 'Tanzanian',
  national_id: '',
  phone: '',
  alt_phone: '',
  email: '',
  region: '',
  district: '',
  ward: '',
  street: '',
  address: '',
  next_of_kin_name: '',
  next_of_kin_relation: '',
  next_of_kin_phone: '',
  next_of_kin_address: '',
  payment_category: 'Cash',
  insurance_provider: '',
  insurance_number: '',
  insurance_principal: '',
  insurance_expiry: '',
  insurance_verified: 'Pending',
  blood_group: '',
  allergies: '',
  chronic_conditions: '',
  medical_alerts: '',
  classification: 'Adult',
  disability_status: 'None',
  referral_type: 'Walk-in',
  referring_facility: '',
};

const STEPS = ['1. Identity', '2. Contact', '3. Next of Kin', '4. Insurance', '5. Medical'];

function calcAge(dob) {
  if (!dob) return '';
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return '';
  const diff = Date.now() - birth.getTime();
  return `${Math.max(0, Math.floor(diff / 31557600000))} yrs`;
}

export default function RegistrationVisitsView({ user, notify, goTo, onOpenConsultation }) {
  const confirm = useConfirm();
  const [tab, setTab] = useState('patients');
  const [patients, setPatients] = useState([]);
  const [encounters, setEncounters] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [query, setQuery] = useState('');
  const [patientModal, setPatientModal] = useState(false);
  const [step, setStep] = useState(0);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_PATIENT);
  const [visitModal, setVisitModal] = useState(null);
  const [visitForm, setVisitForm] = useState({ department: 'General Outpatient', doctor_id: '', chief_reason: '', payment_category: 'Cash' });
  const [historyPatient, setHistoryPatient] = useState(null);

  async function loadData(search = query) {
    try {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      const [pats, encs, docs] = await Promise.all([
        apiFetch(`/api/patients${qs}`),
        apiFetch('/api/encounters'),
        apiFetch('/api/users?doctors_only=1'),
      ]);
      setPatients(pats);
      setEncounters(encs);
      setDoctors(docs);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadData('');
  }, []);

  useRealtimeSync(() => loadData(query));

  function openNewPatient() {
    setEditingId(null);
    setStep(0);
    setForm(EMPTY_PATIENT);
    setPatientModal(true);
  }

  function openEditPatient(p) {
    setEditingId(p.id);
    setStep(0);
    setForm({ ...EMPTY_PATIENT, ...p });
    setPatientModal(true);
  }

  async function savePatient(e) {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/api/patients/${editingId}`, { method: 'PUT', body: JSON.stringify(form) });
        notify('Patient record updated');
      } else {
        const res = await apiFetch('/api/patients', { method: 'POST', body: JSON.stringify(form) });
        notify(`Patient registered (${res.mrn}) — Inactive until payment/approval`);
      }
      setPatientModal(false);
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  function openNewVisit(p) {
    setVisitModal(p);
    setVisitForm({
      department: 'General Outpatient',
      doctor_id: doctors[0]?.id ? String(doctors[0].id) : '',
      chief_reason: '',
      payment_category: p.payment_category || 'Cash',
    });
  }

  async function createVisit(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/encounters', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: visitModal.id,
          department: visitForm.department,
          doctor_id: visitForm.doctor_id ? Number(visitForm.doctor_id) : null,
          chief_reason: visitForm.chief_reason,
          payment_category: visitForm.payment_category,
          approval_status: 'Pending Approval',
        }),
      });
      notify(`Visit ${res.visit_no} created (Awaiting Payment/Approval)`);
      setVisitModal(null);
      setTab('approvals');
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function deletePatient(p) {
    const ok = await confirm({ title: `Delete ${p.full_name}?`, message: `${p.mrn} has no visits, so the record is removed permanently. This is recorded in the audit trail.`, confirmLabel: 'Delete patient', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/patients/${p.id}`, { method: 'DELETE' });
      notify('Patient record deleted');
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function cancelVisit(e) {
    const ok = await confirm({ title: `Cancel visit ${e.visit_no}?`, message: `${e.patient_name} has no payments or clinical activity on this visit. Its unpaid invoice is removed.`, confirmLabel: 'Cancel visit', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/encounters/${e.id}`, { method: 'DELETE' });
      notify('Visit cancelled');
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function approveVisit(enc) {
    const ok = await confirm({ title: `Approve ${enc.visit_no} without full payment?`, message: 'Use this only for insurance or authorised credit. The patient moves to Nursing & Triage.', confirmLabel: 'Approve visit' });
    if (!ok) return;
    try {
      await apiFetch(`/api/encounters/${enc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ approval_status: 'Approved' }),
      });
      notify(`${enc.visit_no} approved and sent to Nursing & Triage`);
      loadData();
    } catch (err) {
      notify(err.message);
    }
  }

  async function viewHistory(id) {
    try {
      setHistoryPatient(await apiFetch(`/api/patients/${id}`));
    } catch (err) {
      notify(err.message);
    }
  }

  const [mergeFor, setMergeFor] = useState(null);
  const [threadVisit, setThreadVisit] = useState(null);
  const [mergeForm, setMergeForm] = useState({ primary_id: '', reason: '' });

  async function submitMerge(e) {
    e.preventDefault();
    const ok = await confirm({ title: 'Send merge request?', message: `${mergeFor.full_name} (${mergeFor.mrn}) will be merged into the selected record once the Hospital Administrator approves.`, confirmLabel: 'Send request' });
    if (!ok) return;
    try {
      await apiFetch('/api/merge-requests', { method: 'POST', body: JSON.stringify({ primary_id: Number(mergeForm.primary_id), duplicate_id: mergeFor.id, reason: mergeForm.reason }) });
      notify('Merge request sent for approval');
      setMergeFor(null);
    } catch (err) {
      notify(err.message);
    }
  }

  const pendingApprovals = encounters.filter((e) => e.approval_status !== 'Approved');

  return (
    <>
      <div className="tabs">
        <button className={`tab-btn ${tab === 'patients' ? 'active' : ''}`} onClick={() => setTab('patients')}>
          Patient Registry ({patients.length})
        </button>
        {hasPerm(user, 'billing.collect_payment', 'billing.approve_adjustment') && (
          <button className={`tab-btn ${tab === 'approvals' ? 'active' : ''}`} onClick={() => setTab('approvals')}>
            Awaiting Payment ({pendingApprovals.length})
          </button>
        )}
        <button className={`tab-btn ${tab === 'visits' ? 'active' : ''}`} onClick={() => setTab('visits')}>
          All Visits ({encounters.length})
        </button>
      </div>

      {tab === 'patients' && (
        <div className="card">
          <div className="card-header">
            <h3>Patient Registry</h3>
            <div className="toolbar">
              <input
                className="input input-inline"
                placeholder="Search MRN, Name, Phone, ID..."
                value={query}
                onChange={(e) => { setQuery(e.target.value); loadData(e.target.value); }}
              />
              {hasPerm(user, 'patients.create') && (
                <button className="btn btn-primary" onClick={openNewPatient}>+ Register New Patient</button>
              )}
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>MRN</th>
                  <th>Patient Name</th>
                  <th>Sex / Age</th>
                  <th>Phone</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {patients.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.mrn}</strong></td>
                    <td>
                      <strong>{p.full_name}</strong>
                      {p.allergies && p.allergies !== 'None' && (
                        <div style={{ fontSize: 11, color: 'var(--danger)' }}>Allergy: {p.allergies}</div>
                      )}
                    </td>
                    <td>{p.gender} {p.dob ? `· ${calcAge(p.dob)}` : ''}</td>
                    <td>{p.phone || '-'}</td>
                    <td><span className="badge badge-info">{p.payment_category}</span></td>
                    <td>
                      <span className={`badge ${p.status === 'Active' ? 'badge-success' : 'badge-warning'}`}>
                        {p.status || 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <ActionMenu
                        primary={hasPerm(user, 'visits.create') ? { label: '+ New visit', onClick: () => openNewVisit(p) } : { label: 'Open record', onClick: () => viewHistory(p.id) }}
                        items={[
                          hasPerm(user, 'visits.create') && { group: 'Patient', label: 'Open record / history', onClick: () => viewHistory(p.id) },
                          hasPerm(user, 'patients.edit') && { group: 'Patient', label: 'Edit details', onClick: () => openEditPatient(p) },
                          hasPerm(user, 'patients.request_merge') && { group: 'Duplicates', label: 'Request merge into another record', onClick: () => { setMergeFor(p); setMergeForm({ primary_id: '', reason: '' }); } },
                          hasPerm(user, 'patients.delete_unused') && { group: 'Danger zone', label: 'Delete patient (no visits)', tone: 'danger', onClick: () => deletePatient(p) },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'approvals' && (
        <div className="card">
          <div className="card-header">
            <h3>Patient Approval Panel (Wait for Payment / Approval)</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Visit #</th><th>MRN</th><th>Patient Name</th><th>Category</th><th>Approval Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {encounters.map((e) => (
                  <tr key={e.id}>
                    <td><strong>{e.visit_no}</strong></td>
                    <td>{e.mrn}</td>
                    <td><strong>{e.patient_name}</strong></td>
                    <td>{e.payment_category}</td>
                    <td>
                      <span className={`badge ${e.approval_status === 'Approved' ? 'badge-success' : 'badge-danger'}`}>
                        {e.approval_status === 'Approved' ? 'ACTIVE / APPROVED' : 'INACTIVE / WAIT FOR APPROVE'}
                      </span>
                    </td>
                    <td>
                      {e.approval_status === 'Approved' ? (
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Sent to Nursing</span>
                      ) : (
                        <ActionMenu
                          primary={hasPerm(user, 'billing.collect_payment', 'billing.approve_adjustment') ? { label: 'Approve & send to nursing', onClick: () => approveVisit(e) } : undefined}
                          items={[
                            hasPerm(user, 'visits.cancel') && { group: 'Danger zone', label: 'Cancel this visit', tone: 'danger', onClick: () => cancelVisit(e) },
                          ]}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'visits' && (
        <div className="card">
          <div className="card-header"><h3>All Visits</h3></div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Visit #</th><th>Patient</th><th>Department / Doctor</th><th>Approval</th><th>Clinical Status</th><th>Created</th><th></th></tr>
              </thead>
              <tbody>
                {encounters.map((e) => (
                  <tr key={e.id}>
                    <td><strong>{e.visit_no}</strong></td>
                    <td><strong>{e.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{e.mrn}</div></td>
                    <td>{e.department}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{e.doctor_name || 'Unassigned'}</div></td>
                    <td><span className={`badge ${e.approval_status === 'Approved' ? 'badge-success' : 'badge-warning'}`}>{e.approval_status}</span></td>
                    <td><span className={`badge ${e.status === 'Completed' ? 'badge-success' : 'badge-info'}`}>{e.status}</span></td>
                    <td style={{ fontSize: 12, color: 'var(--muted)' }}>{e.created_at}</td>
                    <td className="row-actions">
                      <ActionMenu
                        primary={
                          hasPerm(user, 'consultation.write')
                            ? { label: 'Open consultation', onClick: () => onOpenConsultation?.(e.id) }
                            : hasPerm(user, 'nursing.record') && e.approval_status === 'Approved' && ['Registered', 'Triage'].includes(e.status)
                              ? { label: 'Go to Triage', onClick: () => goTo?.('nursing') }
                              : { label: 'Open record', onClick: () => viewHistory(e.patient_id) }
                        }
                        label="Actions"
                        items={[
                          { group: 'Patient', label: 'Open patient record', onClick: () => viewHistory(e.patient_id) },
                          hasPerm(user, 'consultation.write') && { group: 'Clinical', label: 'Open consultation', onClick: () => onOpenConsultation?.(e.id) },
                          { group: 'Team', label: 'Messages about this visit', onClick: () => setThreadVisit(e) },
                          hasPerm(user, 'visits.cancel') && e.approval_status !== 'Approved' && { group: 'Danger zone', label: 'Cancel this visit', tone: 'danger', onClick: () => cancelVisit(e) },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal isOpen={patientModal} onClose={() => setPatientModal(false)} title={editingId ? 'Edit Patient' : 'Register New Patient'}>
        <div className="tabs" style={{ marginBottom: 14 }}>
              {STEPS.map((label, idx) => (
                <button key={label} type="button" className={`tab-btn ${step === idx ? 'active' : ''}`} onClick={() => setStep(idx)}>
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={savePatient}>
              {step === 0 && (
                <div className="form-grid">
                  <div className="form-field"><label>First Name *</label><input className="input" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} required /></div>
                  <div className="form-field"><label>Middle Name</label><input className="input" value={form.middle_name} onChange={(e) => setForm({ ...form, middle_name: e.target.value })} /></div>
                  <div className="form-field"><label>Last Name *</label><input className="input" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} required /></div>
                  <div className="form-field">
                    <label>Date of Birth {form.dob ? `(${calcAge(form.dob)})` : ''}</label>
                    <input type="date" className="input" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
                  </div>
                  <div className="form-field">
                    <label>Sex *</label>
                    <select className="select" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Marital Status</label>
                    <select className="select" value={form.marital_status} onChange={(e) => setForm({ ...form, marital_status: e.target.value })}>
                      <option value="">Select...</option>
                      <option value="Single">Single</option>
                      <option value="Married">Married</option>
                      <option value="Divorced">Divorced</option>
                      <option value="Widowed">Widowed</option>
                    </select>
                  </div>
                  <div className="form-field"><label>Nationality</label><input className="input" value={form.nationality} onChange={(e) => setForm({ ...form, nationality: e.target.value })} /></div>
                  <div className="form-field"><label>NIDA / Passport / Birth Cert</label><input className="input" value={form.national_id} onChange={(e) => setForm({ ...form, national_id: e.target.value })} /></div>
                </div>
              )}

              {step === 1 && (
                <div className="form-grid">
                  <div className="form-field"><label>Mobile Number *</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
                  <div className="form-field"><label>Alternative Phone</label><input className="input" value={form.alt_phone} onChange={(e) => setForm({ ...form, alt_phone: e.target.value })} /></div>
                  <div className="form-field full"><label>Email Address</label><input type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
                  <div className="form-field"><label>Region</label><input className="input" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} /></div>
                  <div className="form-field"><label>District</label><input className="input" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} /></div>
                  <div className="form-field"><label>Ward</label><input className="input" value={form.ward} onChange={(e) => setForm({ ...form, ward: e.target.value })} /></div>
                  <div className="form-field"><label>Street / Village</label><input className="input" value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} /></div>
                </div>
              )}

              {step === 2 && (
                <div className="form-grid">
                  <div className="form-field full"><label>Next of Kin Full Name</label><input className="input" value={form.next_of_kin_name} onChange={(e) => setForm({ ...form, next_of_kin_name: e.target.value })} /></div>
                  <div className="form-field"><label>Relationship</label><input className="input" placeholder="Spouse, Parent, Sibling..." value={form.next_of_kin_relation} onChange={(e) => setForm({ ...form, next_of_kin_relation: e.target.value })} /></div>
                  <div className="form-field"><label>Next of Kin Mobile</label><input className="input" value={form.next_of_kin_phone} onChange={(e) => setForm({ ...form, next_of_kin_phone: e.target.value })} /></div>
                  <div className="form-field full"><label>Next of Kin Address</label><input className="input" value={form.next_of_kin_address} onChange={(e) => setForm({ ...form, next_of_kin_address: e.target.value })} /></div>
                </div>
              )}

              {step === 3 && (
                <div className="form-grid">
                  <div className="form-field">
                    <label>Payment Category</label>
                    <select className="select" value={form.payment_category} onChange={(e) => setForm({ ...form, payment_category: e.target.value })}>
                      <option value="Cash">Cash</option>
                      <option value="NHIF">NHIF</option>
                      <option value="Private Insurance">Private Insurance</option>
                      <option value="Corporate">Corporate</option>
                    </select>
                  </div>
                  <div className="form-field"><label>Insurance Provider</label><input className="input" value={form.insurance_provider} onChange={(e) => setForm({ ...form, insurance_provider: e.target.value })} /></div>
                  <div className="form-field"><label>Membership Number</label><input className="input" value={form.insurance_number} onChange={(e) => setForm({ ...form, insurance_number: e.target.value })} /></div>
                  <div className="form-field"><label>Principal Member</label><input className="input" value={form.insurance_principal} onChange={(e) => setForm({ ...form, insurance_principal: e.target.value })} /></div>
                  <div className="form-field"><label>Expiry Date</label><input type="date" className="input" value={form.insurance_expiry} onChange={(e) => setForm({ ...form, insurance_expiry: e.target.value })} /></div>
                  <div className="form-field">
                    <label>Verification Status</label>
                    <select className="select" value={form.insurance_verified} onChange={(e) => setForm({ ...form, insurance_verified: e.target.value })}>
                      <option value="Pending">Pending</option>
                      <option value="Verified">Verified</option>
                      <option value="Rejected">Rejected</option>
                    </select>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="form-grid">
                  <div className="form-field">
                    <label>Blood Group</label>
                    <select className="select" value={form.blood_group} onChange={(e) => setForm({ ...form, blood_group: e.target.value })}>
                      <option value="">Unknown</option>
                      {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => <option key={bg} value={bg}>{bg}</option>)}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Patient Classification</label>
                    <select className="select" value={form.classification} onChange={(e) => setForm({ ...form, classification: e.target.value })}>
                      <option value="Adult">Adult</option>
                      <option value="Child">Child</option>
                      <option value="Newborn">Newborn</option>
                    </select>
                  </div>
                  <div className="form-field"><label>Known Allergies</label><input className="input" value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} /></div>
                  <div className="form-field"><label>Chronic Conditions</label><input className="input" value={form.chronic_conditions} onChange={(e) => setForm({ ...form, chronic_conditions: e.target.value })} /></div>
                  <div className="form-field"><label>Disability / Special Needs</label><input className="input" value={form.disability_status} onChange={(e) => setForm({ ...form, disability_status: e.target.value })} /></div>
                  <div className="form-field">
                    <label>Referral Type</label>
                    <select className="select" value={form.referral_type} onChange={(e) => setForm({ ...form, referral_type: e.target.value })}>
                      <option value="Walk-in">Walk-in</option>
                      <option value="Referral">Referral</option>
                      <option value="Emergency">Emergency</option>
                    </select>
                  </div>
                  {form.referral_type === 'Referral' && (
                    <div className="form-field full"><label>Referring Facility</label><input className="input" value={form.referring_facility} onChange={(e) => setForm({ ...form, referring_facility: e.target.value })} /></div>
                  )}
                  <div className="form-field full"><label>Medical Alerts / Notes</label><textarea className="textarea" rows="2" value={form.medical_alerts} onChange={(e) => setForm({ ...form, medical_alerts: e.target.value })} /></div>
                </div>
              )}

              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setPatientModal(false)}>Cancel</button>
                {step > 0 && <button type="button" className="btn btn-secondary" onClick={() => setStep(step - 1)}>Previous</button>}
                {step < STEPS.length - 1 ? (
                  <button key="step-next" type="button" className="btn btn-primary" onClick={() => setStep(step + 1)}>Next</button>
                ) : (
                  <button key="step-save" type="submit" className="btn btn-primary">Save Patient</button>
                )}
              </div>
            </form>
      </Modal>

      <Modal
        isOpen={Boolean(visitModal)}
        onClose={() => setVisitModal(null)}
        title={visitModal ? `Create Visit — ${visitModal.full_name} (${visitModal.mrn})` : ''}
      >
        {visitModal && (
          <form onSubmit={createVisit}>
              <div className="form-grid">
                <div className="form-field">
                  <label>Department</label>
                  <select className="select" value={visitForm.department} onChange={(e) => setVisitForm({ ...visitForm, department: e.target.value })}>
                    <option value="General Outpatient">General Outpatient</option>
                    <option value="Nursing & Triage">Nursing &amp; Triage</option>
                    <option value="Laboratory">Laboratory</option>
                    <option value="Radiology">Radiology</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Assign Doctor</label>
                  <select className="select" value={visitForm.doctor_id} onChange={(e) => setVisitForm({ ...visitForm, doctor_id: e.target.value })}>
                    <option value="">Any Available Doctor</option>
                    {doctors.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                  </select>
                </div>
                <div className="form-field full"><label>Chief Reason</label><input className="input" value={visitForm.chief_reason} onChange={(e) => setVisitForm({ ...visitForm, chief_reason: e.target.value })} /></div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setVisitModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Visit</button>
              </div>
            </form>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(historyPatient)}
        onClose={() => setHistoryPatient(null)}
        title={historyPatient ? `${historyPatient.full_name} — ${historyPatient.mrn}` : ''}
        maxWidth={760}
      >
        {historyPatient && (
          <>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0 }}>
              {historyPatient.gender} · {calcAge(historyPatient.dob)} · Phone: {historyPatient.phone} · Allergies: {historyPatient.allergies || 'None'}
            </p>
            <h4>Visits ({historyPatient.encounters?.length || 0})</h4>
            {(historyPatient.encounters || []).length === 0 ? (
              <p className="muted">No visits recorded yet.</p>
            ) : (
              <div className="table-wrap" style={{ marginBottom: 12 }}>
                <table>
                  <thead><tr><th>Visit #</th><th>Department</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
                  <tbody>
                    {(historyPatient.encounters || []).map((e) => (
                      <tr key={e.id}>
                        <td><strong>{e.visit_no}</strong></td>
                        <td>{e.department}</td>
                        <td><span className={`badge ${e.status === 'Completed' ? 'badge-success' : 'badge-info'}`}>{e.status}</span></td>
                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>{e.created_at}</td>
                        <td className="row-actions">
                          <div className="action-cell">
                            {hasPerm(user, 'consultation.write') && (
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => { setHistoryPatient(null); onOpenConsultation?.(e.id); }}>
                                Open consultation
                              </button>
                            )}
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setThreadVisit({ ...e, patient_name: historyPatient.full_name })}>
                              Messages
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {historyPatient.consultations && (
              <>
                <h4>Consultations ({historyPatient.consultations.length})</h4>
                <ul>
                  {historyPatient.consultations.map((c) => (
                    <li key={c.id}><strong>{c.visit_no}</strong> ({c.doctor_name}): Dx: <em>{c.diagnosis || 'N/A'}</em></li>
                  ))}
                </ul>
              </>
            )}
            <div className="modal-actions">
              {hasPerm(user, 'patients.edit') && (
                <button type="button" className="btn btn-secondary" onClick={() => { const p = historyPatient; setHistoryPatient(null); openEditPatient(p); }}>
                  Edit details
                </button>
              )}
              {hasPerm(user, 'visits.create') && (
                <button type="button" className="btn btn-accent" onClick={() => { const p = historyPatient; setHistoryPatient(null); openNewVisit(p); }}>
                  + New visit
                </button>
              )}
              {hasPerm(user, 'consultation.write') && historyPatient.encounters?.[0] && (
                <button type="button" className="btn btn-primary" onClick={() => { const vid = historyPatient.encounters[0].id; setHistoryPatient(null); onOpenConsultation?.(vid); }}>
                  Open latest consultation
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={() => setHistoryPatient(null)}>Close</button>
            </div>
          </>
        )}
      </Modal>

        <Modal isOpen={Boolean(threadVisit)} onClose={() => setThreadVisit(null)} title={threadVisit ? `Messages · ${threadVisit.visit_no} · ${threadVisit.patient_name}` : ''} maxWidth={560}>
        {threadVisit && <Thread type="visit" id={threadVisit.id} user={user} notify={notify} placeholder="e.g. Patient is waiting at the cashier" />}
      </Modal>

      <Modal isOpen={Boolean(mergeFor)} onClose={() => setMergeFor(null)} title="Request Duplicate Merge" maxWidth={480}>

      {mergeFor && (
          <>
            <p className="hint" style={{ marginTop: 0 }}>Duplicate record: <strong>{mergeFor.full_name}</strong> ({mergeFor.mrn}). All visits, bills and results move to the record you keep. The Hospital Administrator must approve.</p>
            <form onSubmit={submitMerge}>
              <div className="form-field">
                <label>Record to keep *</label>
                <select className="select" required value={mergeForm.primary_id} onChange={(e) => setMergeForm({ ...mergeForm, primary_id: e.target.value })}>
                  <option value="">Select the correct patient record</option>
                  {patients.filter((x) => x.id !== mergeFor.id).map((x) => <option key={x.id} value={x.id}>{x.mrn} — {x.full_name} ({x.phone})</option>)}
                </select>
              </div>
              <div className="form-field">
                <label>Reason *</label>
                <textarea className="textarea" rows="2" required minLength={5} value={mergeForm.reason} onChange={(e) => setMergeForm({ ...mergeForm, reason: e.target.value })} placeholder="e.g. Same person registered twice with different spelling" />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setMergeFor(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Send Request</button>
              </div>
            </form>
          </>
        )}
      </Modal>
    </>
  );
}
