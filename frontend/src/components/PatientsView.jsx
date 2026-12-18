import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import PatientModal from './PatientModal.jsx';

export default function PatientsView({ notify }) {
  const [patients, setPatients] = useState([]);
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState(null);

  async function loadPatients(search = query) {
    try {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      const rows = await apiFetch(`/api/patients${qs}`);
      setPatients(rows);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadPatients('');
  }, []);

  useRealtimeSync(() => loadPatients(query));

  function openNew() {
    setEditingPatient(null);
    setModalOpen(true);
  }

  function openEdit(p) {
    setEditingPatient(p);
    setModalOpen(true);
  }

  async function deletePatient(id, name) {
    if (!window.confirm(`Delete patient record for ${name}?`)) return;
    try {
      await apiFetch(`/api/patients/${id}`, { method: 'DELETE' });
      notify('Patient deleted');
      loadPatients();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h3>Patient Registry</h3>
        <div className="toolbar">
          <input
            className="input input-inline"
            placeholder="Search name, MRN, or phone..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              loadPatients(e.target.value);
            }}
          />
          <button className="btn btn-primary" onClick={openNew}>
            + Register Patient
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>MRN</th>
              <th>Full Name</th>
              <th>Gender / DOB</th>
              <th>Phone</th>
              <th>Blood</th>
              <th>Emergency Contact</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {patients.length === 0 ? (
              <tr>
                <td colSpan="7" style={{ color: 'var(--muted)' }}>
                  No matching patients found.
                </td>
              </tr>
            ) : (
              patients.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.mrn}</strong></td>
                  <td>
                    <strong>{p.full_name}</strong>
                    {p.notes && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{p.notes}</div>}
                  </td>
                  <td>{p.gender} {p.dob ? `(${p.dob})` : ''}</td>
                  <td>{p.phone || '-'}</td>
                  <td>{p.blood_group ? <span className="badge badge-info">{p.blood_group}</span> : '-'}</td>
                  <td>{p.emergency_contact || '-'}</td>
                  <td>
                    <div className="toolbar">
                      <button className="btn btn-secondary btn-sm" onClick={() => openEdit(p)}>
                        Edit
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => deletePatient(p.id, p.full_name)}>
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

      <PatientModal
        isOpen={modalOpen}
        patient={editingPatient}
        onClose={() => setModalOpen(false)}
        onSaved={() => loadPatients()}
        notify={notify}
      />
    </div>
  );
}
