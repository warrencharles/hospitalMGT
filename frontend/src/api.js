const TOKEN_KEY = 'hms_auth_token';
const USER_KEY = 'hms_auth_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function getSavedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveAuth(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function hasPerm(user, ...perms) {
  const list = user?.permissions || [];
  return perms.some((p) => list.includes(p));
}

const syncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('hms_sync') : null;

export function notifyDataChanged() {
  window.dispatchEvent(new CustomEvent('hms:data-changed'));
  try {
    syncChannel?.postMessage({ type: 'changed', ts: Date.now() });
  } catch {
    // ignore
  }
}

export async function apiFetch(path, options = {}) {
  const token = path.startsWith('/api/login') ? '' : getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Only end the session if the rejected request used the token that is still stored.
    // A slow request sent with an older token must never wipe a newer sign-in.
    if (res.status === 401 && token && token === getToken() && !path.startsWith('/api/login')) {
      clearAuth();
      window.dispatchEvent(new CustomEvent('hms:session-ended'));
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET' && !path.startsWith('/api/login') && !path.startsWith('/api/logout')) {
    notifyDataChanged();
  }
  return data;
}
