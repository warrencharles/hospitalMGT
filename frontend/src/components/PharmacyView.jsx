import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

export default function PharmacyView({ user, currency, notify }) {
  const [tab, setTab] = useState('rx');
  const [prescriptions, setPrescriptions] = useState([]);
  const [drugs, setDrugs] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [adjModal, setAdjModal] = useState(false);
  const [adjForm, setAdjForm] = useState({ batch_id: '', qty_delta: '', reason: '' });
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
                <tr><th>Rx #</th><th>Patient (MRN / Visit)</th><th>Medications</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {prescriptions.length === 0 ? (
                  <tr><td colSpan="5" style={{ color: 'var(--muted)' }}>No prescriptions waiting.</td></tr>
                ) : (
                  prescriptions.map((rx) => (
                    <tr key={rx.id}>
                      <td><strong>{rx.rx_no}</strong></td>
                      <td><strong>{rx.patient_name}</strong><div style={{ fontSize: 11, color: 'var(--muted)' }}>{rx.mrn} · {rx.visit_no}</div></td>
                      <td>
                        {(rx.items || []).map((it) => (
                          <div key={it.id} style={{ fontSize: 12 }}>
                            {it.drug_name} — {it.dosage} {it.route || ''} {it.frequency} ({it.qty_dispensed}/{it.qty_prescribed})
                          </div>
                        ))}
                        {rx.pharmacist_remarks && <div style={{ fontSize: 11, color: 'var(--muted)' }}>Note: {rx.pharmacist_remarks}</div>}
                      </td>
                      <td>
                        <span className={`badge ${rx.status === 'Fully dispensed' || rx.status === 'Dispensed' ? 'badge-success' : rx.status === 'Not dispensed' ? 'badge-danger' : 'badge-warning'}`}>
                          {rx.status}
                        </span>
                      </td>
                      <td>
                        {rx.status !== 'Dispensed' && rx.status !== 'Fully dispensed' && hasPerm(user, 'pharmacy.dispense') && (
                          <button className="btn btn-primary btn-sm" onClick={() => openDispense(rx)}>Dispense</button>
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

      {adjModal && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginTop: 0 }}>Request Stock Adjustment</h3>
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
          </div>
        </div>
      )}

      {dispenseModal && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginTop: 0 }}>Confirm Dispensing — {dispenseModal.rx_no}</h3>
            <p style={{ fontSize: 13, marginTop: 0 }}>
              Patient: <strong>{dispenseModal.patient_name}</strong> ({dispenseModal.mrn}) · Visit: {dispenseModal.visit_no}
            </p>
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
          </div>
        </div>
      )}

      {stockModal && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3 style={{ marginTop: 0 }}>Record Pharmacy Stock-In</h3>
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
          </div>
        </div>
      )}
    </>
  );
}
