import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import AppointmentModal from './AppointmentModal.jsx';

const STATUS_BADGE = {
  Scheduled: 'badge-info',
  'Checked In': 'badge-warning',
  Completed: 'badge-success',
  Cancelled: 'badge-danger',
};

export default function AppointmentsView({ notify }) {
  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [filterDate, setFilterDate] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  async function loadAll() {
    try {
      const params = new URLSearchParams();
      if (filterDate) params.set('date', filterDate);
      if (filterStatus) params.set('status', filterStatus);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const [appts, pats, docs] = await Promise.all([
        apiFetch(`/api/appointments${qs}`),
        apiFetch('/api/patients'),
        apiFetch('/api/doctors'),
      ]);
      setAppointments(appts);
      setPatients(pats);
      setDoctors(docs);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, [filterDate, filterStatus]);

  useRealtimeSync(loadAll);

  async function changeStatus(id, status) {
    try {
      await apiFetch(`/api/appointments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(`Appointment marked ${status}`);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function removeAppointment(id) {
    if (!window.confirm('Delete this appointment?')) return;
    try {
      await apiFetch(`/api/appointments/${id}`, { method: 'DELETE' });
      notify('Appointment deleted');
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h3>Appointments</h3>
        <div className="toolbar">
          <input
            type="date"
            className="input input-inline"
            style={{ minWidth: 160 }}
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
          />
          <select
            className="select"
            style={{ width: 'auto' }}
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="Scheduled">Scheduled</option>
            <option value="Checked In">Checked In</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>
          {(filterDate || filterStatus) && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setFilterDate('');
                setFilterStatus('');
              }}
            >
              Clear
            </button>
          )}
          <button className="btn btn-primary" onClick={() => setModalOpen(true)}>
            + Book Appointment
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date / Time</th>
              <th>Patient</th>
              <th>Doctor</th>
              <th>Reason</th>
              <th>Status</th>
              <th>Update Status</th>
            </tr>
          </thead>
          <tbody>
            {appointments.length === 0 ? (
              <tr>
                <td colSpan="6" style={{ color: 'var(--muted)' }}>
                  No appointments found.
                </td>
              </tr>
            ) : (
              appointments.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.appointment_date}</strong>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{a.appointment_time}</div>
                  </td>
                  <td>
                    <strong>{a.patient_name}</strong>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{a.mrn}</div>
                  </td>
                  <td>
                    {a.doctor_name}
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {a.specialty} • {a.room_number}
                    </div>
                  </td>
                  <td>
                    {a.reason || '-'}
                    {a.notes && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{a.notes}</div>}
                  </td>
                  <td>
                    <span className={`badge ${STATUS_BADGE[a.status] || 'badge-muted'}`}>{a.status}</span>
                  </td>
                  <td>
                    <div className="toolbar">
                      <select
                        className="select"
                        style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                        value={a.status}
                        onChange={(e) => changeStatus(a.id, e.target.value)}
                      >
                        <option value="Scheduled">Scheduled</option>
                        <option value="Checked In">Checked In</option>
                        <option value="Completed">Completed</option>
                        <option value="Cancelled">Cancelled</option>
                      </select>
                      <button className="btn btn-danger btn-sm" onClick={() => removeAppointment(a.id)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <AppointmentModal
        isOpen={modalOpen}
        patients={patients}
        doctors={doctors}
        onClose={() => setModalOpen(false)}
        onSaved={loadAll}
        notify={notify}
      />
    </div>
  );
}
