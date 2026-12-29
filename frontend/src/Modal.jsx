import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function Modal({ isOpen, onClose, title, maxWidth = 640, children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      // a confirmation or menu on top closes first
      if (document.querySelector('.confirm-backdrop, .action-menu')) return;
      const all = document.querySelectorAll('.modal-backdrop');
      if (!ref.current || all[all.length - 1] !== ref.current) return;
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      ref={ref}
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth }}>
        {title && <h3>{title}</h3>}
        {children}
      </div>
    </div>,
    document.body
  );
}
