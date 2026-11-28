import { auth } from './firebase';

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const DEFAULT_REMOTE_BACKEND_URL =
  'https://ais-pre-hzejlesa4udnonx7uki6a3-218813942852.asia-east1.run.app';

export function getResolvedBackendBaseUrl(): string {
  if (RAW_API_BASE) return RAW_API_BASE;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    const isCapacitor =
      window.location.protocol === 'capacitor:' ||
      Boolean((window as unknown as { Capacitor?: unknown }).Capacitor);
    if (isCapacitor || host.endsWith('.netlify.app')) {
      return DEFAULT_REMOTE_BACKEND_URL;
    }
  }
  return '';
}

/**
 * Resolves a backend API path.
 * - Hosted Cloud Run / localhost: returns `/api/...` (same-origin)
 * - Netlify static deployment or standalone Android APK: routes to `VITE_API_BASE_URL` or live Cloud Run backend
 */
export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getResolvedBackendBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

/**
 * Builds request headers including the signed-in user's Firebase ID token
 * (`Authorization: Bearer ...`) for server-verified admin & protected routes.
 */
export async function getFirebaseAuthHeaders(
  extraHeaders: Record<string, string> = {},
  forceRefresh = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken(forceRefresh);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {
    // Non-fatal; server will reject protected routes if token is missing
  }
  return headers;
}

/**
 * Performs an authenticated fetch against `/api/*` using the signed-in user's
 * Firebase ID token, automatically retrying once with a refreshed token on 401/403.
 */
export async function fetchWithFirebaseAuth(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const baseExtra =
    init.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
      ? (init.headers as Record<string, string>)
      : {};
  const headers = await getFirebaseAuthHeaders(baseExtra, false);
  const res = await fetch(apiUrl(path), {
    ...init,
    headers,
  });

  if ((res.status === 401 || res.status === 403) && auth.currentUser) {
    const refreshedHeaders = await getFirebaseAuthHeaders(baseExtra, true);
    return fetch(apiUrl(path), {
      ...init,
      headers: refreshedHeaders,
    });
  }
  return res;
}

