import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useConfirm } from '../confirm.jsx';

export default function SecurityView({ currentUser, notify }) {
  const confirm = useConfirm();
  const canEdit = hasPerm(currentUser, 'admin.security');
  const [tab, setTab] = useState(canEdit ? 'policy' : 'logins');
  const [policy, setPolicy] = useState({});
  const [sessions, setSessions] = useState([]);
  const [logins, setLogins] = useState([]);
  const [locked, setLocked] = useState([]);

  async function load() {
    try {
      const calls = [apiFetch('/api/system/login-history'), apiFetch('/api/sessions')];
      if (canEdit) calls.push(apiFetch('/api/system/policy'), apiFetch('/api/system/locked'));
      const [l, s, p, lk] = await Promise.all(calls);
      setLogins(l);
      setSessions(s);
      if (p) setPolicy(p);
      if (lk) setLocked(lk);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => { load(); }, []);

  async function savePolicy(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/system/policy', { method: 'PUT', body: JSON.stringify(policy) });
      notify('Security policy saved');
      load();
    } catch (err) {
      notify(err.message);
    }
  }

  async function endSession(s) {
    const ok = await confirm({ title: `Sign ${s.full_name} out of this session?`, message: `Started ${s.created_at}${s.ip_address ? ` from ${s.ip_address}` : ''}. They will need to sign in again on that computer.`, confirmLabel: 'End session', tone: 'danger' });
    if (!ok) return;
    try {
      await apiFetch(`/api/sessions/${s.session_id}`, { method: 'DELETE' });
      notify('Session ended');
      load();
    } catch (err) {
      notify(err.message);
    }
  }

  async function unlock(id) {
    try {
      await apiFetch(`/api/system/unlock/${id}`, { method: 'POST', body: '{}' });
      notify('Account unlocked');
      load();
    } catch (err) {
      notify(err.message);
    }
  }

  const field = (key, label, hint) => (
    <div className="form-field">
      <label>{label}</label>
      <input type="number" min="1" className="input" value={policy[key] || ''} onChange={(e) => setPolicy({ ...policy, [key]: e.target.value })} />
      <small className="hint">{hint}</small>
    </div>
  );

  return (
    <>
      <div className="tabs">
        {canEdit && <button className={`tab-btn ${tab === 'policy' ? 'active' : ''}`} onClick={() => setTab('policy')}>Security Policy</button>}
        <button className={`tab-btn ${tab === 'logins' ? 'active' : ''}`} onClick={() => setTab('logins')}>Login History</button>
        <button className={`tab-btn ${tab === 'sessions' ? 'active' : ''}`} onClick={() => setTab('sessions')}>Sessions</button>
        {canEdit && <button className={`tab-btn ${tab === 'locked' ? 'active' : ''}`} onClick={() => setTab('locked')}>Locked Accounts ({locked.length})</button>}
      </div>

      {tab === 'policy' && canEdit && (
        <div className="card">
          <div className="card-header"><h3>Sign-in &amp; Session Policy</h3></div>
          <form onSubmit={savePolicy}>
            <div className="form-grid-3">
              {field('session_timeout_minutes', 'Session timeout (minutes)', 'Inactive users are signed out. Minimum 5.')}
              {field('min_password_length', 'Minimum password length', 'Applies to password changes. Minimum 8.')}
              {field('lockout_attempts', 'Failed attempts before lock', 'Account locks after this many wrong passwords.')}
              {field('lockout_minutes', 'Lock duration (minutes)', 'An administrator can unlock sooner.')}
            </div>
            <div style={{ marginTop: 14 }}><button className="btn btn-primary" type="submit">Save Policy</button></div>
          </form>
        </div>
      )}

      {tab === 'logins' && (
        <div className="card">
          <div className="card-header"><h3>Login History</h3><span className="badge badge-muted">Latest 200</span></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Username</th><th>Result</th><th>Reason</th><th>IP Address</th></tr></thead>
              <tbody>
                {logins.map((l) => (
                  <tr key={l.id}>
                    <td>{l.created_at}</td>
                    <td><strong>{l.username}</strong></td>
                    <td><span className={`badge ${l.success ? 'badge-success' : 'badge-danger'}`}>{l.success ? 'Success' : 'Failed'}</span></td>
                    <td>{l.reason || '-'}</td>
                    <td>{l.ip_address || '-'}</td>
                  </tr>
                ))}
                {logins.length === 0 && <tr><td colSpan="5" className="empty-cell">No sign-ins recorded.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'sessions' && (
        <div className="card">
          <div className="card-header"><h3>Sessions</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>User</th><th>Role</th><th>IP Address</th><th>Signed In</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {sessions.map((s) => {
                  const expired = s.revoked === 1 || Math.floor(Date.now() / 1000) > s.expires_at;
                  return (
                    <tr key={s.session_id}>
                      <td><strong>{s.full_name}</strong> <span className="muted">({s.username})</span></td>
                      <td>{s.role.replace('_', ' ')}</td>
                      <td>{s.ip_address || '-'}</td>
                      <td>{s.created_at}</td>
                      <td><span className={`badge ${expired ? 'badge-muted' : 'badge-success'}`}>{s.revoked ? 'Signed out' : expired ? 'Expired' : 'Active'}</span></td>
                      <td className="row-actions">{canEdit && !expired && <button className="btn btn-secondary btn-sm" onClick={() => endSession(s)}>End session</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'locked' && canEdit && (
        <div className="card">
          <div className="card-header"><h3>Locked Accounts</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>User</th><th>Role</th><th>Locked Until</th><th></th></tr></thead>
              <tbody>
                {locked.map((u) => (
                  <tr key={u.id}>
                    <td><strong>{u.full_name}</strong> <span className="muted">({u.username})</span></td>
                    <td>{u.role.replace('_', ' ')}</td>
                    <td>{new Date(u.locked_until * 1000).toLocaleTimeString()}</td>
                    <td><button className="btn btn-secondary btn-sm" onClick={() => unlock(u.id)}>Unlock</button></td>
                  </tr>
                ))}
                {locked.length === 0 && <tr><td colSpan="4" className="empty-cell">No locked accounts.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
