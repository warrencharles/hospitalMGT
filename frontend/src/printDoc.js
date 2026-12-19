export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Opens an isolated print document window with a formal clinic letterhead
 * so only the formatted document (never app chrome, inputs, or background tables) prints.
 */
export function printDocument({ clinicName = 'JUPITER POLYCLINIC', title, subtitle = '', bodyHtml }) {
  const win = window.open('', '_blank', 'width=860,height=720');
  if (!win) {
    window.print();
    return;
  }

  const now = new Date().toLocaleString();
  win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(title)} — ${escHtml(clinicName)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 34px;
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #0f172a;
      font-size: 13px;
      line-height: 1.5;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0e7490;
      padding-bottom: 12px;
      margin-bottom: 18px;
    }
    .clinic-title { font-size: 19px; font-weight: 700; color: #0e7490; margin: 0; }
    .doc-title { font-size: 15px; font-weight: 700; margin: 4px 0 0; color: #0f172a; }
    .doc-sub { font-size: 12px; color: #475569; margin-top: 2px; }
    .doc-meta { text-align: right; font-size: 11.5px; color: #475569; }
    .kv-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 6px 18px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 16px;
    }
    .kv-grid div { font-size: 12.5px; }
    h4 { margin: 14px 0 6px; font-size: 13px; color: #0e7490; text-transform: uppercase; letter-spacing: 0.04em; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 12.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: left; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 700;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
    }
    .badge-danger { background: #fee2e2; color: #991b1b; border-color: #fecaca; }
    .badge-warning { background: #fef3c7; color: #92400e; border-color: #fde68a; }
    .box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 14px;
      margin-bottom: 14px;
      white-space: pre-wrap;
    }
    .sig-row {
      display: flex;
      justify-content: space-between;
      margin-top: 34px;
      gap: 32px;
    }
    .sig-box {
      flex: 1;
      border-top: 1px solid #64748b;
      padding-top: 6px;
      font-size: 11.5px;
      color: #475569;
    }
    @media print {
      body { padding: 12px 16px; }
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <div class="clinic-title">${escHtml(clinicName)}</div>
      <div class="doc-title">${escHtml(title)}</div>
      ${subtitle ? `<div class="doc-sub">${escHtml(subtitle)}</div>` : ''}
    </div>
    <div class="doc-meta">
      <div>Printed: ${escHtml(now)}</div>
    </div>
  </div>
  ${bodyHtml}
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 150);
    };
  </script>
</body>
</html>`);
  win.document.close();
}
