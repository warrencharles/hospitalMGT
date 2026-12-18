import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';

export default function AppointmentModal({ isOpen, patients, doctors, onClose, onSaved, notify }) {
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    patient_id: '',
    doctor_id: '',
    appointment_date: today,
    appointment_time: '10:00',
    reason: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm({
      patient_id: patients[0]?.id ? String(patients[0].id) : '',
      doctor_id: doctors[0]?.id ? String(doctors[0].id) : '',
      appointment_date: today,
      appointment_time: '10:00',
      reason: '',
      notes: '',
    });
  }, [isOpen, patients, doctors, today]);

  if (!isOpen) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          patient_id: Number(form.patient_id),
          doctor_id: Number(form.doctor_id),
        }),
      });
      notify('Appointment booked');
      onSaved();
      onClose();
    } catch (err) {
      notify(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <h3 style={{ marginTop: 0 }}>Book Appointment</h3>
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field full">
              <label>Patient *</label>
              <select
                className="select"
                value={form.patient_id}
                onChange={(e) => setForm({ ...form, patient_id: e.target.value })}
                required
              >
                <option value="">Select patient...</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name} ({p.mrn})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field full">
              <label>Doctor *</label>
              <select
                className="select"
                value={form.doctor_id}
                onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}
                required
              >
                <option value="">Select doctor...</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} — {d.specialty} ({d.room_number})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Date *</label>
              <input
                type="date"
                className="input"
                value={form.appointment_date}
                onChange={(e) => setForm({ ...form, appointment_date: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Time *</label>
              <input
                type="time"
                className="input"
                value={form.appointment_time}
                onChange={(e) => setForm({ ...form, appointment_time: e.target.value })}
                required
              />
            </div>
            <div className="form-field full">
              <label>Reason for Visit</label>
              <input
                className="input"
                placeholder="e.g., Consultation, Follow-up, Checkup"
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
              />
            </div>
            <div className="form-field full">
              <label>Notes</label>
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
              {saving ? 'Booking...' : 'Book Appointment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
