import { useEffect, useRef } from 'react';
import { apiFetch } from './api.js';

/**
 * Provides instant updates on local/cross-tab mutations and fast (1.2s)
 * background polling for changes coming from other LAN PCs.
 */
export function useRealtimeSync(onUpdate, intervalMs = 1200) {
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

    function handleImmediate() {
      if (!active) return;
      onUpdateRef.current?.();
      checkSync();
    }

    checkSync();
    const timer = setInterval(checkSync, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        checkSync();
      }
    };

    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hms_sync') : null;
    if (channel) {
      channel.onmessage = () => handleImmediate();
    }

    window.addEventListener('hms:data-changed', handleImmediate);
    window.addEventListener('focus', checkSync);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      clearInterval(timer);
      channel?.close();
      window.removeEventListener('hms:data-changed', handleImmediate);
      window.removeEventListener('focus', checkSync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);
}
