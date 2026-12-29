import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useConfirm } from '../confirm.jsx';
import { useRealtimeSync } from '../useRealtimeSync.js';

/** Shown to nurses and doctors while emergency access is on: treat unpaid patients now, bill later. */
export default function EmergencyPanel({ user, notify, onChanged }) {
  const confirm = useConfirm();
  const [rows, setRows] = useState([]);
  const active = user.emergency_active && hasPerm(user, 'nursing.record', 'consultation.write');

  async function load() {
    if (!active) return;
    try {
      const all = await apiFetch('/api/encounters');
      setRows(all.filter((e) => e.approval_status !== 'Approved' && e.status !== 'Completed'));
    } catch {
      setRows([]);
    }
  }

  useEffect(() => { load(); }, [active]);
  useRealtimeSync(load);
  if (!active) return null;

  async function treat(e) {
    const toDoctor = hasPerm(user, 'consultation.write');
    const ok = await confirm({
      title: `Treat ${e.patient_name} now?`,
      message: `${e.visit_no} has not been paid. It is marked as an Emergency visit, goes straight to ${toDoctor ? 'the doctor queue' : 'nursing'}, and lab, imaging and pharmacy can proceed. The charges stay open for the cashier. This is recorded with your emergency reason.`,
      confirmLabel: 'Treat now',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/emergency-visit/${e.id}`, { method: 'POST', body: JSON.stringify({ send_to: toDoctor ? 'doctor' : 'nursing' }) });
      notify('Emergency visit started. Charges stay open for the cashier.');
      load();
      onChanged?.();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <div className="card emergency-card">
      <div className="card-header">
        <h3>Emergency: patients who have not paid yet ({rows.length})</h3>
      </div>
      {rows.length === 0 ? (
        <div className="empty-state">No unpaid visits are waiting. A patient registered by reception appears here at once.</div>
      ) : (
        rows.map((e) => (
          <div key={e.id} className="queue-row">
            <div>
              <strong>{e.patient_name}</strong> <span className="muted">· {e.visit_no}</span>
              <div className="muted" style={{ fontSize: 12 }}>{e.chief_reason || 'No reason given'}</div>
            </div>
            <button className="btn btn-danger btn-sm" onClick={() => treat(e)}>Treat now</button>
          </div>
        ))
      )}
    </div>
  );
}
