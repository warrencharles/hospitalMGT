import { useEffect, useState } from 'react';
import { apiFetch, hasPerm } from '../api.js';
import { useRealtimeSync } from '../useRealtimeSync.js';

export default function BillingView({ user, currency, clinicName, notify }) {
  const [tab, setTab] = useState(hasPerm(user, 'billing.view') ? 'invoices' : 'catalogue');
  const [invoices, setInvoices] = useState([]);
  const [services, setServices] = useState([]);
  const [encounters, setEncounters] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [adjModal, setAdjModal] = useState(null);
  const [adjForm, setAdjForm] = useState({ request_type: 'Discount', amount: '', reason: '' });
  const [reprintLabel, setReprintLabel] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedVisitId, setSelectedVisitId] = useState('');
  const [selectedItems, setSelectedItems] = useState([]);
  const [discount, setDiscount] = useState(0);
  const [payModal, setPayModal] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [receiptView, setReceiptView] = useState(null);
  const [svcForm, setSvcForm] = useState({ code: '', name: '', category: 'Consultation', price: '' });

  async function loadAll() {
    try {
      const [invs, svcs, encs, adjs] = await Promise.all([
        hasPerm(user, 'billing.view') ? apiFetch('/api/invoices') : Promise.resolve([]),
        apiFetch('/api/services'),
        hasPerm(user, 'visits.view') ? apiFetch('/api/encounters') : Promise.resolve([]),
        hasPerm(user, 'billing.view', 'billing.approve_adjustment', 'billing.request_adjustment') ? apiFetch('/api/adjustments') : Promise.resolve([]),
      ]);
      setInvoices(invs);
      setServices(svcs);
      setEncounters(encs);
      setAdjustments(adjs);
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useRealtimeSync(loadAll);

  function addServiceLine(svc) {
    setSelectedItems((prev) => {
      const found = prev.find((i) => i.service_id === svc.id);
      if (found) {
        return prev.map((i) => (i.service_id === svc.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [...prev, { service_id: svc.id, description: svc.name, qty: 1, unit_price: Number(svc.price) }];
    });
  }

  async function createInvoice(e) {
    e.preventDefault();
    const visit = encounters.find((v) => String(v.id) === String(selectedVisitId));
    if (!visit || selectedItems.length === 0) {
      notify('Select a visit and at least one service');
      return;
    }
    try {
      await apiFetch('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          patient_id: visit.patient_id,
          encounter_id: visit.id,
          payment_category: visit.payment_category,
          items: selectedItems,
          discount: Number(discount) || 0,
        }),
      });
      notify('Invoice generated');
      setCreateOpen(false);
      setSelectedItems([]);
      setDiscount(0);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function submitPayment(e) {
    e.preventDefault();
    try {
      const res = await apiFetch(`/api/invoices/${payModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'payment', amount: Number(payAmount), payment_method: payMethod }),
      });
      notify(`Payment recorded — Receipt ${res.receipt_no}`);
      setPayModal(null);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function openReceipt(invId) {
    setReprintLabel('');
    try {
      setReceiptView(await apiFetch(`/api/invoices/${invId}`));
    } catch (err) {
      notify(err.message);
    }
  }

  async function reprintReceipt(paymentId) {
    try {
      const res = await apiFetch(`/api/payments/${paymentId}/reprint`, { method: 'POST', body: '{}' });
      setReprintLabel(`REPRINT (#${res.reprint_count}) — ${res.receipt_no}`);
      setTimeout(() => window.print(), 150);
    } catch (err) {
      notify(err.message);
    }
  }

  async function submitAdjustmentRequest(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/adjustments', {
        method: 'POST',
        body: JSON.stringify({ invoice_id: adjModal.id, ...adjForm, amount: Number(adjForm.amount) }),
      });
      notify('Discount/Refund request submitted for Hospital Admin approval');
      setAdjModal(null);
      setAdjForm({ request_type: 'Discount', amount: '', reason: '' });
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function decideAdjustment(adj, decision) {
    try {
      await apiFetch(`/api/adjustments/${adj.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: decision }),
      });
      notify(`Request ${decision.toLowerCase()}`);
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  async function addService(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/services', {
        method: 'POST',
        body: JSON.stringify({ ...svcForm, price: Number(svcForm.price) }),
      });
      notify('Service added to catalogue');
      setSvcForm({ code: '', name: '', category: 'Consultation', price: '' });
      loadAll();
    } catch (err) {
      notify(err.message);
    }
  }

  const subtotal = selectedItems.reduce((acc, i) => acc + i.qty * i.unit_price, 0);

  return (
    <>
      <div className="tabs">
        <button className={`tab-btn ${tab === 'invoices' ? 'active' : ''}`} onClick={() => setTab('invoices')}>
          Invoices &amp; Payments ({invoices.length})
        </button>
        <button className={`tab-btn ${tab === 'catalogue' ? 'active' : ''}`} onClick={() => setTab('catalogue')}>
          Hospital Service Catalogue ({services.length})
        </button>
        {hasPerm(user, 'billing.request_adjustment', 'billing.approve_adjustment', 'billing.view') && (
          <button className={`tab-btn ${tab === 'adjustments' ? 'active' : ''}`} onClick={() => setTab('adjustments')}>
            Discounts &amp; Refunds ({adjustments.filter((a) => a.status === 'Pending').length} pending)
          </button>
        )}
      </div>

      {tab === 'invoices' && (
        <div className="card">
          <div className="card-header">
            <h3>Billing &amp; Cashier</h3>
            {hasPerm(user, 'billing.create_invoice') && (
              <button className="btn btn-primary" onClick={() => { setSelectedVisitId(encounters[0]?.id ? String(encounters[0].id) : ''); setCreateOpen(true); }}>
                + Generate Invoice
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Patient (MRN / Visit)</th>
                  <th>Total ({currency})</th>
                  <th>Paid</th>
                  <th>Balance</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td><strong>{inv.invoice_no}</strong></td>
                    <td>
                      <strong>{inv.patient_name}</strong>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>{inv.mrn} · {inv.visit_no || 'No Visit'}</div>
                    </td>
                    <td>{Number(inv.total_amount).toLocaleString()}</td>
                    <td style={{ color: 'var(--success)' }}>{Number(inv.paid_amount).toLocaleString()}</td>
                    <td style={{ color: inv.balance > 0 ? 'var(--danger)' : 'var(--muted)' }}>
                      {Number(inv.balance).toLocaleString()}
                    </td>
                    <td>
                      <span className={`badge ${inv.status === 'Paid' ? 'badge-success' : inv.status === 'Partial' ? 'badge-info' : 'badge-warning'}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td>
                      <div className="toolbar">
                        {inv.balance > 0 && hasPerm(user, 'billing.collect_payment') && (
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setPayModal(inv);
                              setPayAmount(String(inv.balance));
                              setPayMethod('Cash');
                            }}
                          >
                            Record Payment
                          </button>
                        )}
                        {hasPerm(user, 'billing.request_adjustment') && (
                          <button className="btn btn-secondary btn-sm" onClick={() => { setAdjModal(inv); setAdjForm({ request_type: 'Discount', amount: '', reason: '' }); }}>
                            Request Adj.
                          </button>
                        )}
                        <button className="btn btn-secondary btn-sm" onClick={() => openReceipt(inv.id)}>
                          Receipt / Details
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'catalogue' && (
        <div className="card">
          <div className="card-header">
            <h3>Service Catalogue &amp; Pricing</h3>
          </div>
          {hasPerm(user, 'services.manage') && (
            <form onSubmit={addService} className="toolbar" style={{ marginBottom: 16 }}>
              <input className="input input-sm-col" placeholder="Code" value={svcForm.code} onChange={(e) => setSvcForm({ ...svcForm, code: e.target.value })} required />
              <input className="input input-md-col" placeholder="Service Name" value={svcForm.name} onChange={(e) => setSvcForm({ ...svcForm, name: e.target.value })} required />
              <select className="select input-sm-col" value={svcForm.category} onChange={(e) => setSvcForm({ ...svcForm, category: e.target.value })}>
                <option value="Registration">Registration</option>
                <option value="Consultation">Consultation</option>
                <option value="Laboratory">Laboratory</option>
                <option value="Radiology">Radiology</option>
                <option value="Procedure">Procedure</option>
              </select>
              <input type="number" className="input input-sm-col" placeholder={`Price (${currency})`} value={svcForm.price} onChange={(e) => setSvcForm({ ...svcForm, price: e.target.value })} required />
              <button className="btn btn-primary" type="submit">+ Add Service</button>
            </form>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Code</th><th>Service</th><th>Category</th><th>Price ({currency})</th></tr>
              </thead>
              <tbody>
                {services.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.code}</strong></td>
                    <td>{s.name}</td>
                    <td><span className="badge badge-info">{s.category}</span></td>
                    <td><strong>{Number(s.price).toLocaleString()}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {createOpen && (
        <div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 700 }}>
            <h3 style={{ marginTop: 0 }}>Generate Visit Invoice</h3>
            <form onSubmit={createInvoice}>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Select Patient Visit *</label>
                <select className="select" value={selectedVisitId} onChange={(e) => setSelectedVisitId(e.target.value)} required>
                  {encounters.map((v) => (
                    <option key={v.id} value={v.id}>{v.visit_no} — {v.patient_name} ({v.mrn}) [{v.payment_category}]</option>
                  ))}
                </select>
              </div>
              <label style={{ fontSize: 12, fontWeight: 600 }}>Click services to add:</label>
              <div className="demo-pills" style={{ marginBottom: 12 }}>
                {services.map((s) => (
                  <button key={s.id} type="button" className="btn btn-secondary btn-sm" onClick={() => addServiceLine(s)}>
                    + {s.name} ({Number(s.price).toLocaleString()})
                  </button>
                ))}
              </div>
              {selectedItems.length > 0 && (
                <table style={{ marginBottom: 12 }}>
                  <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Total</th></tr></thead>
                  <tbody>
                    {selectedItems.map((it, i) => (
                      <tr key={i}>
                        <td>{it.description}</td>
                        <td>{it.qty}</td>
                        <td>{it.unit_price.toLocaleString()}</td>
                        <td>{(it.qty * it.unit_price).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <div className="form-grid">
                <div className="form-field">
                  <label>Discount ({currency})</label>
                  <input type="number" min="0" className="input" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                </div>
                <div className="form-field">
                  <label>Net Payable</label>
                  <div style={{ fontSize: 20, fontWeight: 700, paddingTop: 4 }}>
                    {Math.max(0, subtotal - (Number(discount) || 0)).toLocaleString()} {currency}
                  </div>
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Invoice</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {payModal && (
        <div className="modal-backdrop">
          <div className="modal" style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Record Payment — {payModal.invoice_no}</h3>
            <p style={{ fontSize: 13 }}>Outstanding Balance: <strong>{Number(payModal.balance).toLocaleString()} {currency}</strong></p>
            <form onSubmit={submitPayment}>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Amount ({currency}) *</label>
                <input type="number" step="0.01" min="1" max={payModal.balance} className="input" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required />
              </div>
              <div className="form-field" style={{ marginBottom: 12 }}>
                <label>Payment Method</label>
                <select className="select" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="Cash">Cash</option>
                  <option value="Mobile Money">Mobile Money</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="NHIF/Insurance">NHIF / Insurance</option>
                </select>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setPayModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Confirm Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="card">
          <div className="card-header"><h3>Discount &amp; Refund Requests</h3></div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Invoice</th><th>Patient</th><th>Type</th><th>Amount ({currency})</th><th>Reason</th><th>Requested By</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {adjustments.length === 0 ? (
                  <tr><td colSpan="8" style={{ color: 'var(--muted)' }}>No adjustment requests.</td></tr>
                ) : (
                  adjustments.map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.invoice_no}</strong></td>
                      <td>{a.patient_name} ({a.mrn})</td>
                      <td>{a.request_type}</td>
                      <td><strong>{Number(a.amount).toLocaleString()}</strong></td>
                      <td>{a.reason}</td>
                      <td>{a.requested_by_name}</td>
                      <td><span className={`badge ${a.status === 'Approved' ? 'badge-success' : a.status === 'Rejected' ? 'badge-danger' : 'badge-warning'}`}>{a.status}</span></td>
                      <td>
                        {a.status === 'Pending' && hasPerm(user, 'billing.approve_adjustment') && a.requested_by !== user.id && (
                          <div className="toolbar">
                            <button className="btn btn-primary btn-sm" onClick={() => decideAdjustment(a, 'Approved')}>Approve</button>
                            <button className="btn btn-danger btn-sm" onClick={() => decideAdjustment(a, 'Rejected')}>Reject</button>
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
          <div className="modal" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>Request Discount / Refund — {adjModal.invoice_no}</h3>
            <form onSubmit={submitAdjustmentRequest}>
              <div className="form-grid">
                <div className="form-field">
                  <label>Type</label>
                  <select className="select" value={adjForm.request_type} onChange={(e) => setAdjForm({ ...adjForm, request_type: e.target.value })}>
                    <option value="Discount">Discount</option>
                    <option value="Refund">Refund</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Amount ({currency}) *</label>
                  <input type="number" min="1" className="input" value={adjForm.amount} onChange={(e) => setAdjForm({ ...adjForm, amount: e.target.value })} required />
                </div>
                <div className="form-field full">
                  <label>Reason *</label>
                  <textarea className="textarea" rows="2" value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} required />
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setAdjModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Request</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {receiptView && (
        <div className="modal-backdrop">
          <div className="modal">
            <div style={{ borderBottom: '2px solid var(--border)', paddingBottom: 10, marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>{clinicName} — Official Receipt</h2>
              {reprintLabel && <div className="badge badge-warning" style={{ marginTop: 6 }}>{reprintLabel}</div>}
              <small style={{ color: 'var(--muted)', display: 'block', marginTop: 4 }}>Invoice: {receiptView.invoice_no} · Visit: {receiptView.visit_no || 'N/A'}</small>
            </div>
            <p><strong>Patient:</strong> {receiptView.patient_name} ({receiptView.mrn})</p>
            <table style={{ marginBottom: 12 }}>
              <thead><tr><th>Service</th><th>Qty</th><th>Total ({currency})</th></tr></thead>
              <tbody>
                {(receiptView.items || []).map((it) => (
                  <tr key={it.id}><td>{it.description}</td><td>{it.qty}</td><td>{Number(it.line_total).toLocaleString()}</td></tr>
                ))}
              </tbody>
            </table>
            <p><strong>Total:</strong> {Number(receiptView.total_amount).toLocaleString()} {currency} · <strong>Paid:</strong> {Number(receiptView.paid_amount).toLocaleString()} {currency} · <strong>Balance:</strong> {Number(receiptView.balance).toLocaleString()} {currency}</p>
            {(receiptView.payments || []).length > 0 && (
              <>
                <h4 style={{ marginBottom: 6 }}>Payment Transactions</h4>
                <ul style={{ marginTop: 0 }}>
                  {receiptView.payments.map((pm) => (
                    <li key={pm.id} style={{ marginBottom: 4 }}>
                      {pm.receipt_no}: {Number(pm.amount).toLocaleString()} {currency} ({pm.payment_method}) — {pm.created_at}
                      {pm.reprint_count > 0 && <span className="badge badge-muted" style={{ marginLeft: 6 }}>Reprinted {pm.reprint_count}x</span>}
                      {hasPerm(user, 'billing.collect_payment') && (
                        <button type="button" className="btn btn-secondary btn-sm no-print" style={{ marginLeft: 8 }} onClick={() => reprintReceipt(pm.id)}>
                          Reprint
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="modal-actions no-print">
              <button className="btn btn-secondary" onClick={() => setReceiptView(null)}>Close</button>
              <button className="btn btn-primary" onClick={() => window.print()}>Print Receipt</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
