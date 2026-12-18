import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';

export default function StaffNetworkView({ currentUser, notify }) {
  const [health, setHealth] = useState(null);
  const [staff, setStaff] = useState([]);
  const [form, setForm] = useState({
    username: '',
    full_name: '',
    password: '',
    role: 'receptionist',
  });

  async function loadInfo() {
    try {
      const h = await apiFetch('/api/health');
      setHealth(h);
      if (currentUser?.role === 'admin') {
        const s = await apiFetch('/api/staff');
        setStaff(s);
      }
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadInfo();
  }, []);

  async function createStaff(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/staff', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      notify('Staff account created');
      setForm({ username: '', full_name: '', password: '', role: 'receptionist' });
      loadInfo();
    } catch (err) {
      notify(err.message);
    }
  }

  async function deleteStaff(id, username) {
    if (!window.confirm(`Delete staff user ${username}?`)) return;
    try {
      await apiFetch(`/api/staff/${id}`, { method: 'DELETE' });
      notify('Staff user removed');
      loadInfo();
    } catch (err) {
      notify(err.message);
    }
  }

  const port = health?.port || '8080';
  const lanIps = health?.lan_ips || [];

  return (
    <>
      <div className="card">
        <div className="card-header">
          <h3>Multi-PC Local Network Access</h3>
          <span className="badge badge-success">Server Online (PHP {health?.php_version || '...'})</span>
        </div>
        <p style={{ marginTop: 0, color: 'var(--muted)' }}>
          Any computer, tablet, or reception desk on the same LAN/Wi-Fi can open this Hospital Management System in a browser using the dedicated IP address below:
        </p>
        <div className="code-box">
          <div><strong>Current Browser URL:</strong> {window.location.origin}</div>
          {lanIps.length > 0 ? (
            lanIps.map((ip) => (
              <div key={ip}><strong>LAN Access URL:</strong> http://{ip}:{port}</div>
            ))
          ) : (
            <div>Run <code>setup-network.ps1</code> or <code>ipconfig</code> to view the host&apos;s static LAN IP.</div>
          )}
        </div>
      </div>

      {currentUser?.role === 'admin' && (
        <div className="card">
          <div className="card-header">
            <h3>Staff User Accounts</h3>
          </div>

          <form onSubmit={createStaff} style={{ marginBottom: 20 }}>
            <div className="form-grid">
              <div className="form-field">
                <label>Username *</label>
                <input
                  className="input"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Full Name *</label>
                <input
                  className="input"
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Password *</label>
                <input
                  type="password"
                  className="input"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Role</label>
                <select
                  className="select"
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })}
                >
                  <option value="receptionist">Receptionist</option>
                  <option value="doctor">Doctor</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <button className="btn btn-primary" type="submit">+ Add Staff Account</button>
            </div>
          </form>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Full Name</th>
                  <th>Role</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.username}</strong></td>
                    <td>{u.full_name}</td>
                    <td><span className="badge badge-info">{u.role}</span></td>
                    <td>{u.created_at}</td>
                    <td>
                      {u.id !== currentUser.id && (
                        <button className="btn btn-danger btn-sm" onClick={() => deleteStaff(u.id, u.username)}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
