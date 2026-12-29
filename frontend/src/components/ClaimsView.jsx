import { useEffect, useState } from 'react';
import Portal from '../Portal.jsx';
import { apiFetch, hasPerm } from '../api.js';
import { useConfirm } from '../confirm.jsx';
import { useRealtimeSync } from '../useRealtimeSync.js';

const badge = { Draft: 'badge-muted', Submitted: 'badge-info', Approved: 'badge-warning', Rejected: 'badge-danger', 'Part-paid': 'badge-warning', Paid: 'badge-success' };
const fmt = (n) => Number(n || 0).toLocaleString();

export default function ClaimsView({ user, currency, notify }) {
  const confirm = useConfirm();
  const [data, setData] = useState({ claims: [], ready: [] });
  const [modal, setModal] = useState(null);
  const canWork = hasPerm(user, 'billing.claims');
  const canPay = hasPerm(user, 'billing.claims_pay');

  async function load() {
    try {
      setData(await apiFetch('/api/claims'));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => { load(); }, []);
  useRealtimeSync(load);

  async function patch(id, body, okMsg) {
    try {
      await apiFetch(`/api/claims/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      notify(okMsg);
      setModal(null);
      load();
    } catch (err) {
      notify(err.message);
    }
  }

  async function createClaim(r) {
    const ok = await confirm({ title: `Create claim for ${r.patient_name}?`, message: `All unclaimed invoices for ${r.visit_no} (${currency} ${fmt(r.total_amount)}) are bundled into one claim to ${r.insurer}.`, confirmLabel: 'Create claim' });
    if (!ok) return;
    try {
      await apiFetch('/api/claims', { method: 'POST', body: JSON.stringify({ encounter_id: r.encounter_id }) });
      notify('Claim created');
      load();
    } catch (err) {
      notify(err.message);
    }
  }

  async function submitClaim(c) {
    const ok = await confirm({ title: `Submit ${c.claim_no}?`, message: `Send ${currency} ${fmt(c.total_amount)} to ${c.insurer} for ${c.patient_name}.`, confirmLabel: 'Mark as submitted' });
    if (ok) patch(c.id, { action: 'submit' }, 'Claim submitted');
  }

  async function submitModal(e) {
    e.preventDefault();
    const { kind, claim, value, text } = modal;
    if (kind === 'approve') patch(claim.id, { action: 'approve', approved_amount: Number(value) }, 'Approval recorded');
    if (kind === 'reject') patch(claim.id, { action: 'reject', reason: text }, 'Rejection recorded');
    if (kind === 'payment') patch(claim.id, { action: 'payment', amount: Number(value), reference: text }, 'Insurer payment recorded');
  }

  return (
    <>
      <div className="card">
        <div className="card-header"><h3>Ready to Claim ({data.ready.length})</h3></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Visit</th><th>Patient</th><th>Insurer / Member No.</th><th>Diagnosis</th><th>Amount ({currency})</th><th></th></tr></thead>
            <tbody>
              {data.ready.map((r) => (
                <tr key={r.encounter_id}>
                  <td><strong>{r.visit_no}</strong></td>
                  <td>{r.patient_name}<div className="muted" style={{ fontSize: 12 }}>{r.mrn}</div></td>
                  <td>{r.insurer}<div className="muted" style={{ fontSize: 12 }}>{r.member_no || <span style={{ color: 'var(--danger)' }}>No member number</span>}</div></td>
                  <td>{r.icd10_code || <span className="badge badge-warning">Awaiting diagnosis</span>}</td>
                  <td>{fmt(r.total_amount)}</td>
                  <td className="row-actions">{canWork && <button className="btn btn-primary btn-sm" disabled={!r.icd10_code || !r.member_no} onClick={() => createClaim(r)}>Create Claim</button>}</td>
                </tr>
              ))}
              {data.ready.length === 0 && <tr><td colSpan="6" className="empty-cell">No insured visits are waiting to be claimed.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-header"><h3>Claims</h3></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Claim</th><th>Patient</th><th>Insurer</th><th>Claimed</th><th>Approved</th><th>Paid</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {data.claims.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.claim_no}</strong><div className="muted" style={{ fontSize: 12 }}>{c.visit_no} · {c.icd10_code}</div></td>
                  <td>{c.patient_name}<div className="muted" style={{ fontSize: 12 }}>{c.member_no}</div></td>
                  <td>{c.insurer}</td>
                  <td>{fmt(c.total_amount)}</td>
                  <td>{c.approved_amount ? fmt(c.approved_amount) : '-'}</td>
                  <td>{c.paid_amount ? fmt(c.paid_amount) : '-'}</td>
                  <td><span className={`badge ${badge[c.status] || 'badge-muted'}`}>{c.status}</span>{c.rejection_reason && c.status === 'Rejected' && <div className="muted" style={{ fontSize: 12 }}>{c.rejection_reason}</div>}</td>
                  <td className="row-actions">
                    {canWork && (c.status === 'Draft' || c.status === 'Rejected') && <button className="btn btn-primary btn-sm" onClick={() => submitClaim(c)}>{c.status === 'Rejected' ? 'Resubmit' : 'Submit'}</button>}
                    {canWork && c.status === 'Submitted' && (
                      <>
                        <button className="btn btn-secondary btn-sm" onClick={() => setModal({ kind: 'approve', claim: c, value: c.total_amount, text: '' })}>Approved</button>
                        <button className="btn btn-danger btn-sm" onClick={() => setModal({ kind: 'reject', claim: c, value: '', text: '' })}>Rejected</button>
                      </>
                    )}
                    {canPay && (c.status === 'Approved' || c.status === 'Part-paid') && <button className="btn btn-primary btn-sm" onClick={() => setModal({ kind: 'payment', claim: c, value: c.approved_amount - c.paid_amount, text: '' })}>Record Payment</button>}
                  </td>
                </tr>
              ))}
              {data.claims.length === 0 && <tr><td colSpan="8" className="empty-cell">No claims yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <Portal><div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>{modal.kind === 'approve' ? 'Insurer Approved' : modal.kind === 'reject' ? 'Insurer Rejected' : 'Record Insurer Payment'} · {modal.claim.claim_no}</h3>
            <form onSubmit={submitModal}>
              {modal.kind !== 'reject' && (
                <div className="form-field">
                  <label>{modal.kind === 'approve' ? `Approved amount (${currency})` : `Amount received (${currency})`} *</label>
                  <input className="input" type="number" min="1" step="0.01" required value={modal.value} onChange={(e) => setModal({ ...modal, value: e.target.value })} />
                </div>
              )}
              {modal.kind === 'reject' && (
                <div className="form-field"><label>Insurer&apos;s reason *</label><textarea className="textarea" rows="2" required minLength={5} value={modal.text} onChange={(e) => setModal({ ...modal, text: e.target.value })} /></div>
              )}
              {modal.kind === 'payment' && (
                <div className="form-field"><label>Payment reference</label><input className="input" value={modal.text} onChange={(e) => setModal({ ...modal, text: e.target.value })} placeholder="Bank / EFT reference" /></div>
              )}
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" className={`btn ${modal.kind === 'reject' ? 'btn-danger' : 'btn-primary'}`}>Save</button>
              </div>
            </form>
          </div>
        </div></Portal>
      )}
    </>
  );
}
