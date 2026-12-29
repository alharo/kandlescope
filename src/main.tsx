import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import App from './App.tsx';

function getOrCreateSessionId(): string {
  const storageKey = 'kandlescope_sid';
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
  } catch {
    // ignore storage errors
  }

  let raw = '';
  try {
    if (typeof window.crypto?.randomUUID === 'function') {
      raw = `ks_${window.crypto.randomUUID().replace(/-/g, '')}`;
    } else if (typeof window.crypto?.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      raw = `ks_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    }
  } catch {
    // ignore crypto errors
  }
  if (!raw) {
    raw = `ks_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  }

  try {
    window.localStorage.setItem(storageKey, raw);
  } catch {
    // ignore storage errors
  }
  return raw;
}

const API_BASE = (
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE || ''
).replace(/\/+$/, '');

const sessionId = getOrCreateSessionId();
const originalFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  try {
    const urlStr =
      typeof input === 'string'
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
    const resolved = new URL(urlStr, window.location.origin);
    if (resolved.origin === window.location.origin && resolved.pathname.startsWith('/api/')) {
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined)
      );
      if (!headers.has('X-KS-Session')) {
        headers.set('X-KS-Session', sessionId);
      }
      if (API_BASE) {
        const targetUrl = `${API_BASE}${resolved.pathname}${resolved.search}`;
        if (input instanceof Request) {
          return originalFetch(new Request(targetUrl, input), { ...init, headers });
        }
        return originalFetch(targetUrl, { ...init, headers });
      }
      return originalFetch(input, { ...init, headers });
    }
  } catch {
    // fallback to unmodified fetch
  }
  return originalFetch(input, init);
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
