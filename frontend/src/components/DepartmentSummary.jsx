import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

/** Work summary for lab, radiology and pharmacy staff, with the next items to pick up. */
export default function DepartmentSummary({ user, goTo }) {
  const [rows, setRows] = useState(null);
  const kind = hasPerm(user, 'lab.process') ? 'lab' : hasPerm(user, 'radiology.process') ? 'radiology' : hasPerm(user, 'pharmacy.dispense') ? 'pharmacy' : null;

  async function load() {
    if (!kind) return;
    try {
      setRows(await apiFetch(kind === 'pharmacy' ? '/api/pharmacy/prescriptions' : `/api/${kind}`));
    } catch {
      setRows([]);
    }
  }

  useEffect(() => { load(); }, []);
  useRealtimeSync(load);
  if (!kind || !rows) return null;

  const cfg = {
    lab: {
      page: 'laboratory', title: 'Laboratory work',
      cards: [
        ['New requests', (r) => r.status === 'Requested', 'var(--primary)'],
        ['In progress', (r) => ['Specimen Collected', 'Processing', 'Results Entered'].includes(r.status), 'var(--warning)'],
        ['Repeat requested', (r) => r.status === 'Repeat Requested', 'var(--danger)'],
        ['Sent, awaiting doctor', (r) => r.status === 'Verified', 'var(--info)'],
        ['Doctor is waiting', (r) => Number(r.is_urgent_ping) === 1 && !['Verified', 'Completed'].includes(r.status), 'var(--danger)'],
      ],
      next: (r) => ['Requested', 'Specimen Collected', 'Processing', 'Results Entered', 'Repeat Requested'].includes(r.status),
      label: (r) => `${r.test_name} · ${r.patient_name}`, sub: (r) => `${r.request_no} · ${r.status}`,
    },
    radiology: {
      page: 'radiology', title: 'Radiology work',
      cards: [
        ['New requests', (r) => r.status === 'Requested', 'var(--primary)'],
        ['Scheduled', (r) => r.status === 'Scheduled', 'var(--warning)'],
        ['Report pending', (r) => r.status === 'Exam Completed', 'var(--warning)'],
        ['Repeat requested', (r) => r.status === 'Repeat Requested', 'var(--danger)'],
        ['Sent, awaiting doctor', (r) => r.status === 'Verified', 'var(--info)'],
      ],
      next: (r) => ['Requested', 'Scheduled', 'Exam Completed', 'Repeat Requested'].includes(r.status),
      label: (r) => `${r.exam_name} · ${r.patient_name}`, sub: (r) => `${r.request_no} · ${r.status}`,
    },
    pharmacy: {
      page: 'pharmacy', title: 'Pharmacy work',
      cards: [
        ['To dispense', (r) => r.status === 'Pending' && !(Number(r.charge_balance) > 0.01), 'var(--primary)'],
        ['Awaiting payment', (r) => r.status === 'Pending' && Number(r.charge_balance) > 0.01, 'var(--warning)'],
        ['Partly dispensed', (r) => r.status === 'Partially dispensed', 'var(--info)'],
        ['Substitution pending', (r) => (r.items || []).some((i) => i.sub_status === 'Pending'), 'var(--danger)'],
        ['Dispensed', (r) => ['Dispensed', 'Fully dispensed'].includes(r.status), 'var(--success)'],
      ],
      next: (r) => ['Pending', 'Partially dispensed'].includes(r.status),
      label: (r) => `${r.rx_no} · ${r.patient_name}`, sub: (r) => `${(r.items || []).length} medicine(s) · total ${Number(r.charge_total || 0).toLocaleString()}`,
    },
  }[kind];

  const upcoming = rows.filter(cfg.next).slice(0, 6);
  return (
    <>
      <div className="stats-grid">
        {cfg.cards.map(([label, fn, color]) => (
          <button key={label} type="button" className="stat-card stat-card-link" onClick={() => goTo(cfg.page)}>
            <div className="stat-label">{label}</div>
            <div className="stat-value" style={{ color }}>{rows.filter(fn).length}</div>
          </button>
        ))}
      </div>
      <div className="card">
        <div className="card-header">
          <h3>{cfg.title}: next up</h3>
          <button className="btn btn-secondary btn-sm" onClick={() => goTo(cfg.page)}>Open full list</button>
        </div>
        {upcoming.length === 0 && <div className="empty-state">Nothing waiting. New work appears here as soon as it arrives.</div>}
        {upcoming.map((r) => (
          <div key={r.id} className="queue-row">
            <div><strong>{cfg.label(r)}</strong><div className="muted" style={{ fontSize: 12 }}>{cfg.sub(r)}</div></div>
            <button className="btn btn-primary btn-sm" onClick={() => goTo(cfg.page)}>Open</button>
          </div>
        ))}
      </div>
    </>
  );
}
