import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const ConfirmContext = createContext(() => Promise.resolve(true));

export function useConfirm() {
  return useContext(ConfirmContext);
}

/**
 * confirm({ title, message, confirmLabel, tone: 'primary' | 'danger', input: { label, minLength, placeholder } })
 * Resolves to true / false, or to the typed text (or false) when an input is requested.
 */
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const [text, setText] = useState('');
  const inputRef = useRef(null);

  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        setText('');
        setState({ ...opts, resolve });
      }),
    []
  );

  const close = (value) => {
    state?.resolve(value);
    setState(null);
  };

  useEffect(() => {
    if (!state) return undefined;
    inputRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state]);

  const needsText = state?.input;
  const min = state?.input?.minLength ?? 1;
  const valid = !needsText || text.trim().length >= min;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && createPortal(
        <div className="modal-backdrop confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
          <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
            <div className={`confirm-icon ${state.tone === 'danger' ? 'danger' : ''}`} aria-hidden="true">
              {state.tone === 'danger' ? '!' : '?'}
            </div>
            <h3 id="confirm-title">{state.title || 'Please confirm'}</h3>
            {state.message && <p>{state.message}</p>}
            {needsText && (
              <div className="form-field" style={{ textAlign: 'left', marginTop: 12 }}>
                <label>{state.input.label}</label>
                <textarea ref={inputRef} className="textarea" rows="2" placeholder={state.input.placeholder || ''} value={text} onChange={(e) => setText(e.target.value)} />
              </div>
            )}
            <div className="confirm-actions">
              <button className="btn btn-secondary" onClick={() => close(false)}>{state.cancelLabel || 'Cancel'}</button>
              <button
                className={`btn ${state.tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
                disabled={!valid}
                onClick={() => close(needsText ? text.trim() : true)}
              >
                {state.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </ConfirmContext.Provider>
  );
}
