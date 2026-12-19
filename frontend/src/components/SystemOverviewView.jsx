import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

const gb = (b) => `${(b / 1024 ** 3).toFixed(1)} GB`;
const mb = (b) => `${(b / 1024 ** 2).toFixed(1)} MB`;

export default function SystemOverviewView({ user, notify, goTo }) {
  const [o, setO] = useState(null);
  const [errors, setErrors] = useState([]);

  async function load() {
    try {
      setO(await apiFetch('/api/system/overview'));
      if (hasPerm(user, 'admin.health')) setErrors(await apiFetch('/api/system/errors'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => { load(); }, []);
  useRealtimeSync(load);

  if (!o) return <div className="card">Loading...</div>;
  const diskUsed = o.disk_total ? Math.round(((o.disk_total - o.disk_free) / o.disk_total) * 100) : 0;
  const backupAge = o.last_backup ? (Date.now() - new Date(o.last_backup.replace(' ', 'T')).getTime()) / 36e5 : null;
  const backupOk = backupAge !== null && backupAge < 36;

  return (
    <>
      <div className="stats-grid">
        <button type="button" className="stat-card stat-card-link" onClick={() => goTo && goTo('users')}>
          <div className="stat-label">Active Accounts</div>
          <div className="stat-value">{o.users_active}<span className="stat-sub"> / {o.users_total}</span></div>
        </button>
        <button type="button" className="stat-card stat-card-link" onClick={() => goTo && goTo('users')}>
          <div className="stat-label">Signed-in Sessions</div>
          <div className="stat-value">{o.sessions_active}</div>
        </button>
        <button type="button" className="stat-card stat-card-link" onClick={() => goTo && goTo('security')}>
          <div className="stat-label">Failed Sign-ins (24h)</div>
          <div className="stat-value" style={{ color: o.failed_logins_24h > 5 ? 'var(--danger)' : undefined }}>{o.failed_logins_24h}</div>
        </button>
        <button type="button" className="stat-card stat-card-link" onClick={() => goTo && goTo('security')}>
          <div className="stat-label">Locked Accounts</div>
          <div className="stat-value" style={{ color: o.users_locked ? 'var(--warning)' : undefined }}>{o.users_locked}</div>
        </button>
        <button type="button" className="stat-card stat-card-link" onClick={() => goTo && goTo('users')}>
          <div className="stat-label">Pending Access Requests</div>
          <div className="stat-value">{o.pending_access_requests}</div>
        </button>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header"><h3>Server Health</h3></div>
          <dl className="kv">
            <dt>Application version</dt><dd>{o.app_version}</dd>
            <dt>PHP version</dt><dd>{o.php_version}</dd>
            <dt>Server time</dt><dd>{o.server_time}</dd>
            <dt>Database size</dt><dd>{mb(o.db_size)}</dd>
            <dt>Disk space</dt><dd>{gb(o.disk_free)} free ({diskUsed}% used)</dd>
            <dt>Address</dt><dd>{window.location.host}</dd>
          </dl>
        </div>
        <div className="card">
          <div className="card-header">
            <h3>Backup Status</h3>
            {goTo && <button className="btn btn-secondary btn-sm" onClick={() => goTo('backup')}>Manage</button>}
          </div>
          <dl className="kv">
            <dt>Status</dt><dd><span className={`badge ${backupOk ? 'badge-success' : 'badge-danger'}`}>{backupOk ? 'Up to date' : 'Backup overdue'}</span></dd>
            <dt>Last backup</dt><dd>{o.last_backup || 'Never'}</dd>
            <dt>Schedule</dt><dd style={{ textTransform: 'capitalize' }}>{o.backup_schedule}</dd>
            <dt>Stored copies</dt><dd>{o.backup_count}</dd>
          </dl>
        </div>
      </div>

      {hasPerm(user, 'admin.health') && (
        <div className="card">
          <div className="card-header"><h3>Technical Errors</h3><span className="badge badge-muted">Latest {errors.length}</span></div>
          {errors.length === 0 ? (
            <div className="empty-state">No errors recorded.</div>
          ) : (
            <div className="code-box" style={{ maxHeight: 220, overflow: 'auto' }}>
              {errors.slice(0, 20).map((l, i) => <div key={i}>{l}</div>)}
            </div>
          )}
        </div>
      )}
    </>
  );
}
