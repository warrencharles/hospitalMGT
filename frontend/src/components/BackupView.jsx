import { useEffect, useState } from 'react';
import Portal from '../Portal.jsx';
import { apiFetch, getToken, hasPerm } from '../api.js';

const fmtSize = (b) => `${(b / 1024 ** 2).toFixed(1)} MB`;

export default function BackupView({ currentUser, notify }) {
  const canManage = hasPerm(currentUser, 'admin.backup');
  const [files, setFiles] = useState([]);
  const [policy, setPolicy] = useState({ backup_schedule: 'daily', backup_retention: '14' });
  const [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState(null);

  async function load() {
    try {
      setFiles(await apiFetch('/api/system/backups'));
      if (hasPerm(currentUser, 'admin.security')) setPolicy(await apiFetch('/api/system/policy'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => { load(); }, []);

  async function backupNow() {
    setBusy(true);
    try {
      await apiFetch('/api/system/backups', { method: 'POST', body: '{}' });
      notify('Backup created');
      load();
    } catch (err) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveSchedule(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/system/policy', { method: 'PUT', body: JSON.stringify({ backup_schedule: policy.backup_schedule, backup_retention: policy.backup_retention }) });
      notify('Backup schedule saved');
    } catch (err) {
      notify(err.message);
    }
  }

  async function download(name) {
    try {
      const res = await fetch(`/api/system/backups/${name}`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error('Download failed');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify(err.message);
    }
  }

  async function stageRestore(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/system/restore', { method: 'POST', body: JSON.stringify(restore) });
      notify(res.message);
      setRestore(null);
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <>
      {canManage && hasPerm(currentUser, 'admin.security') && (
        <div className="card">
          <div className="card-header">
            <h3>Backup Schedule</h3>
            <button className="btn btn-primary btn-sm" onClick={backupNow} disabled={busy}>{busy ? 'Working...' : 'Back Up Now'}</button>
          </div>
          <form onSubmit={saveSchedule} className="toolbar">
            <div className="form-field">
              <label>Automatic backup</label>
              <select className="select" value={policy.backup_schedule} onChange={(e) => setPolicy({ ...policy, backup_schedule: e.target.value })}>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="off">Off</option>
              </select>
            </div>
            <div className="form-field">
              <label>Copies to keep</label>
              <input type="number" min="3" className="input" value={policy.backup_retention} onChange={(e) => setPolicy({ ...policy, backup_retention: e.target.value })} />
            </div>
            <button className="btn btn-secondary" type="submit" style={{ alignSelf: 'flex-end' }}>Save</button>
          </form>
          <p className="hint">Copies are stored on this server. Download a copy regularly to a separate drive kept off-site.</p>
        </div>
      )}

      <div className="card">
        <div className="card-header"><h3>Backup History</h3></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>File</th><th>Created</th><th>Size</th><th></th></tr></thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.name}>
                  <td>{f.name}</td>
                  <td>{f.created_at}</td>
                  <td>{fmtSize(f.size)}</td>
                  <td className="row-actions">
                    {canManage && <button className="btn btn-secondary btn-sm" onClick={() => download(f.name)}>Download</button>}
                    {canManage && <button className="btn btn-danger btn-sm" onClick={() => setRestore({ name: f.name, approved_by: '', reason: '', confirm: '' })}>Restore</button>}
                  </td>
                </tr>
              ))}
              {files.length === 0 && <tr><td colSpan="4" className="empty-cell">No backups yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {restore && (
        <Portal><div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>Restore Backup</h3>
            <p className="hint">Restoring replaces all current data with <strong>{restore.name}</strong>. A safety copy of today&apos;s data is made first. The restore is applied when the server restarts. Hospital management must approve.</p>
            <form onSubmit={stageRestore}>
              <div className="form-field"><label>Approved by (hospital management) *</label><input className="input" value={restore.approved_by} onChange={(e) => setRestore({ ...restore, approved_by: e.target.value })} required /></div>
              <div className="form-field"><label>Reason *</label><textarea className="textarea" rows="2" value={restore.reason} onChange={(e) => setRestore({ ...restore, reason: e.target.value })} required /></div>
              <div className="form-field"><label>Type RESTORE to confirm *</label><input className="input" value={restore.confirm} onChange={(e) => setRestore({ ...restore, confirm: e.target.value })} required /></div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setRestore(null)}>Cancel</button>
                <button type="submit" className="btn btn-danger" disabled={restore.confirm !== 'RESTORE'}>Stage Restore</button>
              </div>
            </form>
          </div>
        </div></Portal>
      )}
    </>
  );
}
