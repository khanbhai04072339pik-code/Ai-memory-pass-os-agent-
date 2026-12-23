import { Capacitor } from '@capacitor/core';
import {
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  type UserCredential,
} from 'firebase/auth';
import { apiUrl } from './apiClient';
import { auth, googleProvider, googleWebClientId } from './firebase';
import type { NativeGoogleAuthBridgePayload } from './androidBridge';

export interface ApkAuthCallbackPayload {
  idToken?: string;
  accessToken?: string;
  nonce?: string;
  error?: string;
}

export type UnifiedGoogleSignInResult =
  | { outcome: 'signed_in'; credential: UserCredential; via: 'native_android' | 'web_popup' }
  | { outcome: 'awaiting_browser_callback' };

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
    const timer = window.setTimeout(() => ctrl.abort(), 8000);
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

type NativeGooglePickerResult =
  | { status: 'signed_in'; credential: UserCredential }
  | { status: 'cancelled'; code: string; error: string }
  | { status: 'fallback_chrome'; code: string; error: string }
  | { status: 'error'; code: string; error: string };

async function signInWithNativeAndroidGoogle(
  webClientId: string
): Promise<NativeGooglePickerResult> {
  if (typeof window === 'undefined') {
    return {
      status: 'fallback_chrome',
      code: 'native/unavailable',
      error: 'Window unavailable.',
    };
  }

  const startFn = window.AndroidOSBridge?.startNativeGoogleSignIn;
  if (typeof startFn !== 'function') {
    return {
      status: 'fallback_chrome',
      code: 'native/bridge-missing',
      error: 'Native Google account picker is not present in this APK build.',
    };
  }

  const payload = await new Promise<NativeGoogleAuthBridgePayload>((resolve) => {
    let settled = false;
    let timeoutTimer: number | null = null;

    const cleanup = () => {
      if (timeoutTimer !== null) {
        window.clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      if (window.__onMemoryPassNativeGoogleAuthResult === handlePayload) {
        delete window.__onMemoryPassNativeGoogleAuthResult;
      }
      document.removeEventListener('visibilitychange', checkPendingOnResume);
      window.removeEventListener('focus', checkPendingOnResume);
    };

    const finish = (nextPayload: NativeGoogleAuthBridgePayload) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(nextPayload);
    };

    const handlePayload = (nextPayload: NativeGoogleAuthBridgePayload) => {
      finish(nextPayload);
    };

    const checkPendingOnResume = () => {
      if (document.visibilityState === 'hidden' || settled) return;
      const consumeFn = window.AndroidOSBridge?.consumePendingNativeGoogleAuthResult;
      if (typeof consumeFn !== 'function') return;
      try {
        const raw = consumeFn();
        if (raw && raw.trim()) {
          finish(JSON.parse(raw) as NativeGoogleAuthBridgePayload);
        }
      } catch {
        // Ignore parse failures while native picker is active
      }
    };

    window.__onMemoryPassNativeGoogleAuthResult = handlePayload;
    document.addEventListener('visibilitychange', checkPendingOnResume);
    window.addEventListener('focus', checkPendingOnResume);

    timeoutTimer = window.setTimeout(() => {
      finish({
        ok: false,
        cancelled: false,
        fallbackToChrome: false,
        code: 'auth/network-request-failed',
        error: 'Android Google account picker timed out. Please try again.',
      });
    }, 65_000);

    try {
      const startRaw = startFn(webClientId);
      const startParsed = JSON.parse(startRaw) as {
        started?: boolean;
        fallbackToChrome?: boolean;
        error?: string;
      };
      if (!startParsed.started) {
        finish({
          ok: false,
          cancelled: false,
          fallbackToChrome: startParsed.fallbackToChrome !== false,
          code: 'native/start-failed',
          error: startParsed.error || 'Could not open Android Google account picker.',
        });
      }
    } catch (err) {
      finish({
        ok: false,
        cancelled: false,
        fallbackToChrome: true,
        code: 'native/start-exception',
        error:
          err instanceof Error
            ? err.message
            : 'Unable to invoke native Android Google account picker.',
      });
    }
  });

  if (payload.cancelled) {
    return {
      status: 'cancelled',
      code: payload.code || 'auth/popup-closed-by-user',
      error: payload.error || 'Google Sign-In was cancelled before selecting an account.',
    };
  }

  if (payload.ok && payload.idToken?.trim()) {
    const credential = GoogleAuthProvider.credential(payload.idToken.trim());
    const userCred = await signInWithCredential(auth, credential);
    return { status: 'signed_in', credential: userCred };
  }

  if (payload.fallbackToChrome) {
    return {
      status: 'fallback_chrome',
      code: payload.code || 'native/credential-unavailable',
      error: payload.error || 'Native Google account picker is unavailable for this build.',
    };
  }

  return {
    status: 'error',
    code: payload.code || 'auth/unknown',
    error: payload.error || 'Google Sign-In failed.',
  };
}

let activeWebPopupSignInPromise: Promise<UnifiedGoogleSignInResult> | null = null;
let activeRawPopupPromise: Promise<UserCredential> | null = null;

function isFirebasePendingPromiseAssertion(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.toLowerCase().includes('pending promise was never set');
}

function normalizePopupAuthError(err: unknown): unknown {
  if (isFirebasePendingPromiseAssertion(err)) {
    return Object.assign(
      new Error('Google Sign-In popup was interrupted before completing. Please try again.'),
      { code: 'auth/popup-interrupted' }
    );
  }
  return err;
}

export async function performWebViewPopupGoogleSignInFallback(): Promise<UnifiedGoogleSignInResult> {
  if (activeWebPopupSignInPromise) {
    return activeWebPopupSignInPromise;
  }

  const runPopup = async (): Promise<UnifiedGoogleSignInResult> => {
    // Wait for any background Firebase PopupOperation from a previously timed-out/closed
    // attempt to settle before opening a new popup, avoiding PopupOperation.currentPopupAction.cancel()
    // racing against onAuthEvent ("Pending promise was never set").
    if (activeRawPopupPromise) {
      const stalePromise = activeRawPopupPromise;
      const outcome = await Promise.race<
        | { status: 'resolved'; credential: UserCredential }
        | { status: 'rejected' }
        | { status: 'still_pending' }
      >([
        stalePromise.then(
          (credential) => ({ status: 'resolved' as const, credential }),
          () => ({ status: 'rejected' as const })
        ),
        new Promise<{ status: 'still_pending' }>((resolve) =>
          window.setTimeout(() => resolve({ status: 'still_pending' }), 9500)
        ),
      ]);

      if (outcome.status === 'resolved') {
        return { outcome: 'signed_in', credential: outcome.credential, via: 'web_popup' };
      }
      if (outcome.status === 'still_pending') {
        throw Object.assign(
          new Error('A previous Google Sign-In popup is still finishing. Wait a few seconds and try again.'),
          { code: 'auth/cancelled-popup-request' }
        );
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 60));
    }

    const popupCleanupTasks: Array<() => void> = [];
    const nativeApkEnv = isCapacitorNativeApk();
    const uidBeforePopup = auth.currentUser?.uid ?? null;

    try {
      const popupPromise = signInWithPopup(auth, googleProvider);
      activeRawPopupPromise = popupPromise;
      void popupPromise.then(
        () => {
          if (activeRawPopupPromise === popupPromise) {
            activeRawPopupPromise = null;
          }
        },
        () => {
          if (activeRawPopupPromise === popupPromise) {
            activeRawPopupPromise = null;
          }
        }
      );

      const guardedPopupPromise = new Promise<UserCredential>((resolve, reject) => {
        let settled = false;
        let closeGraceTimer: number | null = null;
        let timeoutTimer: number | null = null;

        const cleanup = () => {
          if (closeGraceTimer !== null) window.clearTimeout(closeGraceTimer);
          if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
          if (nativeApkEnv) {
            window.removeEventListener('amp-oauth-popup-closed', onPopupClosed);
          }
        };
        popupCleanupTasks.push(cleanup);

        const onPopupClosed = () => {
          if (settled) return;
          if (closeGraceTimer !== null) window.clearTimeout(closeGraceTimer);
          closeGraceTimer = window.setTimeout(() => {
            if (settled) return;
            if (auth.currentUser && auth.currentUser.uid !== uidBeforePopup) return;
            settled = true;
            cleanup();
            reject(
              Object.assign(new Error('Google Sign-In popup was closed before completing.'), {
                code: 'auth/popup-closed-by-user',
              })
            );
          }, 1500);
        };

        if (nativeApkEnv) {
          window.addEventListener('amp-oauth-popup-closed', onPopupClosed);
        }

        timeoutTimer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(
            Object.assign(
              new Error('Google Sign-In timed out waiting for a response. Please try again.'),
              { code: 'auth/network-request-failed' }
            )
          );
        }, 120_000);

        popupPromise.then(
          (cred) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(cred);
          },
          (popupErr) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(normalizePopupAuthError(popupErr));
          }
        );
      });

      const credential = await guardedPopupPromise;
      return { outcome: 'signed_in', credential, via: 'web_popup' };
    } finally {
      popupCleanupTasks.forEach((fn) => fn());
    }
  };

  const tracked = runPopup().finally(() => {
    if (activeWebPopupSignInPromise === tracked) {
      activeWebPopupSignInPromise = null;
    }
  });
  activeWebPopupSignInPromise = tracked;
  return tracked;
}

/**
 * Unified Google Sign-In flow:
 * - On Capacitor Android APK: opens the native Android Google Account Picker
 *   (Credential Manager -> GoogleAuthProvider.credential(idToken) -> signInWithCredential),
 *   and if Play Services Credential Manager isn't configured for this APK's SHA-1 yet,
 *   falls back to system Chrome account chooser (/api/auth/apk-bridge -> signInWithCredential)
 *   rather than opening an empty in-app email/password WebView form.
 * - On Web / Desktop / Mobile Browser: preserves standard Firebase signInWithPopup.
 */
export async function performGoogleSignIn(): Promise<UnifiedGoogleSignInResult> {
  if (isCapacitorNativeApk()) {
    const nativeRes = await signInWithNativeAndroidGoogle(googleWebClientId);
    if (nativeRes.status === 'signed_in') {
      return {
        outcome: 'signed_in',
        credential: nativeRes.credential,
        via: 'native_android',
      };
    }

    if (nativeRes.status === 'cancelled') {
      throw Object.assign(new Error(nativeRes.error), {
        code: nativeRes.code || 'auth/popup-closed-by-user',
      });
    }

    if (nativeRes.status === 'fallback_chrome') {
      console.warn('[apkAuthBridge] Native Android account picker unavailable, trying Chrome account flow:', {
        code: nativeRes.code,
        error: nativeRes.error,
      });
      const chromeRes = await launchApkGoogleBrowserSignIn();
      if (chromeRes.launched) {
        return { outcome: 'awaiting_browser_callback' };
      }

      throw Object.assign(
        new Error(
          `Native Google account picker unavailable (${nativeRes.error}) and Chrome fallback failed (${chromeRes.error || 'unreachable'}). Ensure this APK's SHA-1 fingerprint is registered in Firebase Console (practical-starlight-s7cdj), or tap In-App Google Fallback / Email Login below.`
        ),
        { code: 'bridge/apk-bridge-unavailable' }
      );
    }

    throw Object.assign(new Error(nativeRes.error), {
      code: nativeRes.code || 'auth/unknown',
    });
  }

  return performWebViewPopupGoogleSignInFallback();
}
