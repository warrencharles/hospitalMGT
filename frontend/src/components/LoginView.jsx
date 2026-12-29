import { useState } from 'react';
import { apiFetch } from '../api.js';

const DEMO_ACCOUNTS = [
  ['System Admin', 'admin', 'admin123'],
  ['Hospital Admin', 'director', 'director123'],
  ['Reception', 'reception', 'reception123'],
  ['Cashier', 'cashier', 'cashier123'],
  ['Nurse', 'nurse', 'nurse123'],
  ['Doctor', 'doctor', 'doctor123'],
  ['Lab', 'lab', 'lab123'],
  ['Radiology', 'radiology', 'rad123'],
  ['Pharmacy', 'pharmacy', 'pharm123'],
  ['Accountant', 'accountant', 'acc123'],
  ['Auditor', 'auditor', 'audit123'],
];

export default function LoginView({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      onLogin(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="brand-row">
          <div className="brand-mark">JP</div>
          <div>
            <h2 style={{ margin: 0, fontSize: 15.5, lineHeight: 1.2 }}>JUPITER POLYCLINIC</h2>
            <small style={{ color: 'var(--muted)', fontSize: 11.5 }}>
              Hospital Information Management System
            </small>
          </div>
        </div>

        {error && <div className="alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-field" style={{ marginBottom: 10 }}>
            <label htmlFor="login-username">Username</label>
            <input
              id="login-username"
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
              required
            />
          </div>
          <div className="form-field" style={{ marginBottom: 12 }}>
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <details className="demo-details">
          <summary>Staff Test Accounts</summary>
          <div className="demo-pills">
            {DEMO_ACCOUNTS.map(([label, u, p]) => (
              <button
                key={u}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setUsername(u);
                  setPassword(p);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </details>

      </div>
    </div>
  );
}
