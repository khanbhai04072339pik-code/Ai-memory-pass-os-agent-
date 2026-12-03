import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Phone,
  ShieldCheck,
  Loader2,
  AlertCircle,
  Sun,
  Moon,
  Smartphone,
  ExternalLink,
  Sparkles,
  Cpu,
  Lock,
} from 'lucide-react';
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  type ConfirmationResult,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  clearPendingApkNonce,
  completeApkGoogleCallback,
  consumePendingNativeApkAuthPayload,
  isCapacitorNativeApk,
  launchApkGoogleBrowserSignIn,
  type ApkAuthCallbackPayload,
} from '../lib/apkAuthBridge';
import type { ThemeMode } from '../lib/theme';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallButton } from './PWAInstallButton';
import { RobotMascot } from './RobotMascot';
import type { GlobalKillSwitchConfig } from '../types';

interface AuthWelcomeScreenProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  globalKillSwitch?: GlobalKillSwitchConfig;
}

type AuthMode = 'welcome' | 'phone' | 'otp';

export const AuthWelcomeScreen: React.FC<AuthWelcomeScreenProps> = ({
  theme,
  onToggleTheme,
  globalKillSwitch,
}) => {
  const [mode, setMode] = useState<AuthMode>('welcome');
  const [isLoading, setIsLoading] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [error, setError] = useState('');
  const [confirmationResult, setConfirmationResult] =
    useState<ConfirmationResult | null>(null);

  const [awaitingApkBrowserAuth, setAwaitingApkBrowserAuth] = useState(false);

  const { isInAppWebView } = usePWAInstall();
  const isNativeApk = isCapacitorNativeApk();
  const recaptchaContainerRef = useRef<HTMLDivElement>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const isMountedRef = useRef(true);
  const googleAttemptSeqRef = useRef(0);
  const isEmbeddedIframe =
    typeof window !== 'undefined' && window.self !== window.top;
  const currentHost =
    typeof window !== 'undefined' ? window.location.hostname : '';
  const currentHref =
    typeof window !== 'undefined' ? window.location.href : '/';

  const clearRecaptchaVerifier = () => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore clear errors on unrendered/expired reCAPTCHA instances
      }
      recaptchaVerifierRef.current = null;
    }
    if (recaptchaContainerRef.current) {
      recaptchaContainerRef.current.innerHTML = '';
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    let active = true;

    const processApkCallback = async (payload: ApkAuthCallbackPayload) => {
      if (!active || !isMountedRef.current) return;
      setError('');
      setIsLoading(true);
      try {
        const res = await completeApkGoogleCallback(payload);
        if (!active || !isMountedRef.current) return;
        if (!res.ok) {
          console.error('[AuthWelcomeScreen] APK Google callback rejected:', {
            error: res.error,
          });
          setError(res.error || 'Google Sign-In inside Chrome did not complete.');
          setAwaitingApkBrowserAuth(false);
          setIsLoading(false);
        }
      } catch (err) {
        if (!active || !isMountedRef.current) return;
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: string }).code)
            : 'auth/unknown';
        const message = err instanceof Error ? err.message : String(err);
        console.error('[AuthWelcomeScreen] APK Google signInWithCredential failed:', {
          code,
          message,
          err,
        });
        setError(mapAuthError(err));
        setAwaitingApkBrowserAuth(false);
        setIsLoading(false);
      }
    };

    if (isNativeApk) {
      window.__onMemoryPassApkAuthCallback = (payload) => {
        void processApkCallback(payload);
      };
      const pending = consumePendingNativeApkAuthPayload();
      if (pending) {
        void processApkCallback(pending);
      }
      const onResumeCheck = () => {
        if (document.visibilityState === 'hidden' || !isMountedRef.current) return;
        const buffered = consumePendingNativeApkAuthPayload();
        if (buffered) {
          void processApkCallback(buffered);
          return;
        }
        window.setTimeout(() => {
          if (!active || !isMountedRef.current) return;
          if (!auth.currentUser) {
            setIsLoading(false);
          }
        }, 1200);
      };
      document.addEventListener('visibilitychange', onResumeCheck);
      window.addEventListener('focus', onResumeCheck);
      return () => {
        active = false;
        isMountedRef.current = false;
        googleAttemptSeqRef.current += 1;
        delete window.__onMemoryPassApkAuthCallback;
        document.removeEventListener('visibilitychange', onResumeCheck);
        window.removeEventListener('focus', onResumeCheck);
        clearRecaptchaVerifier();
      };
    }

    return () => {
      active = false;
      isMountedRef.current = false;
      googleAttemptSeqRef.current += 1;
      clearRecaptchaVerifier();
    };
  }, [isNativeApk]);

  const mapAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    const msg = err instanceof Error ? err.message : '';
    const nativeApk = isCapacitorNativeApk();
    if (
      code === 'auth/disallowed-useragent' ||
      msg.toLowerCase().includes('disallowed_useragent')
    ) {
      return nativeApk
        ? 'Google blocks embedded Android WebView sign-in. Tap "Continue with Google" to sign in via Chrome or use Phone OTP below.'
        : 'Google Sign-In cannot run inside WhatsApp/in-app mini-browsers. Tap ⋮ (top-right) -> Open in Chrome / Vivo Browser, or use Phone OTP below.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `Domain "${currentHost || 'localhost'}" is not allowlisted in Firebase Auth. In Firebase Console (project practical-starlight-s7cdj) -> Authentication -> Settings -> Authorized domains, add "${currentHost || 'localhost'}".`;
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Google Sign-In was cancelled before completing. Tap "Continue with Google" to try again.';
    }
    if (code === 'auth/cancelled-popup-request') {
      return 'Another Google Sign-In popup is already open. Close it or complete sign-in and try again.';
    }
    if (code === 'auth/popup-blocked') {
      return isEmbeddedIframe
        ? 'Preview iframe blocked the Google popup. Tap "Open in New Tab" below to sign in cleanly.'
        : 'Popup was blocked by your browser. Allow popups for this site and tap "Continue with Google" again.';
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      return isEmbeddedIframe
        ? 'Google Sign-In popup cannot open inside this embedded frame. Tap "Open in New Tab" below.'
        : 'This browser environment blocked Google Sign-In popups. Open the app in Chrome or use Phone OTP below.';
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'An account already exists with this email using a different sign-in method.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while connecting to Firebase Auth. Check your internet and retry.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Phone SMS sign-in is disabled on this Firebase project (or restricted on Starter Tier). Please use Continue with Google instead.';
    }
    if (code === 'auth/billing-not-enabled') {
      return 'Phone SMS OTP requires Firebase Blaze billing (unavailable on Starter Tier). Please sign in using Continue with Google instead.';
    }
    if (
      code === 'auth/captcha-check-failed' ||
      code === 'auth/invalid-app-credential' ||
      code === 'auth/missing-client-identifier' ||
      code === 'auth/app-not-authorized'
    ) {
      return 'Phone verification (reCAPTCHA / Play Integrity) is blocked in this build or on Starter Tier. Please use Continue with Google instead.';
    }
    if (code === 'auth/quota-exceeded') {
      return 'Daily SMS OTP quota has been reached for this Firebase project. Please sign in with Continue with Google instead.';
    }
    if (code === 'auth/invalid-verification-code') {
      return 'Incorrect OTP code. Please verify the SMS code and try again.';
    }
    if (code === 'auth/code-expired') {
      return 'This OTP code has expired. Tap Change and request a new code, or use Google Sign-In.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many verification attempts. Wait a moment or sign in with Google instead.';
    }
    if (msg.toLowerCase().includes('recaptcha has already been rendered')) {
      return 'Verification widget reset—please tap Send SMS OTP once more, or sign in with Google.';
    }
    return msg || 'Authentication failed.';
  };

  const handleGoogleSignIn = async () => {
    if (isLoading) return;
    const attemptId = ++googleAttemptSeqRef.current;
    setError('');
    setIsLoading(true);

    const popupCleanupTasks: Array<() => void> = [];
    try {
      const popupPromise = signInWithPopup(auth, googleProvider);
      const guardedPopupPromise = new Promise<Awaited<typeof popupPromise>>((resolve, reject) => {
        let settled = false;
        let closeGraceTimer: number | null = null;
        let timeoutTimer: number | null = null;

        const cleanup = () => {
          if (closeGraceTimer !== null) window.clearTimeout(closeGraceTimer);
          if (timeoutTimer !== null) window.clearTimeout(timeoutTimer);
          window.removeEventListener('amp-oauth-popup-closed', onNativePopupClosed);
        };
        popupCleanupTasks.push(cleanup);

        const onNativePopupClosed = () => {
          if (settled) return;
          if (closeGraceTimer !== null) window.clearTimeout(closeGraceTimer);
          closeGraceTimer = window.setTimeout(() => {
            if (settled || auth.currentUser) return;
            settled = true;
            cleanup();
            reject(
              Object.assign(new Error('Google Sign-In popup was closed before completing.'), {
                code: 'auth/popup-closed-by-user',
              })
            );
          }, 900);
        };

        window.addEventListener('amp-oauth-popup-closed', onNativePopupClosed);
        timeoutTimer = window.setTimeout(() => {
          if (settled || auth.currentUser) return;
          settled = true;
          cleanup();
          reject(
            Object.assign(new Error('Google Sign-In timed out waiting for a response. Please try again.'), {
              code: 'auth/network-request-failed',
            })
          );
        }, 90000);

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
            reject(popupErr);
          }
        );
      });

      await guardedPopupPromise;
      if (isMountedRef.current && googleAttemptSeqRef.current === attemptId) {
        setAwaitingApkBrowserAuth(false);
      }
    } catch (err) {
      if (!isMountedRef.current || googleAttemptSeqRef.current !== attemptId) {
        return;
      }
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : 'auth/unknown';
      const message = err instanceof Error ? err.message : String(err);
      console.error('[AuthWelcomeScreen] Google signInWithPopup failed:', {
        code,
        message,
        isNativeApk,
        err,
      });

      if (
        isNativeApk &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/disallowed-useragent' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/unauthorized-domain')
      ) {
        try {
          const bridgeRes = await launchApkGoogleBrowserSignIn();
          if (bridgeRes.launched && isMountedRef.current) {
            setAwaitingApkBrowserAuth(true);
            return;
          }
          console.warn('[AuthWelcomeScreen] External APK Chrome bridge unavailable:', {
            bridgeError: bridgeRes.error,
          });
        } catch (bridgeErr) {
          console.warn('[AuthWelcomeScreen] External APK Chrome bridge fallback threw:', bridgeErr);
        }
      }

      setAwaitingApkBrowserAuth(false);
      setError(mapAuthError(err));
    } finally {
      popupCleanupTasks.forEach((fn) => fn());
      if (isMountedRef.current && googleAttemptSeqRef.current === attemptId) {
        setIsLoading(false);
      }
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phoneInput.replace(/\D/g, '');
    if (cleaned.length !== 10) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      clearRecaptchaVerifier();

      const hostEl = recaptchaContainerRef.current;
      if (!hostEl) {
        throw new Error('reCAPTCHA mount element unavailable.');
      }

      // Mount into a fresh disposable child node so Firebase never hits "already been rendered in this element"
      const mountNode = document.createElement('div');
      hostEl.appendChild(mountNode);

      const verifier = new RecaptchaVerifier(auth, mountNode, {
        size: 'invisible',
        'expired-callback': () => {
          clearRecaptchaVerifier();
        },
      });
      recaptchaVerifierRef.current = verifier;
      await verifier.render();

      const fullNumber = `+91${cleaned}`;
      const result = await signInWithPhoneNumber(auth, fullNumber, verifier);
      setConfirmationResult(result);
      clearRecaptchaVerifier();
      setMode('otp');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : 'auth/phone-error';
      const message = err instanceof Error ? err.message : String(err);
      console.error('[AuthWelcomeScreen] Phone signInWithPhoneNumber failed:', {
        code,
        message,
        err,
      });
      clearRecaptchaVerifier();
      setError(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmationResult) {
      setError('OTP session expired. Please request a new SMS code.');
      setMode('phone');
      return;
    }
    const code = otpInput.trim();
    if (code.length < 6) {
      setError('Enter the 6-digit SMS OTP sent to your phone.');
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      await confirmationResult.confirm(code);
      clearRecaptchaVerifier();
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : 'auth/otp-verify-error';
      console.error('[AuthWelcomeScreen] Phone OTP verification failed:', {
        code: errCode,
        message: err instanceof Error ? err.message : String(err),
        err,
      });
      if (isMountedRef.current) {
        setError(mapAuthError(err));
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  };

  return (
    <div className="min-h-dvh w-full cosmic-canvas text-slate-900 dark:text-slate-100 flex flex-col justify-between px-4 sm:px-6 py-6 sm:py-8 transition-colors">
      <div ref={recaptchaContainerRef} />

      {/* Top cosmic brand bar & theme toggle */}
      <div className="max-w-xl w-full mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <RobotMascot variant="avatar" className="w-9 h-9" />
          <div>
            <span className="font-display text-base font-semibold tracking-tight text-slate-900 dark:text-white block leading-tight">
              AI Memory Pass
            </span>
            <span className="text-[11px] text-cyan-600 dark:text-cyan-400 font-medium block leading-tight">
              Autonomous OS Agent
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="min-h-[42px] px-3.5 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 flex items-center gap-1.5 cursor-pointer transition-all"
        >
          {theme === 'light' ? (
            <>
              <Moon className="w-3.5 h-3.5 text-blue-600" />
              <span>Cosmic Dark</span>
            </>
          ) : (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span>Light</span>
            </>
          )}
        </button>
      </div>

      {/* Center hero + glowing cosmic auth card */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-xl w-full mx-auto my-auto py-6 space-y-5"
      >
        {globalKillSwitch?.appShutdown && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/45 border border-rose-300 dark:border-rose-500/40 p-4 text-xs text-rose-800 dark:text-rose-200 space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{globalKillSwitch.shutdownTitle || 'App Temporarily Paused'}</span>
            </p>
            <p className="leading-relaxed">
              {globalKillSwitch.shutdownMessage ||
                'AI Memory Pass is temporarily paused for maintenance by the Founder. Regular user access is locked; Founder Super Admin may sign in below to restore.'}
            </p>
          </div>
        )}

        {/* Hero Mascot + Copy */}
        <div className="text-center space-y-3">
          <div className="flex justify-center">
            <RobotMascot variant="hero" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/10 dark:bg-cyan-500/15 border border-blue-500/20 dark:border-cyan-400/30 text-[11px] font-medium text-blue-700 dark:text-cyan-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Encrypted Cloud Memory · 58-App Android Bridge</span>
          </div>
          <h1
            className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.15]"
            style={{ textWrap: 'balance' }}
          >
            Your personal memory &amp; autonomous OS agent.
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
            Sync your Notes, Code, Media &amp; Auto-Hisab vaults with real-time voice assistance and Human-in-the-Loop app execution.
          </p>
        </div>

        {/* 3 Compact Capability Cards */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-xl cosmic-card p-3 text-center space-y-1">
            <Cpu className="w-4 h-4 text-cyan-500 mx-auto" />
            <p className="text-[11px] font-semibold text-slate-900 dark:text-white">58-App Hub</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              API-free OS bridge
            </p>
          </div>
          <div className="rounded-xl cosmic-card p-3 text-center space-y-1">
            <Lock className="w-4 h-4 text-blue-500 mx-auto" />
            <p className="text-[11px] font-semibold text-slate-900 dark:text-white">Cloud Vaults</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              Hisab, Code &amp; Media
            </p>
          </div>
          <div className="rounded-xl cosmic-card p-3 text-center space-y-1">
            <ShieldCheck className="w-4 h-4 text-emerald-500 mx-auto" />
            <p className="text-[11px] font-semibold text-slate-900 dark:text-white">Fraud Shield</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              Call screen &amp; alarms
            </p>
          </div>
        </div>

        {/* Luminous Auth Card */}
        <div className="rounded-3xl cosmic-card cosmic-card-glow p-5 sm:p-6 space-y-3">
          {mode === 'welcome' && (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isLoading}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 text-white font-semibold text-sm flex items-center justify-center gap-3 shadow-[0_6px_22px_rgba(37,99,235,0.35)] hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-70"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                  </span>
                )}
                <span className="whitespace-nowrap">
                  {isLoading ? 'Connecting to Google…' : 'Continue with Google'}
                </span>
              </button>

              <p className="text-[11.5px] text-center text-slate-500 dark:text-slate-400 leading-snug">
                Tap <strong>Continue with Google</strong> and select your Google account to continue.
              </p>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('phone');
                }}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100/80 dark:bg-[#0b1228] border border-slate-200 dark:border-blue-400/20 text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-cyan-400/50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Phone className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span className="whitespace-nowrap">Sign in with Phone OTP</span>
              </button>

              {isInAppWebView && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/30 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
                  <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    Opened inside an in-app browser. For best Google Login &amp; Vivo app install, tap <strong>⋮ (top-right) → Open in Chrome / Vivo Browser</strong>.
                  </span>
                </div>
              )}

              <PWAInstallButton variant="auth" />

              {awaitingApkBrowserAuth && !error && (
                <div className="rounded-xl bg-cyan-50 dark:bg-cyan-500/12 border border-cyan-200 dark:border-cyan-400/30 p-3 text-xs text-cyan-900 dark:text-cyan-100 flex items-center justify-between gap-2">
                  <span className="leading-relaxed">
                    Complete Google Sign-In in Chrome and tap <strong>Return to AI Memory Pass</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingApkNonce();
                      setAwaitingApkBrowserAuth(false);
                    }}
                    className="shrink-0 font-semibold underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-2">
                    <p className="leading-relaxed">{error}</p>
                    {isEmbeddedIframe && (
                      <div className="flex flex-wrap items-center gap-3">
                        <a
                          href={currentHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold underline text-amber-700 dark:text-amber-300 hover:opacity-80"
                        >
                          <span>Open in New Tab</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {mode === 'phone' && (
            <form onSubmit={handleSendOtp} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Firebase Phone Authentication
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearRecaptchaVerifier();
                    setError('');
                    setMode('welcome');
                  }}
                  className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Back
                </button>
              </div>
              <div className="flex items-center rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 focus-within:border-cyan-400 overflow-hidden">
                <span className="px-3.5 py-3 text-sm font-mono text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-blue-400/20 select-none">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="10-digit mobile number"
                  className="w-full bg-transparent px-3.5 py-3 text-sm font-mono text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
                  autoFocus
                />
              </div>
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
                  <p className="leading-relaxed">{error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      clearRecaptchaVerifier();
                      setMode('welcome');
                      void handleGoogleSignIn();
                    }}
                    className="inline-flex items-center gap-1.5 font-semibold underline text-cyan-700 dark:text-cyan-300 hover:opacity-80 cursor-pointer"
                  >
                    <span>Continue with Google instead</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:brightness-105 transition-all cursor-pointer disabled:opacity-70"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Send SMS OTP</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {mode === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Verify +91 {phoneInput}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearRecaptchaVerifier();
                    setConfirmationResult(null);
                    setError('');
                    setOtpInput('');
                    setMode('phone');
                  }}
                  className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Change
                </button>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 6-digit SMS OTP"
                className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 px-3.5 py-3 text-sm font-mono tracking-widest text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                autoFocus
              />
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
                  <p className="leading-relaxed">{error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      clearRecaptchaVerifier();
                      setConfirmationResult(null);
                      setMode('welcome');
                      void handleGoogleSignIn();
                    }}
                    className="inline-flex items-center gap-1.5 font-semibold underline text-cyan-700 dark:text-cyan-300 hover:opacity-80 cursor-pointer"
                  >
                    <span>Continue with Google instead</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              )}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:brightness-105 transition-all cursor-pointer disabled:opacity-70"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <span>Verify &amp; Sign In</span>
                )}
              </button>
            </form>
          )}
        </div>
      </motion.div>

      {/* Quiet bottom footer */}
      <div className="max-w-xl w-full mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-4 border-t border-slate-200/80 dark:border-blue-400/15">
        <span>Firebase Auth &amp; Cloud Sync</span>
        <span className="font-mono tabular-nums">Free ₹0 · Pro ₹399 · Ultra ₹599</span>
      </div>
    </div>
  );
};
