import { useEffect, useState } from 'react';
import { awaitingPayment } from '../charge.js';
import { useConfirm } from '../confirm.jsx';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';
import Modal from '../Modal.jsx';
import ActionMenu from '../ActionMenu.jsx';
import Thread from '../Thread.jsx';

export default function PharmacyView({ user, currency, notify }) {
  const confirm = useConfirm();
  const [tab, setTab] = useState('rx');
  const [prescriptions, setPrescriptions] = useState([]);
  const [drugs, setDrugs] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [adjModal, setAdjModal] = useState(false);
  const [adjForm, setAdjForm] = useState({ batch_id: '', qty_delta: '', reason: '' });
  const [subModal, setSubModal] = useState(null);
  const [threadFor, setThreadFor] = useState(null);
  const [dispenseModal, setDispenseModal] = useState(null);
  const [dispForm, setDispForm] = useState({ status: 'Fully dispensed', qty_override: '', pharmacist_remarks: '' });
  const [stockModal, setStockModal] = useState(false);
  const [stockForm, setStockForm] = useState({ drug_id: '', supplier_id: '', batch_no: '', expiry_date: '', quantity: '' });

  async function loadAll() {
    try {
      const [rxs, drgs, sups, adjs] = await Promise.all([
        apiFetch('/api/pharmacy/prescriptions'),
        apiFetch('/api/pharmacy/drugs'),
        apiFetch('/api/pharmacy/suppliers'),
        apiFetch('/api/pharmacy/stock-adjustments'),
      ]);
      setPrescriptions(rxs);
      setDrugs(drgs);
      setSuppliers(sups);
      setAdjustments(adjs);
      if (drgs[0] && !stockForm.drug_id) {
        setStockForm((s) => ({ ...s, drug_id: String(drgs[0].id), supplier_id: sups[0]?.id ? String(sups[0].id) : '' }));
      }
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useRealtimeSync(loadAll);

  function openDispense(rx) {
    setDispenseModal(rx);
    setDispForm({
      status: 'Fully dispensed',
      qty_override: rx.items?.length === 1 ? String(rx.items[0].qty_prescribed - rx.items[0].qty_dispensed) : '',
      pharmacist_remarks: '',
    });
  }

  async function submitDispense(e) {
    e.preventDefault();
    const ok = await confirm({
      title: dispForm.status === 'Not dispensed' ? 'Mark as not dispensed?' : 'Confirm dispensing?',
      message: dispForm.status === 'Not dispensed' ? 'The prescription will be closed without issuing medicine.' : `Stock is deducted using First Expiry, First Out for ${dispenseModal.patient_name}. This cannot be undone.`,
      confirmLabel: dispForm.status === 'Not dispensed' ? 'Mark not dispensed' : 'Dispense',
      tone: dispForm.status === 'Not dispensed' ? 'danger' : 'primary',
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/pharmacy/prescriptions/${dispenseModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: dispForm.status,
          qty_override: dispForm.qty_override ? Number(dispForm.qty_override) : undefined,
          pharmacist_remarks: dispForm.pharmacist_remarks,
        }),
      });
      notify(`Prescription ${dispenseModal.rx_no} — ${dispForm.status}`);
      setDispenseModal(null);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function submitSub(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/substitutions', { method: 'POST', body: JSON.stringify({ item_id: subModal.item.id, substitute_drug_id: Number(subModal.drug_id), reason: subModal.reason }) });
      notify('Substitution sent to the prescriber for approval');
      setSubModal(null);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function submitStockIn(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/pharmacy/stock-in', {
        method: 'POST',
        body: JSON.stringify({ ...stockForm, drug_id: Number(stockForm.drug_id), quantity: Number(stockForm.quantity) }),
      });
      notify('Stock batch recorded');
      setStockModal(false);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function submitStockAdjustment(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/pharmacy/stock-adjustments', {
        method: 'POST',
        body: JSON.stringify({ ...adjForm, batch_id: Number(adjForm.batch_id), qty_delta: Number(adjForm.qty_delta) }),
      });
      notify('Stock adjustment submitted for independent approval');
      setAdjModal(false);
      setAdjForm({ batch_id: '', qty_delta: '', reason: '' });
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function decideStockAdj(id, status) {
    const ok = await confirm({ title: `${status === 'Approved' ? 'Approve' : 'Reject'} this stock adjustment?`, confirmLabel: status, tone: status === 'Rejected' ? 'danger' : 'primary' });
    if (!ok) return;
    try {
      await apiFetch(`/api/pharmacy/stock-adjustments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(`Stock adjustment ${status.toLowerCase()}`);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  return (
    <>
      <div className="tabs">
        <button className={`tab-btn ${tab === 'rx' ? 'active' : ''}`} onClick={() => setTab('rx')}>
          Prescription Queue ({prescriptions.length})
        </button>
        <button className={`tab-btn ${tab === 'stock' ? 'active' : ''}`} onClick={() => setTab('stock')}>
          Drug Inventory &amp; FEFO Batches ({drugs.length})
        </button>
        <button className={`tab-btn ${tab === 'adjustments' ? 'active' : ''}`} onClick={() => setTab('adjustments')}>
          Stock Adjustments ({adjustments.filter((a) => a.status === 'Pending').length} pending)
        </button>
      </div>

      {tab === 'rx' && (
        <div className="card">
          <div className="card-header"><h3>Prescriptions &amp; Dispensing</h3></div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Rx #</th><th>Patient</th><th>Medicines and total</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {prescriptions.length === 0 ? (
                  <tr><td colSpan="5" style={{ color: 'var(--muted)' }}>No prescriptions waiting.</td></tr>
                ) : (
                  prescriptions.map((rx) => (
                    <tr key={rx.id}>
                      <td><strong>{rx.rx_no}</strong>{awaitingPayment(rx) && rx.status !== 'Fully dispensed' && <div><span className="badge badge-warning">Awaiting payment</span></div>}</td>
                      <td><strong>{rx.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{rx.mrn} · {rx.visit_no}</div></td>
                      <td>
                        {(rx.items || []).map((it) => (
                          <div key={it.id} style={{ fontSize: 12.5, display: 'flex', justifyContent: 'space-between', gap: 16, padding: '2px 0' }}>
                            <span>
                              <strong>{it.drug_name}</strong> · {it.dosage} {it.route || ''} {it.frequency} ({it.qty_dispensed || 0}/{it.qty_prescribed})
                              {it.sub_status === 'Pending' && <span className="badge badge-warning" style={{ marginLeft: 6 }}>Substitution pending</span>}
                              {it.sub_status === 'Approved' && <span className="badge badge-info" style={{ marginLeft: 6 }} title={`Originally ${it.original_drug_name}`}>Substituted</span>}
                              {it.sub_status === 'Rejected' && <span className="badge badge-danger" style={{ marginLeft: 6 }}>Substitution declined</span>}
                            </span>
                            <span className="muted">{(Number(it.unit_price || 0) * it.qty_prescribed).toLocaleString()}</span>
                          </div>
                        ))}
                        <div className="total-row" style={{ marginTop: 6, padding: '6px 10px', fontSize: 13 }}>
                          <span>Total due{Number(rx.charge_balance) > 0.01 ? <span className="badge badge-warning" style={{ marginLeft: 8 }}>Unpaid {Number(rx.charge_balance).toLocaleString()}</span> : rx.charge_total ? <span className="badge badge-success" style={{ marginLeft: 8 }}>Paid</span> : null}</span>
                          <span>{Number(rx.charge_total || 0).toLocaleString()}</span>
                        </div>
                        {rx.pharmacist_remarks && <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>Note: {rx.pharmacist_remarks}</div>}
                      </td>
                      <td>
                        <span className={`badge ${rx.status === 'Fully dispensed' || rx.status === 'Dispensed' ? 'badge-success' : rx.status === 'Not dispensed' ? 'badge-danger' : 'badge-warning'}`}>
                          {rx.status}
                        </span>
                      </td>
                      <td className="row-actions">
                        <ActionMenu
                          primary={rx.status !== 'Dispensed' && rx.status !== 'Fully dispensed' && hasPerm(user, 'pharmacy.dispense') ? (awaitingPayment(rx) ? { label: 'Awaiting payment', disabled: true } : { label: 'Dispense', onClick: () => openDispense(rx) }) : undefined}
                          items={[
                            ...(hasPerm(user, 'pharmacy.dispense') && rx.status !== 'Fully dispensed' && rx.status !== 'Dispensed'
                              ? (rx.items || []).filter((it) => it.sub_status !== 'Pending').map((it) => ({ group: 'Substitute a medicine', label: it.drug_name, onClick: () => setSubModal({ item: it, drug_id: '', reason: '' }) }))
                              : []),
                            { group: 'Team', label: 'Message the doctor', onClick: () => setThreadFor(rx) },
                          ]}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'stock' && (
        <div className="card">
          <div className="card-header">
            <h3>Drug Inventory (First Expiry, First Out)</h3>
            {hasPerm(user, 'pharmacy.stock') && (
              <button className="btn btn-primary" onClick={() => setStockModal(true)}>+ Record Stock-In Batch</button>
            )}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Code</th><th>Medication</th><th>Price ({currency})</th><th>Available Stock</th><th>Active Batches (FEFO Order)</th></tr>
              </thead>
              <tbody>
                {drugs.map((d) => (
                  <tr key={d.id}>
                    <td><strong>{d.code}</strong></td>
                    <td><strong>{d.name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{d.dosage_form} · {d.strength}</div></td>
                    <td>{Number(d.unit_price).toLocaleString()}</td>
                    <td>
                      <span className={`badge ${d.total_stock <= d.reorder_level ? 'badge-danger' : 'badge-success'}`}>
                        {d.total_stock} units
                      </span>
                    </td>
                    <td>
                      {(d.batches || []).map((b) => (
                        <div key={b.id} style={{ fontSize: 12 }}>
                          Batch <strong>{b.batch_no}</strong>: {b.quantity} units (Exp: {b.expiry_date})
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="card">
          <div className="card-header">
            <h3>Stock Adjustment Requests (Independent Approval)</h3>
            {hasPerm(user, 'pharmacy.request_adjustment') && (
              <button className="btn btn-primary" onClick={() => setAdjModal(true)}>+ Request Stock Adjustment</button>
            )}
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Drug / Batch</th><th>Qty Change</th><th>Reason</th><th>Requested By</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {adjustments.length === 0 ? (
                  <tr><td colSpan="6" style={{ color: 'var(--muted)' }}>No stock adjustments requested.</td></tr>
                ) : (
                  adjustments.map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.drug_name}</strong> <div style={{ fontSize: 11, color: 'var(--muted)' }}>Batch {a.batch_no}</div></td>
                      <td><strong>{a.qty_delta > 0 ? `+${a.qty_delta}` : a.qty_delta}</strong></td>
                      <td>{a.reason}</td>
                      <td>{a.requested_by_name}</td>
                      <td><span className={`badge ${a.status === 'Approved' ? 'badge-success' : a.status === 'Rejected' ? 'badge-danger' : 'badge-warning'}`}>{a.status}</span></td>
                      <td>
                        {a.status === 'Pending' && hasPerm(user, 'pharmacy.approve_adjustment') && a.requested_by !== user.id && (
                          <div className="toolbar">
                            <button className="btn btn-primary btn-sm" onClick={() => decideStockAdj(a.id, 'Approved')}>Approve</button>
                            <button className="btn btn-danger btn-sm" onClick={() => decideStockAdj(a.id, 'Rejected')}>Reject</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal isOpen={adjModal} onClose={() => setAdjModal(false)} title="Request Stock Adjustment">
        <form onSubmit={submitStockAdjustment}>
              <div className="form-grid">
                <div className="form-field full">
                  <label>Drug Batch *</label>
                  <select className="select" value={adjForm.batch_id} onChange={(e) => setAdjForm({ ...adjForm, batch_id: e.target.value })} required>
                    <option value="">Select batch...</option>
                    {drugs.flatMap((d) => (d.batches || []).map((b) => (
                      <option key={b.id} value={b.id}>{d.name} — Batch {b.batch_no} (Avail: {b.quantity}, Exp: {b.expiry_date})</option>
                    )))}
                  </select>
                </div>
                <div className="form-field"><label>Quantity Change (e.g. -5 or +10) *</label><input type="number" className="input" value={adjForm.qty_delta} onChange={(e) => setAdjForm({ ...adjForm, qty_delta: e.target.value })} required /></div>
                <div className="form-field full"><label>Reason (Damage, Expiry, Count Correction) *</label><input className="input" value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} required /></div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setAdjModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Request</button>
              </div>
            </form>
      </Modal>

      <Modal isOpen={Boolean(threadFor)} onClose={() => setThreadFor(null)} title={threadFor ? `Messages · ${threadFor.rx_no}` : ''} maxWidth={560}>
        {threadFor && <Thread type="prescription" id={threadFor.id} user={user} notify={notify} placeholder="e.g. Is amoxicillin OK for this patient?" />}
      </Modal>

      <Modal isOpen={Boolean(subModal)} onClose={() => setSubModal(null)} title="Request Substitution" maxWidth={460}>
        {subModal && (
          <>
            <p className="hint" style={{ marginTop: 0 }}>Prescribed: <strong>{subModal.item.drug_name}</strong>. The prescribing doctor must approve before you can dispense.</p>
            <form onSubmit={submitSub}>
              <div className="form-field">
                <label>Substitute medicine *</label>
                <select className="select" required value={subModal.drug_id} onChange={(e) => setSubModal({ ...subModal, drug_id: e.target.value })}>
                  <option value="">Select medicine</option>
                  {drugs.filter((d) => d.id !== subModal.item.drug_id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label>Reason *</label>
                <textarea className="textarea" rows="2" required minLength={5} value={subModal.reason} onChange={(e) => setSubModal({ ...subModal, reason: e.target.value })} placeholder="e.g. Out of stock" />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setSubModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Send to Doctor</button>
              </div>
            </form>
          </>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(dispenseModal)}
        onClose={() => setDispenseModal(null)}
        title={dispenseModal ? `Confirm Dispensing — ${dispenseModal.rx_no}` : ''}
      >
        {dispenseModal && (
          <>
            <p style={{ fontSize: 13, marginTop: 0 }}>
              Patient: <strong>{dispenseModal.patient_name}</strong> ({dispenseModal.mrn}) · Visit: {dispenseModal.visit_no}
            </p>
            <div className="table-wrap" style={{ marginBottom: 10 }}>
              <table>
                <thead><tr><th>Medicine</th><th>Dose</th><th>Qty</th><th>Amount</th></tr></thead>
                <tbody>
                  {(dispenseModal.items || []).map((it) => (
                    <tr key={it.id}><td><strong>{it.drug_name}</strong></td><td>{it.dosage} {it.frequency}</td><td>{it.qty_prescribed}</td><td>{(Number(it.unit_price || 0) * it.qty_prescribed).toLocaleString()}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="total-row" style={{ marginBottom: 12 }}><span>Total due</span><span>{Number(dispenseModal.charge_total || 0).toLocaleString()}</span></div>
            <form onSubmit={submitDispense}>
              <div className="form-grid">
                <div className="form-field">
                  <label>Dispensing Status</label>
                  <select className="select" value={dispForm.status} onChange={(e) => setDispForm({ ...dispForm, status: e.target.value })}>
                    <option value="Fully dispensed">Fully dispensed</option>
                    <option value="Partially dispensed">Partially dispensed</option>
                    <option value="Not dispensed">Not dispensed</option>
                  </select>
                </div>
                {dispenseModal.items?.length === 1 && dispForm.status !== 'Not dispensed' && (
                  <div className="form-field">
                    <label>Quantity Dispensed</label>
                    <input type="number" min="1" className="input" value={dispForm.qty_override} onChange={(e) => setDispForm({ ...dispForm, qty_override: e.target.value })} />
                  </div>
                )}
                <div className="form-field full">
                  <label>Pharmacist Remarks</label>
                  <textarea className="textarea" rows="2" value={dispForm.pharmacist_remarks} onChange={(e) => setDispForm({ ...dispForm, pharmacist_remarks: e.target.value })} />
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setDispenseModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Confirm Dispensing (FEFO)</button>
              </div>
            </form>
          </>
        )}
      </Modal>

      <Modal isOpen={stockModal} onClose={() => setStockModal(false)} title="Record Pharmacy Stock-In">
        <form onSubmit={submitStockIn}>
          <div className="form-grid">
            <div className="form-field full">
              <label>Medication *</label>
              <select className="select" value={stockForm.drug_id} onChange={(e) => setStockForm({ ...stockForm, drug_id: e.target.value })}>
                {drugs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Supplier</label>
              <select className="select" value={stockForm.supplier_id} onChange={(e) => setStockForm({ ...stockForm, supplier_id: e.target.value })}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="form-field"><label>Batch Number *</label><input className="input" value={stockForm.batch_no} onChange={(e) => setStockForm({ ...stockForm, batch_no: e.target.value })} required /></div>
            <div className="form-field"><label>Expiry Date *</label><input type="date" className="input" value={stockForm.expiry_date} onChange={(e) => setStockForm({ ...stockForm, expiry_date: e.target.value })} required /></div>
            <div className="form-field"><label>Quantity *</label><input type="number" min="1" className="input" value={stockForm.quantity} onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })} required /></div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setStockModal(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Stock-In</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
