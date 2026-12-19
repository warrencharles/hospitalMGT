import { createPortal } from 'react-dom';

export default function Modal({ isOpen, onClose, title, maxWidth = 640, children }) {
  if (!isOpen) return null;

  return createPortal(
    <div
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
