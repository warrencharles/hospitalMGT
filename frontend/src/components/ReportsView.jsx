import { useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { escHtml, printDocument } from '../printDoc.js';

export default function ReportsView({ currency, clinicName, notify }) {
  const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(firstOfMonth);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState(null);

  async function loadReports() {
    try {
      setReport(await apiFetch(`/api/reports?from=${from}&to=${to}`));
    } catch (err) {
      notify(err.message);
    }
  }

  useEffect(() => {
    loadReports();
  }, []);

  function exportCsv() {
    if (!report) return;
    const lines = ['Section,Item,Detail,Value'];
    report.revenue.forEach((r) => lines.push(`Revenue,${r.day},${r.payment_method},${r.total}`));
    report.visits.forEach((v) => lines.push(`Visits,${v.department},${v.status},${v.total}`));
    report.lab.forEach((l) => lines.push(`Laboratory,${l.status},Critical:${l.critical_count},${l.total}`));
    report.pharmacy_consumption.forEach((p) => lines.push(`Pharmacy,${p.name},Dispensed,${p.total_dispensed}`));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jupiter_polyclinic_report_${from}_to_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function printReportDoc() {
    if (!report) return;
    let html = '';
    if (report.revenue?.length) {
      html += `<h4>Financial Revenue (${escHtml(currency)})</h4><table><thead><tr><th>Date</th><th>Method</th><th>Total</th></tr></thead><tbody>` +
        report.revenue.map((r) => `<tr><td>${escHtml(r.day)}</td><td>${escHtml(r.payment_method)}</td><td><strong>${Number(r.total).toLocaleString()}</strong></td></tr>`).join('') +
        `</tbody></table>`;
    }
    if (report.cashier_reconciliation?.length) {
      html += `<h4>Cashier Collection Reconciliation (${escHtml(currency)})</h4><table><thead><tr><th>Cashier</th><th>Method</th><th>Tx</th><th>Total</th></tr></thead><tbody>` +
        report.cashier_reconciliation.map((c) => `<tr><td>${escHtml(c.cashier_name)}</td><td>${escHtml(c.payment_method)}</td><td>${c.tx_count}</td><td><strong>${Number(c.total).toLocaleString()}</strong></td></tr>`).join('') +
        `</tbody></table>`;
    }
    if (report.outstanding_balances?.length) {
      html += `<h4>Outstanding Patient Balances (${escHtml(currency)})</h4><table><thead><tr><th>Invoice</th><th>Patient</th><th>Balance</th></tr></thead><tbody>` +
        report.outstanding_balances.map((o) => `<tr><td>${escHtml(o.invoice_no)}</td><td>${escHtml(o.patient_name)} (${escHtml(o.mrn)})</td><td><strong>${Number(o.balance).toLocaleString()}</strong></td></tr>`).join('') +
        `</tbody></table>`;
    }
    if (report.visits?.length) {
      html += `<h4>Visits by Department &amp; Status</h4><table><thead><tr><th>Department</th><th>Status</th><th>Count</th></tr></thead><tbody>` +
        report.visits.map((v) => `<tr><td>${escHtml(v.department)}</td><td>${escHtml(v.status)}</td><td><strong>${v.total}</strong></td></tr>`).join('') +
        `</tbody></table>`;
    }
    if (report.lab?.length) {
      html += `<h4>Laboratory Performance</h4><table><thead><tr><th>Status</th><th>Count</th><th>Critical</th></tr></thead><tbody>` +
        report.lab.map((l) => `<tr><td>${escHtml(l.status)}</td><td>${l.total}</td><td>${l.critical_count}</td></tr>`).join('') +
        `</tbody></table>`;
    }
    if (report.pharmacy_consumption?.length) {
      html += `<h4>Pharmacy Consumption (FEFO)</h4><table><thead><tr><th>Medication</th><th>Units Dispensed</th></tr></thead><tbody>` +
        report.pharmacy_consumption.map((p) => `<tr><td>${escHtml(p.name)}</td><td><strong>${p.total_dispensed}</strong></td></tr>`).join('') +
        `</tbody></table>`;
    }
    printDocument({
      clinicName,
      title: 'Operational, Clinical & Financial Report',
      subtitle: `Period: ${from} to ${to}`,
      bodyHtml: html || '<p>No report records found for the selected date range.</p>',
    });
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <h3>{clinicName} — Operational, Clinical &amp; Financial Reports</h3>
          <div className="toolbar no-print">
            <input type="date" className="input" style={{ width: 'auto' }} value={from} onChange={(e) => setFrom(e.target.value)} />
            <input type="date" className="input" style={{ width: 'auto' }} value={to} onChange={(e) => setTo(e.target.value)} />
            <button className="btn btn-primary" onClick={loadReports}>Generate</button>
            <button className="btn btn-secondary" onClick={exportCsv}>Export Excel (CSV)</button>
            <button className="btn btn-secondary" onClick={printReportDoc}>Print / PDF</button>
          </div>
        </div>

        {report && (
          <div className="form-grid">
            {(report.revenue?.length > 0) && (
              <div>
                <h4>Financial Revenue ({currency})</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Date</th><th>Method</th><th>Total</th></tr></thead>
                    <tbody>
                      {report.revenue.map((r, i) => (
                        <tr key={i}><td>{r.day}</td><td>{r.payment_method}</td><td><strong>{Number(r.total).toLocaleString()}</strong></td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {(report.cashier_reconciliation?.length > 0) && (
              <div>
                <h4>Cashier Collection Reconciliation ({currency})</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Cashier</th><th>Method</th><th>Tx</th><th>Total</th></tr></thead>
                    <tbody>
                      {report.cashier_reconciliation.map((c, i) => (
                        <tr key={i}><td>{c.cashier_name}</td><td>{c.payment_method}</td><td>{c.tx_count}</td><td><strong>{Number(c.total).toLocaleString()}</strong></td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {(report.outstanding_balances?.length > 0) && (
              <div>
                <h4>Outstanding Patient Balances ({currency})</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Invoice</th><th>Patient</th><th>Balance</th></tr></thead>
                    <tbody>
                      {report.outstanding_balances.map((o, i) => (
                        <tr key={i}><td>{o.invoice_no}</td><td>{o.patient_name} ({o.mrn})</td><td style={{ color: 'var(--danger)' }}><strong>{Number(o.balance).toLocaleString()}</strong></td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {(report.visits?.length > 0) && (
              <div>
                <h4>Visits by Department &amp; Status</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Department</th><th>Status</th><th>Count</th></tr></thead>
                    <tbody>
                      {report.visits.map((v, i) => (
                        <tr key={i}><td>{v.department}</td><td>{v.status}</td><td><strong>{v.total}</strong></td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {(report.lab?.length > 0) && (
              <div>
                <h4>Laboratory Performance</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Status</th><th>Count</th><th>Critical</th></tr></thead>
                    <tbody>
                      {report.lab.map((l, i) => (
                        <tr key={i}><td>{l.status}</td><td>{l.total}</td><td>{l.critical_count}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {(report.pharmacy_consumption?.length > 0) && (
              <div>
                <h4>Pharmacy Consumption (FEFO)</h4>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Medication</th><th>Units Dispensed</th></tr></thead>
                    <tbody>
                      {report.pharmacy_consumption.map((p, i) => (
                        <tr key={i}><td>{p.name}</td><td><strong>{p.total_dispensed}</strong></td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
