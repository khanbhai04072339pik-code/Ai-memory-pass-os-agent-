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
} from 'lucide-react';
import {
  RecaptchaVerifier,
  getRedirectResult,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  type ConfirmationResult,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { SUPER_ADMIN_EMAIL } from '../lib/adminConfig';
import type { ThemeMode } from '../lib/theme';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallButton } from './PWAInstallButton';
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

  const { isInAppWebView } = usePWAInstall();
  const recaptchaContainerRef = useRef<HTMLDivElement>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const isEmbeddedIframe =
    typeof window !== 'undefined' && window.self !== window.top;
  const currentHost =
    typeof window !== 'undefined' ? window.location.hostname : '';
  const currentHref =
    typeof window !== 'undefined' ? window.location.href : '/';

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then((res) => {
        if (!active) return;
        if (res?.user) {
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(mapAuthError(err));
        setIsLoading(false);
      });
    return () => {
      active = false;
      if (recaptchaVerifierRef.current) {
        recaptchaVerifierRef.current.clear();
        recaptchaVerifierRef.current = null;
      }
    };
  }, []);

  const mapAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    const msg = err instanceof Error ? err.message : '';
    if (
      code === 'auth/disallowed-useragent' ||
      msg.toLowerCase().includes('disallowed_useragent')
    ) {
      return 'Google Sign-In cannot run inside WhatsApp/in-app mini-browsers. Tap ⋮ (top-right) -> Open in Chrome / Vivo Browser, or use Phone OTP below.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `Domain "${currentHost || 'this URL'}" is not allowlisted in Firebase Auth. Add "${currentHost}" in Firebase Console -> Authentication -> Settings -> Authorized domains, or open your main app URL.`;
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Sign-in popup was closed before completing.';
    }
    if (code === 'auth/popup-blocked') {
      return isEmbeddedIframe
        ? 'Preview iframe blocked the Google popup. Tap "Open in New Chrome Tab" below to sign in cleanly.'
        : 'Popup was blocked by your mobile browser. Allow popups or tap Try Google Redirect Sign-In below.';
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      return isEmbeddedIframe
        ? 'Google Sign-In cannot open inside this embedded frame. Tap "Open in New Chrome Tab" below.'
        : 'Browser requires redirect sign-in. Tap Try Google Redirect Sign-In below or open in Chrome.';
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'An account already exists with this email using a different sign-in method.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while connecting to Firebase Auth. Check your internet and retry.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Phone authentication is not enabled yet in your Firebase Console (Authentication -> Sign-in method -> Phone).';
    }
    if (code === 'auth/billing-not-enabled') {
      return 'Firebase Phone Auth SMS requires Blaze billing enabled in the Firebase Console.';
    }
    if (code === 'auth/invalid-verification-code') {
      return 'Incorrect OTP code. Please verify the SMS code and try again.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many verification attempts. Please wait a moment before retrying.';
    }
    return msg || 'Authentication failed.';
  };

  const handleGoogleSignIn = async (useRedirect = false) => {
    setError('');
    setIsLoading(true);
    try {
      if (useRedirect && !isEmbeddedIframe) {
        await signInWithRedirect(auth, googleProvider);
      } else {
        await signInWithPopup(auth, googleProvider);
        setIsLoading(false);
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (
        !useRedirect &&
        !isEmbeddedIframe &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setError(mapAuthError(redirectErr));
          setIsLoading(false);
          return;
        }
      }
      setError(mapAuthError(err));
      setIsLoading(false);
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
      if (!recaptchaVerifierRef.current && recaptchaContainerRef.current) {
        recaptchaVerifierRef.current = new RecaptchaVerifier(
          auth,
          recaptchaContainerRef.current,
          { size: 'invisible' }
        );
      }
      if (!recaptchaVerifierRef.current) {
        throw new Error('reCAPTCHA verifier failed to initialize.');
      }

      const fullNumber = `+91${cleaned}`;
      const result = await signInWithPhoneNumber(
        auth,
        fullNumber,
        recaptchaVerifierRef.current
      );
      setConfirmationResult(result);
      setMode('otp');
    } catch (err) {
      setError(mapAuthError(err));
      if (recaptchaVerifierRef.current) {
        recaptchaVerifierRef.current.clear();
        recaptchaVerifierRef.current = null;
      }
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
    } catch (err) {
      setError(mapAuthError(err));
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-white dark:bg-[#212121] text-[#0d0d0d] dark:text-[#ececec] flex flex-col justify-between px-6 py-8 sm:py-12 transition-colors">
      <div ref={recaptchaContainerRef} />

      {/* Top minimal brand mark & theme toggle */}
      <div className="max-w-md w-full mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#f4f4f4] dark:bg-[#2f2f2f] border border-black/[0.08] dark:border-white/10 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-[#0d0d0d] dark:text-white" />
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-[#0d0d0d] dark:text-[#ececec]">
            AI Memory Pass
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#f4f4f4] dark:bg-[#2f2f2f] border border-black/[0.08] dark:border-white/10 text-xs font-medium text-[#0d0d0d] dark:text-[#ececec] hover:opacity-85 flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          {theme === 'light' ? (
            <>
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </>
          ) : (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span>Light</span>
            </>
          )}
        </button>
      </div>

      {/* Center focal prompt */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-md w-full mx-auto my-auto py-8"
      >
        {globalKillSwitch?.appShutdown && (
          <div className="mb-5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 p-3.5 text-xs text-rose-800 dark:text-rose-200 space-y-1">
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

        <h1
          className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-[#F4F5F7] leading-[1.15]"
          style={{ textWrap: 'balance' }}
        >
          Your personal memory &amp; autonomous OS agent.
        </h1>
        <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-[#9CA3AF] leading-relaxed">
          Sign in to access your explicitly saved vaults (Notes, Code, Media &amp; Auto-Hisab) with Human-in-the-Loop Android execution.
        </p>

        <div className="mt-8 space-y-3">
          {mode === 'welcome' && (
            <>
              <button
                type="button"
                onClick={() => handleGoogleSignIn(false)}
                disabled={isLoading}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] font-medium text-sm flex items-center justify-center gap-3 hover:bg-slate-800 dark:hover:bg-white active:scale-[0.99] transition-all cursor-pointer disabled:opacity-70"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                )}
                <span className="whitespace-nowrap">
                  {isLoading ? 'Connecting to Google…' : 'Continue with Google'}
                </span>
              </button>

              <p className="text-[11.5px] text-center text-[#6e6e80] dark:text-[#9b9b9b] leading-snug">
                Super-Admin (<span className="font-mono">{SUPER_ADMIN_EMAIL}</span>) &amp; users: tap <strong>Continue with Google</strong> and select your Gmail.
              </p>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('phone');
                }}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-[#14171D] border border-slate-200 dark:border-white/10 text-sm font-medium text-slate-800 dark:text-[#E5E7EB] hover:bg-slate-200/70 dark:hover:bg-[#1B1F27] transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Phone className="w-4 h-4 text-slate-500 dark:text-[#9CA3AF]" />
                <span className="whitespace-nowrap">Sign in with Phone OTP</span>
              </button>

              {isInAppWebView && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
                  <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    Opened inside an in-app browser. For best Google Login &amp; Vivo app install, tap <strong>⋮ (top-right) → Open in Chrome / Vivo Browser</strong>.
                  </span>
                </div>
              )}

              <PWAInstallButton variant="auth" />

              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-2">
                    <p className="leading-relaxed">{error}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      {isEmbeddedIframe && (
                        <a
                          href={currentHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold underline text-amber-700 dark:text-amber-300 hover:opacity-80"
                        >
                          <span>Open in New Tab</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {!isEmbeddedIframe &&
                        (error.toLowerCase().includes('redirect') ||
                          error.toLowerCase().includes('popup')) && (
                          <button
                            type="button"
                            onClick={() => handleGoogleSignIn(true)}
                            className="underline text-amber-700 dark:text-amber-300 hover:opacity-80 cursor-pointer"
                          >
                            Try Google Redirect Sign-In
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {mode === 'phone' && (
            <form
              onSubmit={handleSendOtp}
              className="space-y-3 bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/10 rounded-2xl p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                  Firebase Phone Authentication
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('welcome');
                  }}
                  className="text-xs text-slate-600 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Back
                </button>
              </div>
              <div className="flex items-center rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 focus-within:border-amber-500 dark:focus-within:border-amber-400/60 overflow-hidden">
                <span className="px-3.5 py-3 text-sm font-mono text-slate-600 dark:text-[#9CA3AF] border-r border-slate-200 dark:border-white/10 select-none">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="10-digit mobile number"
                  className="w-full bg-transparent px-3.5 py-3 text-sm font-mono text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none"
                  autoFocus
                />
              </div>
              {error && (
                <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[46px] rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-sm font-medium flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer disabled:opacity-70"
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
            <form
              onSubmit={handleVerifyOtp}
              className="space-y-3 bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/10 rounded-2xl p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                  Verify +91 {phoneInput}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setOtpInput('');
                    setMode('phone');
                  }}
                  className="text-xs text-slate-600 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white cursor-pointer"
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
                className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 px-3.5 py-3 text-sm font-mono tracking-widest text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500 dark:focus-within:border-amber-400/60"
                autoFocus
              />
              {error && (
                <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[46px] rounded-xl bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-sm font-medium flex items-center justify-center gap-2 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer disabled:opacity-70"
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
      <div className="max-w-md w-full mx-auto flex items-center justify-between text-xs text-slate-500 dark:text-[#6B7280] pt-4 border-t border-slate-200 dark:border-white/[0.06]">
        <span>Firebase Auth &amp; Cloud Sync</span>
        <span>Free ₹0 · Pro ₹299 · Ultra ₹399</span>
      </div>
    </div>
  );
};
