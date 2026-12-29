import { useEffect, useRef, useState } from 'react';
import { apiFetch } from './api.js';
import { useRealtimeSync } from './useRealtimeSync.js';

const ROLE = { doctor: 'Doctor', lab_tech: 'Laboratory', radiologist: 'Radiology', pharmacist: 'Pharmacy', nurse: 'Nurse', receptionist: 'Reception', cashier: 'Cashier', hospital_admin: 'Management', accountant: 'Accountant', system_admin: 'Admin', auditor: 'Auditor' };

/** Message thread attached to a lab order, imaging order, prescription or visit. */
export default function Thread({ type, id, user, notify, placeholder = 'Write a message to the other department...' }) {
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);

  async function load() {
    try {
      setItems(await apiFetch(`/api/comments?type=${type}&id=${id}`));
    } catch {
      setItems([]);
    }
  }

  useEffect(() => { load(); }, [type, id]);
  useRealtimeSync(load);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [items.length]);

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      await apiFetch('/api/comments', { method: 'POST', body: JSON.stringify({ type, id, body: text.trim() }) });
      setText('');
      load();
    } catch (err) {
      notify?.(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="thread">
      <div className="thread-list">
        {items.length === 0 && <div className="empty-state">No messages yet. Start the conversation below.</div>}
        {items.map((m) => (
          <div key={m.id} className={`thread-msg ${m.author_id === user.id ? 'mine' : ''}`}>
            <div className="thread-meta"><strong>{m.author_name}</strong> · {ROLE[m.author_role] || m.author_role} · {String(m.created_at).slice(5, 16)}</div>
            <div className="thread-body">{m.body}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="thread-form" onSubmit={send}>
        <input className="input" value={text} placeholder={placeholder} maxLength={1000} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-primary" type="submit" disabled={busy || !text.trim()}>Send</button>
      </form>
    </div>
  );
}
