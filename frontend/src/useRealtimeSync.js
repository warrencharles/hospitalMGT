import { useEffect, useRef } from 'react';
import { apiFetch } from './api.js';

/**
 * Polls /api/sync every `intervalMs` when the tab is visible and invokes
 * `onUpdate` whenever another PC or user modifies hospital data.
 */
export function useRealtimeSync(onUpdate, intervalMs = 2500) {
  const onUpdateRef = useRef(onUpdate);
  const lastRevRef = useRef(null);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    let active = true;

    async function checkSync() {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const res = await apiFetch('/api/sync');
        if (!active || typeof res?.rev !== 'number') return;
        if (lastRevRef.current !== null && res.rev !== lastRevRef.current) {
          onUpdateRef.current?.();
        }
        lastRevRef.current = res.rev;
      } catch {
        // Ignore transient network errors during background sync
      }
    }

    checkSync();
    const timer = setInterval(checkSync, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        checkSync();
      }
    };
    window.addEventListener('focus', checkSync);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', checkSync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);
}
