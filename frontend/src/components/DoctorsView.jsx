import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

const DOC_BADGE = {
  Available: 'badge-success',
  'In Consultation': 'badge-warning',
  'Off Duty': 'badge-muted',
};

export default function DoctorsView({ notify }) {
  const [doctors, setDoctors] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    specialty: '',
    phone: '',
    room_number: '',
    status: 'Available',
  });

  async function loadDoctors() {
    try {
      setDoctors(await apiFetch('/api/doctors'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadDoctors();
  }, []);

  useRealtimeSync(loadDoctors);

  async function addDoctor(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/doctors', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      notify('Doctor added');
      setModalOpen(false);
      setForm({ name: '', specialty: '', phone: '', room_number: '', status: 'Available' });
      loadDoctors();
    } catch (err) {
      notify(err.message);
    }
  }

  async function updateStatus(id, status) {
    try {
      await apiFetch(`/api/doctors/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(`Doctor status updated to ${status}`);
      loadDoctors();
    } catch (err) {
      notify(err.message);
    }
  }

  async function deleteDoctor(id, name) {
    if (!window.confirm(`Remove ${name} from directory?`)) return;
    try {
      await apiFetch(`/api/doctors/${id}`, { method: 'DELETE' });
      notify('Doctor removed');
      loadDoctors();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h3>Doctors &amp; Consultation Rooms</h3>
        <button className="btn btn-primary" onClick={() => setModalOpen(true)}>
          + Add Doctor
        </button>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Doctor</th>
              <th>Specialty</th>
              <th>Room</th>
              <th>Phone</th>
              <th>Availability</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {doctors.map((d) => (
              <tr key={d.id}>
                <td><strong>{d.name}</strong></td>
                <td>{d.specialty}</td>
                <td>{d.room_number || '-'}</td>
                <td>{d.phone || '-'}</td>
                <td>
                  <span className={`badge ${DOC_BADGE[d.status] || 'badge-muted'}`}>{d.status}</span>
                </td>
                <td>
                  <div className="toolbar">
                    <select
                      className="select"
                      style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                      value={d.status}
                      onChange={(e) => updateStatus(d.id, e.target.value)}
                    >
                      <option value="Available">Available</option>
                      <option value="In Consultation">In Consultation</option>
                      <option value="Off Duty">Off Duty</option>
                    </select>
                    <button className="btn btn-danger btn-sm" onClick={() => deleteDoctor(d.id, d.name)}>
                      Remove
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginTop: 0 }}>Add Doctor</h3>
            <form onSubmit={addDoctor}>
              <div className="form-grid">
                <div className="form-field full">
                  <label>Full Name *</label>
                  <input
                    className="input"
                    placeholder="Dr. ..."
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>
                <div className="form-field">
                  <label>Specialty *</label>
                  <input
                    className="input"
                    placeholder="e.g., Cardiology"
                    value={form.specialty}
                    onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                    required
                  />
                </div>
                <div className="form-field">
                  <label>Room Number</label>
                  <input
                    className="input"
                    placeholder="e.g., Room 201"
                    value={form.room_number}
                    onChange={(e) => setForm({ ...form, room_number: e.target.value })}
                  />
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
                  <label>Initial Status</label>
                  <select
                    className="select"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="Available">Available</option>
                    <option value="In Consultation">In Consultation</option>
                    <option value="Off Duty">Off Duty</option>
                  </select>
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save Doctor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
