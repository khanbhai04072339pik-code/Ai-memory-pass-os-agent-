import { Capacitor } from '@capacitor/core';
import { auth } from './firebase';

/**
 * Sanitizes VITE_API_BASE_URL by stripping surrounding/embedded quotes (`"`, `'`, `%22`, `%27`),
 * accidental `VITE_API_BASE_URL=` prefixes, and trailing slashes or `/api` suffixes.
 * Falls back to `''` (relative `/api/...` same-origin routing) if empty or not a valid HTTP(S) URL.
 */
export function sanitizeApiBaseUrl(rawValue: unknown): string {
  if (typeof rawValue !== 'string') return '';
  let cleaned = rawValue.trim();

  for (let i = 0; i < 5; i += 1) {
    const next = cleaned
      .replace(/%22|%27/gi, '')
      .replace(/["'`]/g, '')
      .trim()
      .replace(/^VITE_API_BASE_URL\s*=\s*/i, '')
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  cleaned = cleaned.replace(/\/+$/, '');
  if (!cleaned) return '';

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname) return '';
    let pathname = parsed.pathname.replace(/\/+$/, '');
    if (pathname === '/api') {
      pathname = '';
    }
    return `${parsed.origin}${pathname}`;
  } catch {
    return '';
  }
}

const FALLBACK_APK_BACKEND_URL =
  'https://ais-pre-hzejlesa4udnonx7uki6a3-218813942852.asia-east1.run.app';
const RAW_API_BASE = sanitizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
export const DEFAULT_REMOTE_BACKEND_URL = RAW_API_BASE;

export function getResolvedBackendBaseUrl(): string {
  if (RAW_API_BASE) return RAW_API_BASE;
  if (
    typeof window !== 'undefined' &&
    (Capacitor.isNativePlatform() ||
      Boolean(window.AndroidOSBridge?.isNativeBridgeAvailable?.()) ||
      window.location?.protocol === 'capacitor:')
  ) {
    return FALLBACK_APK_BACKEND_URL;
  }
  return '';
}

/**
 * Resolves a backend API path.
 * - Same-origin Express / Cloud Run / Vite dev & preview: returns `/api/...`
 * - Netlify static deployment or standalone Android APK: routes to sanitized `VITE_API_BASE_URL` when configured
 */
export function apiUrl(path: string, baseOverride?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base =
    baseOverride !== undefined ? sanitizeApiBaseUrl(baseOverride) : getResolvedBackendBaseUrl();
  if (!base) return normalizedPath;
  if (typeof window !== 'undefined' && window.location?.origin && base === window.location.origin) {
    return normalizedPath;
  }
  return `${base}${normalizedPath}`;
}

export function isNetworkFetchError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('load failed') ||
    msg.includes('err_network') ||
    msg.includes('connection refused') ||
    msg.includes('the internet connection appears to be offline') ||
    msg.includes('aborted')
  );
}

export function formatNetworkErrorMessage(err: unknown, endpointLabel = 'Backend API'): string {
  const serviceLabel = getServiceLabel(endpointLabel);
  if (err instanceof DOMException && err.name === 'AbortError') {
    return `${serviceLabel} (${endpointLabel}) timed out while waiting for the server. Please retry.`;
  }
  if (isNetworkFetchError(err)) {
    return `${serviceLabel} (${endpointLabel}) could not reach the backend server right now. Check that the Express server is running or retry shortly.`;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return `${serviceLabel} (${endpointLabel}) request failed unexpectedly.`;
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
    Accept: 'application/json',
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

async function fetchSingleTargetWithTokenRetry(
  targetUrl: string,
  init: RequestInit,
  baseExtra: Record<string, string>,
  headers: Record<string, string>
): Promise<Response> {
  const res = await fetch(targetUrl, {
    ...init,
    headers,
  });

  if ((res.status === 401 || res.status === 403) && auth.currentUser) {
    try {
      const refreshedHeaders = await getFirebaseAuthHeaders(baseExtra, true);
      return await fetch(targetUrl, {
        ...init,
        headers: refreshedHeaders,
      });
    } catch {
      return res;
    }
  }
  return res;
}

/**
 * Performs an authenticated fetch against `/api/*` using the signed-in user's
 * Firebase ID token, automatically retrying once with a refreshed token on 401/403,
 * and falling back to same-origin `/api/*` if a configured remote VITE_API_BASE_URL fails with a network/CORS/404 error.
 */
export async function fetchWithFirebaseAuth(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const baseExtra =
    init.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
      ? (init.headers as Record<string, string>)
      : {};
  const headers = await getFirebaseAuthHeaders(baseExtra, false);
  const primaryUrl = apiUrl(normalizedPath);
  const canTrySameOriginFallback =
    typeof window !== 'undefined' &&
    Boolean(window.location?.origin) &&
    primaryUrl !== normalizedPath &&
    normalizedPath.startsWith('/api');

  try {
    const res = await fetchSingleTargetWithTokenRetry(primaryUrl, init, baseExtra, headers);
    if (canTrySameOriginFallback && (res.status === 404 || res.status === 502 || res.status === 503)) {
      try {
        const sameOriginRes = await fetchSingleTargetWithTokenRetry(
          normalizedPath,
          init,
          baseExtra,
          headers
        );
        const contentType = (sameOriginRes.headers.get('content-type') || '').toLowerCase();
        if (sameOriginRes.ok || contentType.includes('application/json')) {
          return sameOriginRes;
        }
      } catch {
        // Keep original primary response below if same-origin also fails
      }
    }
    return res;
  } catch (err) {
    if (canTrySameOriginFallback) {
      try {
        return await fetchSingleTargetWithTokenRetry(normalizedPath, init, baseExtra, headers);
      } catch (fallbackErr) {
        throw new Error(formatNetworkErrorMessage(fallbackErr, normalizedPath));
      }
    }
    throw new Error(formatNetworkErrorMessage(err, normalizedPath));
  }
}

export interface SafeJsonParseResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  isEmpty: boolean;
  isHtml: boolean;
  isNetworkError?: boolean;
  isNetworkFallbackCandidate: boolean;
  data: T | null;
  errorMessage: string;
}

export async function safeFetchJsonWithFirebaseAuth<T = Record<string, unknown>>(
  path: string,
  init: RequestInit = {},
  endpointLabel = path
): Promise<SafeJsonParseResult<T> & { isNetworkError: boolean }> {
  try {
    const res = await fetchWithFirebaseAuth(path, init);
    const parsed = await safeParseJsonResponse<T>(res, endpointLabel);
    return {
      ...parsed,
      isNetworkError: Boolean(parsed.isNetworkFallbackCandidate && !parsed.ok && parsed.status === 0),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      isEmpty: true,
      isHtml: false,
      isNetworkError: true,
      isNetworkFallbackCandidate: true,
      data: null,
      errorMessage: formatNetworkErrorMessage(err, endpointLabel),
    };
  }
}

function getServiceLabel(endpointLabel: string): string {
  const lower = endpointLabel.toLowerCase();
  if (lower.includes('key-rotator')) return 'Key Vault API';
  if (lower.includes('payments')) return 'Payment API';
  if (lower.includes('admin')) return 'Admin API';
  if (lower.includes('subscription')) return 'Subscription API';
  return 'Backend API';
}

function getSafeResponseTarget(res: Response): string {
  if (!res.url) return '';
  try {
    const parsed = new URL(res.url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '';
  }
}

/**
 * Safely parses an HTTP Response without throwing on empty bodies, HTML error pages,
 * or malformed JSON (preventing `Unexpected end of JSON input`).
 */
export async function safeParseJsonResponse<T = Record<string, unknown>>(
  res: Response,
  endpointLabel = 'API'
): Promise<SafeJsonParseResult<T>> {
  const status = res.status;
  const serviceLabel = getServiceLabel(endpointLabel);
  const safeTarget = getSafeResponseTarget(res);
  const targetHint = safeTarget ? ` (${safeTarget})` : '';
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await res.text();
  } catch (readErr) {
    console.warn(`[API:${endpointLabel}] Failed reading response body (HTTP ${status}):`, readErr);
    return {
      ok: false,
      status,
      isEmpty: true,
      isHtml: false,
      isNetworkFallbackCandidate: true,
      data: null,
      errorMessage: `Unable to read response from ${serviceLabel} [${endpointLabel}] (HTTP ${status}).`,
    };
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    console.warn(`[API:${endpointLabel}] Empty response body (HTTP ${status})`);
    return {
      ok: false,
      status,
      isEmpty: true,
      isHtml: false,
      isNetworkFallbackCandidate: status >= 500 || status === 404 || status === 405 || status === 204,
      data: null,
      errorMessage:
        status >= 500
          ? `${serviceLabel} (${endpointLabel}) temporarily unavailable — empty response (HTTP ${status}). Please retry.`
          : status === 404 || status === 405
            ? `${serviceLabel} (${endpointLabel}) endpoint unavailable (HTTP ${status})${targetHint}. Ensure the Express API server is running or set VITE_API_BASE_URL to your live backend host.`
            : `${serviceLabel} (${endpointLabel}) returned an empty response (HTTP ${status}).`,
    };
  }

  const lowerTrimmed = trimmed.toLowerCase();
  const looksHtml =
    contentType.includes('text/html') ||
    lowerTrimmed.startsWith('<!doctype') ||
    lowerTrimmed.startsWith('<html') ||
    lowerTrimmed.startsWith('<head') ||
    lowerTrimmed.startsWith('<body') ||
    lowerTrimmed.startsWith('<title');

  if (looksHtml) {
    console.warn(
      `[API:${endpointLabel}] Received HTML instead of JSON (HTTP ${status}${safeTarget ? `, target=${safeTarget}` : ''})`
    );
    let htmlErrorMessage: string;
    if (status === 404) {
      htmlErrorMessage = `${serviceLabel} (${endpointLabel}) returned an HTML 404 page (HTTP 404) instead of JSON${targetHint}. Verify the Express backend is deployed and VITE_API_BASE_URL points to a live API host.`;
    } else if (status >= 200 && status < 300) {
      htmlErrorMessage = `${serviceLabel} (${endpointLabel}) returned an HTML page (HTTP ${status}) instead of JSON${targetHint} — static SPA fallback intercepted the API path. Configure VITE_API_BASE_URL to your live backend server.`;
    } else if (status === 302 || status === 401 || status === 403) {
      htmlErrorMessage = `${serviceLabel} (${endpointLabel}) returned an HTML auth/redirect page (HTTP ${status}) instead of JSON${targetHint}. Ensure the backend is reachable without proxy login or sign in on the same origin.`;
    } else {
      htmlErrorMessage = `${serviceLabel} (${endpointLabel}) returned an HTML error page (HTTP ${status}) instead of JSON${targetHint}. Please retry shortly.`;
    }

    return {
      ok: false,
      status,
      isEmpty: false,
      isHtml: true,
      isNetworkFallbackCandidate: true,
      data: null,
      errorMessage: htmlErrorMessage,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T & { error?: unknown; message?: unknown };
    const serverErr =
      parsed && typeof parsed === 'object'
        ? typeof parsed.error === 'string'
          ? parsed.error
          : typeof parsed.message === 'string' && !res.ok
            ? parsed.message
            : ''
        : '';

    const formattedServerErr =
      !res.ok && serverErr
        ? serverErr.includes(`HTTP ${status}`)
          ? serverErr
          : `${serverErr} (HTTP ${status})`
        : '';

    return {
      ok: res.ok,
      status,
      isEmpty: false,
      isHtml: false,
      isNetworkFallbackCandidate: status >= 500,
      data: parsed,
      errorMessage: res.ok
        ? ''
        : formattedServerErr || `${serviceLabel} (${endpointLabel}) failed with status HTTP ${status}.`,
    };
  } catch (parseErr) {
    console.warn(
      `[API:${endpointLabel}] Invalid JSON (HTTP ${status}, content-type=${contentType || 'unknown'}):`,
      parseErr instanceof Error ? parseErr.message : 'parse error'
    );
    return {
      ok: false,
      status,
      isEmpty: false,
      isHtml: false,
      isNetworkFallbackCandidate: status >= 500 || status === 404 || status === 405,
      data: null,
      errorMessage:
        status === 404 || status === 405
          ? `${serviceLabel} (${endpointLabel}) endpoint unavailable (HTTP ${status})${targetHint}. Returned non-JSON response.`
          : `${serviceLabel} (${endpointLabel}) returned non-JSON response (HTTP ${status})${targetHint}.`,
    };
  }
}
