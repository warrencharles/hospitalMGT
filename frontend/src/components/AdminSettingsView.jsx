import { useEffect, useState } from 'react';
import { apiFetch, getToken, hasPerm } from '../api.js';

const ROLES = [
  ['system_admin', 'System Administrator'],
  ['hospital_admin', 'Hospital Administrator'],
  ['receptionist', 'Receptionist'],
  ['cashier', 'Cashier'],
  ['nurse', 'Nurse'],
  ['doctor', 'Doctor'],
  ['lab_tech', 'Laboratory Technician'],
  ['radiologist', 'Radiology Personnel'],
  ['pharmacist', 'Pharmacist'],
  ['accountant', 'Accountant'],
  ['auditor', 'Auditor'],
];

export default function AdminSettingsView({ currentUser, notify }) {
  const canUsers = hasPerm(currentUser, 'admin.users');
  const canSettings = hasPerm(currentUser, 'admin.settings');
  const canBackup = hasPerm(currentUser, 'admin.backup');
  const canAudit = hasPerm(currentUser, 'audit.view');

  const [health, setHealth] = useState(null);
  const [settings, setSettings] = useState({});
  const [users, setUsers] = useState([]);
  const [rolesMatrix, setRolesMatrix] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [newUser, setNewUser] = useState({ username: '', full_name: '', password: '', role: 'receptionist', department: '' });
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

  async function loadAll() {
    try {
      setHealth(await apiFetch('/api/health'));
      if (canSettings) setSettings(await apiFetch('/api/settings'));
      if (canUsers) setUsers(await apiFetch('/api/users'));
      if (canUsers || canAudit) setRolesMatrix(await apiFetch('/api/roles'));
      if (canAudit) setAuditLogs(await apiFetch('/api/audit-logs'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function saveSettings(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(settings) });
      notify('Clinic settings saved');
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function createUser(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      notify('User account created');
      setNewUser({ username: '', full_name: '', password: '', role: 'receptionist', department: '' });
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function toggleUserActive(u) {
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: u.is_active ? 0 : 1 }),
      });
      notify(`Account ${u.username} updated`);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function changeUserRole(u, role) {
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      notify(`Updated ${u.username} role to ${role}`);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function downloadBackup() {
    try {
      const res = await fetch('/api/backup', { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error('Backup failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `jupiter_polyclinic_backup_${new Date().toISOString().slice(0, 10)}.db`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Database backup downloaded');
    } catch (err) {
      notify(err.message);
    }
  }

  async function changePassword(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/change-password', { method: 'POST', body: JSON.stringify(pwForm) });
      notify('Password updated');
      setPwForm({ current_password: '', new_password: '' });
    } catch (err) {
      notify(err.message);
    }
  }

  const port = health?.port || '8080';
  const lanIps = health?.lan_ips || [];

  return (
    <>
      <div className="form-grid">
        <div className="card">
          <div className="card-header"><h3>Network Access &amp; My Role</h3></div>
          <p style={{ marginTop: 0, fontSize: 13 }}>
            Signed in as <strong>{currentUser.full_name}</strong> · Role: <span className="badge badge-info">{currentUser.role}</span>
          </p>
          <div className="code-box">
            <div><strong>Current URL:</strong> {window.location.origin}</div>
            {lanIps.map((ip) => <div key={ip}><strong>LAN URL:</strong> http://{ip}:{port}</div>)}
          </div>
          {canBackup && (
            <div style={{ marginTop: 14 }}>
              <button className="btn btn-accent" onClick={downloadBackup}>Download Database Backup (.db)</button>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header"><h3>Change My Password</h3></div>
          <form onSubmit={changePassword}>
            <div className="form-field" style={{ marginBottom: 10 }}>
              <label>Current Password</label>
              <input type="password" className="input" value={pwForm.current_password} onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })} required />
            </div>
            <div className="form-field" style={{ marginBottom: 12 }}>
              <label>New Password (min 6 chars)</label>
              <input type="password" className="input" value={pwForm.new_password} onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })} required />
            </div>
            <button className="btn btn-primary" type="submit">Update Password</button>
          </form>
        </div>
      </div>

      {canSettings && (
        <div className="card">
          <div className="card-header"><h3>Hospital Configuration</h3></div>
          <form onSubmit={saveSettings}>
            <div className="form-grid-3">
              <div className="form-field"><label>Clinic Name</label><input className="input" value={settings.clinic_name || ''} onChange={(e) => setSettings({ ...settings, clinic_name: e.target.value })} /></div>
              <div className="form-field"><label>Tagline</label><input className="input" value={settings.tagline || ''} onChange={(e) => setSettings({ ...settings, tagline: e.target.value })} /></div>
              <div className="form-field"><label>Currency</label><input className="input" value={settings.currency || ''} onChange={(e) => setSettings({ ...settings, currency: e.target.value })} /></div>
              <div className="form-field"><label>Address</label><input className="input" value={settings.address || ''} onChange={(e) => setSettings({ ...settings, address: e.target.value })} /></div>
              <div className="form-field"><label>Phone</label><input className="input" value={settings.phone || ''} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} /></div>
              <div className="form-field"><label>MRN Prefix</label><input className="input" value={settings.mrn_prefix || ''} onChange={(e) => setSettings({ ...settings, mrn_prefix: e.target.value })} /></div>
            </div>
            <div style={{ marginTop: 12 }}><button className="btn btn-primary" type="submit">Save Configuration</button></div>
          </form>
        </div>
      )}

      {canUsers && (
        <div className="card">
          <div className="card-header"><h3>User Management</h3></div>
          <form onSubmit={createUser} className="toolbar" style={{ marginBottom: 14 }}>
            <input className="input" style={{ width: 130 }} placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} required />
            <input className="input" style={{ width: 180 }} placeholder="Full Name" value={newUser.full_name} onChange={(e) => setNewUser({ ...newUser, full_name: e.target.value })} required />
            <input type="password" className="input" style={{ width: 130 }} placeholder="Password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} required />
            <select className="select" style={{ width: 180 }} value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
              {ROLES.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
            </select>
            <button className="btn btn-primary" type="submit">+ Add User</button>
          </form>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Username</th><th>Full Name</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.username}</strong></td>
                    <td>{u.full_name}</td>
                    <td>
                      {u.id !== currentUser.id ? (
                        <select className="select" style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }} value={u.role} onChange={(e) => changeUserRole(u, e.target.value)}>
                          {ROLES.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                        </select>
                      ) : (
                        <span className="badge badge-info">{u.role}</span>
                      )}
                    </td>
                    <td><span className={`badge ${u.is_active ? 'badge-success' : 'badge-danger'}`}>{u.is_active ? 'Active' : 'Disabled'}</span></td>
                    <td>
                      {u.id !== currentUser.id && (
                        <button className="btn btn-secondary btn-sm" onClick={() => toggleUserActive(u)}>
                          {u.is_active ? 'Deactivate' : 'Activate'}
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

      {rolesMatrix.length > 0 && (
        <div className="card">
          <div className="card-header"><h3>Role Permissions Matrix</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Role</th><th>Assigned Permissions</th></tr></thead>
              <tbody>
                {rolesMatrix.map((r) => (
                  <tr key={r.role}>
                    <td style={{ whiteSpace: 'nowrap' }}><strong>{r.label}</strong> <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.role}</div></td>
                    <td>
                      <div className="toolbar" style={{ gap: 4 }}>
                        {r.permissions.map((p) => <span key={p} className="badge badge-muted">{p}</span>)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {canAudit && (
        <div className="card">
          <div className="card-header"><h3>System Audit Trail</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>User (Role)</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{l.created_at}</td>
                    <td><strong>{l.username}</strong> ({l.role})</td>
                    <td><span className="badge badge-info">{l.action}</span></td>
                    <td>{l.entity} {l.entity_id}</td>
                    <td>{l.details}</td>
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
