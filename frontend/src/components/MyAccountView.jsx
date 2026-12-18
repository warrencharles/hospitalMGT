import { useState } from 'react';
import { apiFetch } from '../api.js';

export default function MyAccountView({ currentUser, notify }) {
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
        <p><strong>Role:</strong> <span className="badge badge-info">{currentUser.role}</span></p>
        <div className="toolbar" style={{ gap: 4 }}>
          {(currentUser.permissions || []).map((p) => <span key={p} className="badge badge-muted">{p}</span>)}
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
            <label>New Password (min 6 chars)</label>
            <input type="password" className="input" value={pwForm.new_password} onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })} required />
          </div>
          <button className="btn btn-primary" type="submit">Update Password</button>
        </form>
      </div>
    </div>
  );
}
