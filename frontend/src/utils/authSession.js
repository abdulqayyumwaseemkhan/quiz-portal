import { clientCache } from './clientCache';

const FLASH_PREFIX = 'auth_flash_';

/**
 * Safely decode a JWT payload without verifying signature (client-side expiry check only).
 * The server remains the source of truth for authentication.
 */
export function decodeTokenPayload(token) {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = decodeURIComponent(
      atob(padded)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * Returns true when the token is missing, malformed, or past its `exp` claim.
 */
export function isTokenExpired(token, skewSeconds = 10) {
  if (!token) return true;
  const payload = decodeTokenPayload(token);
  if (!payload) return true;
  if (!payload.exp) return false;
  return Date.now() / 1000 >= payload.exp - skewSeconds;
}

export function clearStudentSession() {
  try {
    localStorage.removeItem('studentToken');
    localStorage.removeItem('studentInfo');
  } catch {
    // ignore storage errors
  }
  clientCache.clear();
}

export function clearAdminSession() {
  try {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminData');
  } catch {
    // ignore storage errors
  }
  clientCache.clear();
}

export function setAuthFlash(kind, message) {
  try {
    sessionStorage.setItem(
      `${FLASH_PREFIX}${kind}`,
      JSON.stringify({ message, at: Date.now() })
    );
  } catch {
    // ignore storage errors
  }
}

export function consumeAuthFlash(kind) {
  try {
    const key = `${FLASH_PREFIX}${kind}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return '';
    sessionStorage.removeItem(key);
    const parsed = JSON.parse(raw);
    // Ignore stale flash messages older than 1 minute
    if (!parsed?.message || Date.now() - (parsed.at || 0) > 60 * 1000) return '';
    return parsed.message;
  } catch {
    return '';
  }
}

let lastStudentRedirect = 0;
let lastAdminRedirect = 0;

/**
 * Centralized handling for expired / invalid sessions.
 * Clears stale session storage and redirects to the right login screen with a clear message.
 */
export function handleSessionExpired(kind = 'student', message) {
  const isStudent = kind === 'student';
  const now = Date.now();
  const lastRedirect = isStudent ? lastStudentRedirect : lastAdminRedirect;

  if (isStudent) {
    clearStudentSession();
  } else {
    clearAdminSession();
  }

  const loginPath = isStudent ? '/' : '/admin/login';
  const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';

  // Never bounce while already on the login screen
  if (currentPath === loginPath) return;

  // Prevent multiple parallel requests from triggering repeated redirects
  if (now - lastRedirect < 2500) return;
  if (isStudent) lastStudentRedirect = now;
  else lastAdminRedirect = now;

  setAuthFlash(
    kind,
    message || 'Your session has expired. Please login again to continue.'
  );

  if (typeof window !== 'undefined') {
    window.location.replace(loginPath);
  }
}

export function getStudentSession() {
  try {
    const info = JSON.parse(localStorage.getItem('studentInfo') || 'null');
    const token = localStorage.getItem('studentToken');
    if (!info || !token || isTokenExpired(token)) return null;
    return { info, token };
  } catch {
    return null;
  }
}
