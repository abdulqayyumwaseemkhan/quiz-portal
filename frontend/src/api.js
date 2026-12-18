import axios from 'axios';
import {
  isTokenExpired,
  handleSessionExpired,
} from './utils/authSession';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const API = axios.create({
  baseURL: API_BASE_URL,
  // Prevent requests from hanging forever on cold starts / poor mobile networks
  timeout: 25000,
});

// Endpoints that must NOT use a previously stored session token or trigger 401 redirects
const PUBLIC_ENDPOINTS = [
  /^\/student\/login(\/|$)/,
  /^\/admin\/login(\/|$)/,
  /^\/admin\/register(\/|$)/,
  /^\/student\/verify-id\//,
];

const RETRYABLE_METHODS = new Set(['get', 'head', 'options']);
const MAX_GET_RETRIES = 2;

function normalizeUrl(url = '') {
  let normalized = String(url);
  // Prevent accidental double /api/api prefix if caller passes '/api/...'
  if (normalized.startsWith('/api/')) {
    normalized = normalized.replace(/^\/api/, '');
  }
  if (!normalized.startsWith('/')) normalized = '/' + normalized;
  return normalized;
}

function isPublicEndpoint(url) {
  return PUBLIC_ENDPOINTS.some((pattern) => pattern.test(url));
}

function getAuthKind(url) {
  return url.startsWith('/student') ? 'student' : 'admin';
}

function getStoredToken(kind) {
  try {
    return kind === 'student'
      ? localStorage.getItem('studentToken')
      : localStorage.getItem('adminToken');
  } catch {
    return null;
  }
}

function makeSessionError() {
  const err = new Error('Session expired');
  err.code = 'SESSION_EXPIRED';
  err.isSessionExpired = true;
  return err;
}

API.interceptors.request.use(
  (config) => {
    config.url = normalizeUrl(config.url || '');
    const url = config.url;

    if (isPublicEndpoint(url)) {
      config._authKind = null;
      if (config.headers?.Authorization) {
        delete config.headers.Authorization;
      }
      return config;
    }

    const kind = getAuthKind(url);
    const token = getStoredToken(kind);
    config._authKind = kind;

    if (!token) {
      // No token: let the request reach the server (401 will be handled centrally),
      // unless the caller explicitly opted out of redirects.
      if (!config._skipAuthRedirect) {
        // Clear any stale "logged in" profile data that has no token
        const hasStaleInfo =
          kind === 'student'
            ? Boolean(localStorage.getItem('studentInfo'))
            : Boolean(localStorage.getItem('adminData'));
        if (hasStaleInfo) {
          handleSessionExpired(kind, 'Your session is missing. Please login again.');
          return Promise.reject(makeSessionError());
        }
      }
      return config;
    }

    if (isTokenExpired(token)) {
      if (!config._skipAuthRedirect) {
        handleSessionExpired(kind, 'Your session has expired. Please login again.');
        return Promise.reject(makeSessionError());
      }
      return config;
    }

    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

API.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config || {};

    if (error.code === 'ERR_CANCELED' || error.isSessionExpired) {
      return Promise.reject(error);
    }

    const status = error.response?.status;

    // Centralized 401 handling: expired/invalid token => clear session + redirect to login
    if (status === 401 && config._authKind && !config._skipAuthRedirect) {
      handleSessionExpired(
        config._authKind,
        'Your session has expired. Please login again to continue.'
      );
      return Promise.reject(error);
    }

    const method = String(config.method || 'get').toLowerCase();
    const retryCount = config._retryCount || 0;
    const maxRetries = config._maxRetries ?? MAX_GET_RETRIES;
    const isNetworkError = !error.response;
    const isTimeout = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
    const isRetryableStatus = status === 429 || (status >= 500 && status <= 599);

    // Auto-retry idempotent reads on network failures, cold-start timeouts, 429 & 5xx
    if (
      RETRYABLE_METHODS.has(method) &&
      !config._skipRetry &&
      (isNetworkError || isTimeout || isRetryableStatus) &&
      retryCount < maxRetries
    ) {
      config._retryCount = retryCount + 1;
      const retryAfter = Number(error.response?.headers?.['retry-after']);
      const delayMs =
        status === 429
          ? Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 4000)
            : 1200
          : 500 * Math.pow(2, retryCount); // 500ms, 1000ms
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return API(config);
    }

    // Friendly messages for UI error states
    if (!error.friendlyMessage) {
      if (isTimeout) {
        error.friendlyMessage = 'The server is taking too long to respond. Please check your internet and try again.';
      } else if (isNetworkError) {
        error.friendlyMessage = 'Unable to reach the server. Please check your internet connection and try again.';
      } else if (status === 429) {
        error.friendlyMessage = 'Too many requests right now. Please wait a moment and try again.';
      } else if (status >= 500) {
        error.friendlyMessage = 'Server is temporarily unavailable. Please try again in a moment.';
      }
    }

    return Promise.reject(error);
  }
);

export default API;
