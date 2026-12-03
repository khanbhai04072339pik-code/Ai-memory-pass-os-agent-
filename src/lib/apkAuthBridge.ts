import { Capacitor } from '@capacitor/core';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { apiUrl } from './apiClient';
import { auth } from './firebase';

export interface ApkAuthCallbackPayload {
  idToken?: string;
  accessToken?: string;
  nonce?: string;
  error?: string;
}

const APK_NONCE_STORAGE_KEY = 'amp_apk_auth_nonce_v1';
const APK_NONCE_TTL_MS = 15 * 60 * 1000;

export function isCapacitorNativeApk(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    Capacitor.isNativePlatform() ||
    Boolean(window.AndroidOSBridge?.isNativeBridgeAvailable?.())
  );
}

function generateNonce(): string {
  const bytes = new Uint8Array(18);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function savePendingNonce(nonce: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      APK_NONCE_STORAGE_KEY,
      JSON.stringify({ nonce, createdAt: Date.now() })
    );
  } catch {
    // Non-fatal
  }
}

export function clearPendingApkNonce(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(APK_NONCE_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
}

function verifyAndConsumeNonce(receivedNonce: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(APK_NONCE_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { nonce?: string; createdAt?: number };
    const isFresh =
      typeof parsed.createdAt === 'number' &&
      Date.now() - parsed.createdAt <= APK_NONCE_TTL_MS;
    const matches =
      Boolean(parsed.nonce) &&
      Boolean(receivedNonce) &&
      parsed.nonce === receivedNonce;
    if (matches && isFresh) {
      window.localStorage.removeItem(APK_NONCE_STORAGE_KEY);
      return true;
    }
    if (!isFresh) {
      window.localStorage.removeItem(APK_NONCE_STORAGE_KEY);
    }
    return false;
  } catch {
    return false;
  }
}

const processedCallbackNonces = new Set<string>();

export async function completeApkGoogleCallback(
  payload: ApkAuthCallbackPayload
): Promise<{ ok: boolean; error?: string }> {
  if (payload.error) {
    clearPendingApkNonce();
    return { ok: false, error: payload.error };
  }

  const receivedNonce = (payload.nonce || '').trim();
  if (receivedNonce && processedCallbackNonces.has(receivedNonce)) {
    return { ok: true };
  }
  if (!verifyAndConsumeNonce(receivedNonce)) {
    return {
      ok: false,
      error: 'Google sign-in session expired or did not match this request. Please tap Continue with Google again.',
    };
  }
  if (receivedNonce) {
    processedCallbackNonces.add(receivedNonce);
  }

  const idToken = (payload.idToken || '').trim() || null;
  const accessToken = (payload.accessToken || '').trim() || null;
  if (!idToken && !accessToken) {
    return {
      ok: false,
      error: 'Google did not return an authentication token. Please try signing in again.',
    };
  }

  const credential = GoogleAuthProvider.credential(idToken, accessToken);
  await signInWithCredential(auth, credential);
  return { ok: true };
}

export function consumePendingNativeApkAuthPayload(): ApkAuthCallbackPayload | null {
  if (typeof window === 'undefined') return null;
  const fn = window.AndroidOSBridge?.consumePendingApkAuthResult;
  if (typeof fn !== 'function') return null;
  try {
    const raw = fn();
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw) as ApkAuthCallbackPayload;
    if (
      parsed &&
      (parsed.idToken || parsed.accessToken || parsed.error || parsed.nonce)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function launchApkGoogleBrowserSignIn(): Promise<{
  launched: boolean;
  error?: string;
}> {
  if (typeof window === 'undefined' || !isCapacitorNativeApk()) {
    return { launched: false, error: 'Native Android bridge not available.' };
  }

  const pingUrl = apiUrl('/api/auth/apk-bridge?ping=1');
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3000);
    const resp = await fetch(pingUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    }).finally(() => window.clearTimeout(timer));

    if (!resp.ok) {
      return {
        launched: false,
        error: `External auth bridge unavailable (HTTP ${resp.status}).`,
      };
    }

    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        launched: false,
        error: 'External auth bridge returned non-JSON response.',
      };
    }

    const pingData = (await resp.json()) as { ok?: boolean };
    if (!pingData?.ok) {
      return {
        launched: false,
        error: 'External auth bridge is not configured with Firebase Web config.',
      };
    }
  } catch (err) {
    return {
      launched: false,
      error:
        err instanceof Error
          ? `External auth bridge unreachable: ${err.message}`
          : 'External auth bridge unreachable.',
    };
  }

  const nonce = generateNonce();
  savePendingNonce(nonce);

  const authBridgeUrl = apiUrl(
    `/api/auth/apk-bridge?nonce=${encodeURIComponent(nonce)}&scheme=${encodeURIComponent('com.aimemorypass.agent')}`
  );

  const openFn = window.AndroidOSBridge?.openExternalAuthUrl;
  if (typeof openFn !== 'function') {
    clearPendingApkNonce();
    return {
      launched: false,
      error:
        'Please rebuild the Android APK so the updated external browser OAuth bridge is included.',
    };
  }

  try {
    const rawResult = openFn(authBridgeUrl);
    const parsed = JSON.parse(rawResult) as { ok?: boolean; error?: string };
    if (!parsed.ok) {
      clearPendingApkNonce();
      return {
        launched: false,
        error: parsed.error || 'Could not open system browser for Google Sign-In.',
      };
    }
    return { launched: true };
  } catch {
    clearPendingApkNonce();
    return {
      launched: false,
      error: 'Failed to launch Chrome for Google Sign-In.',
    };
  }
}
