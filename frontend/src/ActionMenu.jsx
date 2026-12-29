import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Grouped "Actions" dropdown. items: [{ label, onClick, group, tone: 'danger', disabled, hint }]
 * The menu is rendered at the document root so table rows never clip it.
 */
export default function ActionMenu({ items, label = 'Actions', primary }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, up: false });
  const btn = useRef(null);
  const visible = (items || []).filter(Boolean);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onKey = (e) => e.key === 'Escape' && close();
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (visible.length === 0 && !primary) return null;

  function toggle(e) {
    e.stopPropagation();
    if (!open && btn.current) {
      const r = btn.current.getBoundingClientRect();
      const up = window.innerHeight - r.bottom < Math.min(60 + visible.length * 38, 380);
      const w = window.innerWidth <= 900 ? Math.min(window.innerWidth * 0.86, 300) : 240;
      setPos({ top: up ? r.top : r.bottom + 4, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), up });
    }
    setOpen(!open);
  }

  const groups = [];
  visible.forEach((it) => {
    const g = it.group || '';
    let bucket = groups.find((x) => x.name === g);
    if (!bucket) { bucket = { name: g, items: [] }; groups.push(bucket); }
    bucket.items.push(it);
  });

  return (
    <div className="action-cell">
      {primary && (
        <button type="button" className={`btn btn-sm ${primary.tone === 'danger' ? 'btn-danger' : 'btn-primary'}`} disabled={primary.disabled} onClick={primary.onClick}>
          {primary.label}
        </button>
      )}
      {visible.length > 0 && (
        <button ref={btn} type="button" className="btn btn-secondary btn-sm" onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
          {label} <span aria-hidden="true">▾</span>
        </button>
      )}
      {open && createPortal(
        <>
          <div className="menu-scrim" onMouseDown={() => setOpen(false)} />
          <div className="action-menu" role="menu" style={{ top: pos.up ? 'auto' : pos.top, bottom: pos.up ? window.innerHeight - pos.top + 4 : 'auto', left: pos.left }}>
            {groups.map((g) => (
              <div key={g.name || 'main'}>
                {g.name && <div className="action-menu-group">{g.name}</div>}
                {g.items.map((it) => (
                  <button
                    key={it.label}
                    type="button"
                    role="menuitem"
                    disabled={it.disabled}
                    className={`action-menu-item ${it.tone === 'danger' ? 'danger' : ''}`}
                    onClick={() => { setOpen(false); it.onClick?.(); }}
                  >
                    <span>{it.label}</span>
                    {it.hint && <small>{it.hint}</small>}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </>,
        document.body
      )}
    </div>
  );
}
