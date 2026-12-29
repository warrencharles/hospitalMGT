import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { useConfirm } from '../confirm.jsx';

const AREAS = { dashboard: 'Dashboard', patients: 'Patients', visits: 'Visits', billing: 'Billing', nursing: 'Nursing', consultation: 'Consultation', lab: 'Laboratory', radiology: 'Radiology', pharmacy: 'Pharmacy', reports: 'Reports', audit: 'Audit', admin: 'Administration', services: 'Services', users: 'Users', alerts: 'Alerts' };
const ROLE_NAMES = { system_admin: 'System Administrator', hospital_admin: 'Hospital Administrator', receptionist: 'Receptionist', cashier: 'Cashier', nurse: 'Nurse', doctor: 'Doctor', lab_tech: 'Laboratory Technician', radiologist: 'Radiology Personnel', pharmacist: 'Pharmacist', accountant: 'Accountant', auditor: 'Auditor' };

export default function MyAccountView({ currentUser, notify }) {
  const confirm = useConfirm();
  const [sessions, setSessions] = useState([]);

  async function loadSessions() {
    try {
      setSessions(await apiFetch('/api/my-sessions'));
    } catch {
      setSessions([]);
    }
  }

  useEffect(() => { loadSessions(); }, []);

  async function endSession(s) {
    const ok = await confirm({ title: 'Sign out of that computer?', message: `${s.ip_address || 'Unknown address'} · signed in ${s.created_at}`, confirmLabel: 'Sign out there', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/sessions/${s.session_id}`, { method: 'DELETE' });
      notify('That sign-in was ended');
      loadSessions();
    } catch (err) {
      notify(err.message);
    }
  }

  async function endOthers() {
    const others = sessions.filter((s) => !s.is_current && !s.revoked && s.expires_at * 1000 > Date.now());
    if (others.length === 0) return;
    const ok = await confirm({ title: `Sign out ${others.length} other sign-in${others.length > 1 ? 's' : ''}?`, message: 'You stay signed in here. Use this if you forgot to sign out on another computer.', confirmLabel: 'Sign out others', tone: 'danger' });
    if (!ok) return;
    try {
      await Promise.all(others.map((s) => apiFetch(`/api/sessions/${s.session_id}`, { method: 'DELETE' })));
      notify('Other sign-ins ended');
      loadSessions();
    } catch (err) {
      notify(err.message);
    }
  }

  const nice = (p) => { const [a, ...rest] = p.split('.'); return `${AREAS[a] || a} · ${rest.join(' ').replace(/_/g, ' ')}`; };
  const live = sessions.filter((s) => !s.revoked && s.expires_at * 1000 > Date.now());
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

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

  return (
    <div className="form-grid">
      <div className="card">
        <div className="card-header"><h3>Profile &amp; Permissions</h3></div>
        <p style={{ marginTop: 0 }}><strong>Name:</strong> {currentUser.full_name}</p>
        <p><strong>Username:</strong> {currentUser.username}</p>
        <p><strong>Role:</strong> <span className="badge badge-info">{ROLE_NAMES[currentUser.role] || currentUser.role}</span></p>
        <div className="toolbar" style={{ gap: 4 }}>
          {(currentUser.permissions || []).map((p) => <span key={p} className="badge badge-muted">{nice(p)}</span>)}
        </div>
      </div>

      <div className="card" style={{ gridColumn: '1 / -1' }}>
        <div className="card-header">
          <h3>Where you are signed in ({live.length})</h3>
          {live.length > 1 && <button className="btn btn-secondary btn-sm" onClick={endOthers}>Sign out other computers</button>}
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Computer address</th><th>Signed in</th><th>Last active</th><th></th></tr></thead>
            <tbody>
              {live.map((s) => (
                <tr key={s.session_id}>
                  <td>{s.ip_address || 'Unknown'} {s.is_current && <span className="badge badge-success" style={{ marginLeft: 6 }}>This computer</span>}</td>
                  <td>{s.created_at}</td>
                  <td>{new Date(s.last_activity * 1000).toLocaleString()}</td>
                  <td className="row-actions">{!s.is_current && <button className="btn btn-secondary btn-sm" onClick={() => endSession(s)}>Sign out</button>}</td>
                </tr>
              ))}
              {live.length === 0 && <tr><td colSpan="4" className="empty-cell">No active sign-ins.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-header"><h3>Change Password</h3></div>
        <form onSubmit={changePassword}>
          <div className="form-field" style={{ marginBottom: 10 }}>
            <label>Current Password</label>
            <input type="password" className="input" value={pwForm.current_password} onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })} required />
          </div>
          <div className="form-field" style={{ marginBottom: 12 }}>
            <label>New Password (min 8 characters)</label>
            <input type="password" className="input" value={pwForm.new_password} onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })} required />
          </div>
          <button className="btn btn-primary" type="submit">Update Password</button>
        </form>
      </div>
    </div>
  );
}
