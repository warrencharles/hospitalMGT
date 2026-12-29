import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/** Renders children at the document root. Escape closes the top-most form by pressing its Cancel / Close button. */
export default function Portal({ children }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.confirm-backdrop, .action-menu')) return;
      const all = document.querySelectorAll('.modal-backdrop');
      const top = all[all.length - 1];
      if (!top || !ref.current || !ref.current.contains(top)) return;
      const cancel = [...top.querySelectorAll('button')].find((b) => /^(cancel|close)$/i.test(b.innerText.trim()));
      cancel?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return createPortal(<div ref={ref} className="portal-root">{children}</div>, document.body);
}
