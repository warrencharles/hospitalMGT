import { useEffect, useState } from 'react';
import Portal from '../Portal.jsx';
import { apiFetch } from '../api.js';

const EMPTY_PATIENT = {
  full_name: '',
  dob: '',
  gender: 'Male',
  phone: '',
  address: '',
  blood_group: '',
  emergency_contact: '',
  notes: '',
};

export default function PatientModal({ isOpen, patient, onClose, onSaved, notify }) {
  const [form, setForm] = useState(EMPTY_PATIENT);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (patient) {
      setForm({
        full_name: patient.full_name || '',
        dob: patient.dob || '',
        gender: patient.gender || 'Other',
        phone: patient.phone || '',
        address: patient.address || '',
        blood_group: patient.blood_group || '',
        emergency_contact: patient.emergency_contact || '',
        notes: patient.notes || '',
      });
    } else {
      setForm(EMPTY_PATIENT);
    }
  }, [isOpen, patient]);

  if (!isOpen) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (patient?.id) {
        await apiFetch(`/api/patients/${patient.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        notify('Patient record updated');
      } else {
        await apiFetch('/api/patients', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        notify('New patient registered');
      }
      onSaved();
      onClose();
    } catch (err) {
      notify(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Portal><div className="modal-backdrop">
      <div className="modal">
        <h3 style={{ marginTop: 0 }}>{patient?.id ? 'Edit Patient' : 'Register New Patient'}</h3>
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field full">
              <label>Full Name *</label>
              <input
                className="input"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                autoFocus
                required
              />
            </div>
            <div className="form-field">
              <label>Date of Birth</label>
              <input
                type="date"
                className="input"
                value={form.dob}
                onChange={(e) => setForm({ ...form, dob: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Gender</label>
              <select
                className="select"
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="form-field">
              <label>Phone</label>
              <input
                className="input"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Blood Group</label>
              <select
                className="select"
                value={form.blood_group}
                onChange={(e) => setForm({ ...form, blood_group: e.target.value })}
              >
                <option value="">Unknown</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                  <option key={bg} value={bg}>{bg}</option>
                ))}
              </select>
            </div>
            <div className="form-field full">
              <label>Address</label>
              <input
                className="input"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
            <div className="form-field full">
              <label>Emergency Contact</label>
              <input
                className="input"
                placeholder="Name & phone number"
                value={form.emergency_contact}
                onChange={(e) => setForm({ ...form, emergency_contact: e.target.value })}
              />
            </div>
            <div className="form-field full">
              <label>Clinical Notes / Allergies</label>
              <textarea
                className="textarea"
                rows="2"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Patient'}
            </button>
          </div>
        </form>
      </div>
    </div></Portal>
  );
}
