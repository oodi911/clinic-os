/**
 * Centralized authenticated API fetch helper for Clinic OS.
 *
 * Dual-layer session transport for iframe & standalone reliability:
 * 1. Always sends `credentials: 'include'` so HttpOnly SameSite=None; Secure; Partitioned
 *    session cookies persist across full page reloads (F5) even in cross-site iframes.
 * 2. Holds the server-issued session token strictly in JS module memory (NEVER localStorage
 *    or sessionStorage) and sends `Authorization: Bearer <token>` on authenticated API calls,
 *    guaranteeing immediate data loading even in browsers that block third-party cookies.
 */

let inMemorySessionToken: string | null = null;

export function setSessionToken(token: string | null | undefined): void {
  const normalized = typeof token === 'string' ? token.trim() : '';
  inMemorySessionToken = normalized ? normalized : null;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export function clearSessionToken(): void {
  inMemorySessionToken = null;
}

export async function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (inMemorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }
  const method = (init.method ?? 'GET').toUpperCase();
  if (
    method !== 'GET' &&
    method !== 'HEAD' &&
    method !== 'OPTIONS' &&
    !headers.has('X-Requested-With')
  ) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  return fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
}
