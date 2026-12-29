import { useEffect } from 'react';
import { createPortal } from 'react-dom';

/**
 * Slide-over panel rendered at the document root so it always sits above the navbar
 * and sidebar. Use it for review / amend / respond forms instead of expanding content in the page.
 */
export default function Drawer({ isOpen, onClose, title, subtitle, badge, width = 760, footer, children }) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      // a menu, dialog or modal on top should close first, not the drawer underneath
      if (document.querySelector('.action-menu, .modal-backdrop, .confirm-backdrop')) return;
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  return createPortal(
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <aside className="drawer" style={{ width: `min(${width}px, 100vw)` }} role="dialog" aria-modal="true">
        <header className="drawer-head">
          <div style={{ minWidth: 0 }}>
            <h2>{title}</h2>
            {subtitle && <div className="drawer-sub">{subtitle}</div>}
          </div>
          <div className="drawer-head-right">
            {badge}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </header>
        <div className="drawer-body">{children}</div>
        {footer && <footer className="drawer-foot">{footer}</footer>}
      </aside>
    </div>,
    document.body
  );
}
