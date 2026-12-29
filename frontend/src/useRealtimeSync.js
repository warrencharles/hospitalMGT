import { useEffect, useRef } from 'react';
import { apiFetch, getToken } from './api.js';

/**
 * One shared poller for the whole app (instead of one per screen) so the server is
 * asked for changes once every 1.5s no matter how many screens are mounted.
 */
const listeners = new Set();
let timer = null;
let lastRev = null;
let channel = null;

async function check() {
  if (document.visibilityState !== 'visible' || !getToken()) return;
  try {
    const res = await apiFetch('/api/sync');
    if (typeof res?.rev !== 'number') return;
    if (lastRev !== null && res.rev !== lastRev) listeners.forEach((fn) => fn());
    lastRev = res.rev;
  } catch {
    // transient network errors are ignored
  }
}

function fireNow() {
  listeners.forEach((fn) => fn());
  check();
}

function start() {
  if (timer) return;
  timer = setInterval(check, 1500);
  window.addEventListener('hms:data-changed', fireNow);
  window.addEventListener('focus', check);
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('hms_sync');
    channel.onmessage = fireNow;
  }
  check();
}

function stop() {
  clearInterval(timer);
  timer = null;
  lastRev = null;
  window.removeEventListener('hms:data-changed', fireNow);
  window.removeEventListener('focus', check);
  channel?.close();
  channel = null;
}

export function useRealtimeSync(onUpdate) {
  const ref = useRef(onUpdate);
  useEffect(() => {
    ref.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    const fn = () => ref.current?.();
    listeners.add(fn);
    start();
    return () => {
      listeners.delete(fn);
      if (listeners.size === 0) stop();
    };
  }, []);
}
