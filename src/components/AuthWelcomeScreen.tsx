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
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  KeyRound,
} from 'lucide-react';
import {
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  updateProfile,
  type ConfirmationResult,
} from 'firebase/auth';
import { auth, firebaseConfigStatus } from '../lib/firebase';
import {
  clearPendingApkNonce,
  completeApkGoogleCallback,
  consumePendingNativeApkAuthPayload,
  isCapacitorNativeApk,
  performGoogleSignIn,
  performWebViewPopupGoogleSignInFallback,
  type ApkAuthCallbackPayload,
} from '../lib/apkAuthBridge';
import { syncRegisteredUserProfileName } from '../lib/firestoreService';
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

type AuthMode =
  | 'welcome'
  | 'phone'
  | 'otp'
  | 'email_login'
  | 'email_register'
  | 'email_reset';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const EXPECTED_USER_AUTH_ERROR_CODES = new Set([
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/user-not-found',
  'auth/invalid-email',
  'auth/missing-email',
  'auth/email-already-in-use',
  'auth/weak-password',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/popup-blocked',
  'auth/popup-interrupted',
  'auth/web-storage-unsupported',
  'auth/operation-not-supported-in-this-environment',
  'auth/disallowed-useragent',
  'auth/account-exists-with-different-credential',
  'auth/invalid-verification-code',
  'auth/code-expired',
  'auth/too-many-requests',
]);

function getFirebaseErrorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: string }).code || '')
    : '';
}

function logHandledAuthDiagnostic(label: string, err: unknown): void {
  const code = getFirebaseErrorCode(err);
  if (code && EXPECTED_USER_AUTH_ERROR_CODES.has(code)) {
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  console.warn(label, { code: code || 'auth/unknown', message });
}

export const AuthWelcomeScreen: React.FC<AuthWelcomeScreenProps> = ({
  theme,
  onToggleTheme,
  globalKillSwitch,
}) => {
  const [mode, setMode] = useState<AuthMode>('welcome');
  const [isLoading, setIsLoading] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [fullNameInput, setFullNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [canShowApkPopupFallback, setCanShowApkPopupFallback] = useState(false);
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

  const switchAuthMode = (nextMode: AuthMode) => {
    clearRecaptchaVerifier();
    setError('');
    setInfoMessage('');
    setCanShowApkPopupFallback(false);
    setMode(nextMode);
  };

  useEffect(() => {
    isMountedRef.current = true;
    let active = true;

    const processApkCallback = async (payload: ApkAuthCallbackPayload) => {
      if (!active || !isMountedRef.current) return;
      setError('');
      setInfoMessage('');
      setIsLoading(true);
      try {
        const res = await completeApkGoogleCallback(payload);
        if (!active || !isMountedRef.current) return;
        if (!res.ok) {
          console.warn('[AuthWelcomeScreen] APK Google callback rejected:', {
            error: res.error,
          });
          setError(res.error || 'Google Sign-In inside Chrome did not complete.');
          setAwaitingApkBrowserAuth(false);
          setIsLoading(false);
        } else {
          setAwaitingApkBrowserAuth(false);
          setIsLoading(false);
        }
      } catch (err) {
        if (!active || !isMountedRef.current) return;
        logHandledAuthDiagnostic('[AuthWelcomeScreen] APK Google signInWithCredential:', err);
        setError(mapAuthError(err, 'welcome'));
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
        }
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

  const mapAuthError = (err: unknown, activeMode: AuthMode = mode): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    const msg = err instanceof Error ? err.message : '';
    const lowerMsg = msg.toLowerCase();
    const nativeApk = isCapacitorNativeApk();
    const isEmailMode =
      activeMode === 'email_login' ||
      activeMode === 'email_register' ||
      activeMode === 'email_reset';

    if (
      code === 'auth/invalid-api-key' ||
      code === 'auth/api-key-not-valid.-please-pass-a-valid-api-key.'
    ) {
      return 'Firebase API Key configuration is invalid. Verify firebase-applet-config.json matches practical-starlight-s7cdj.';
    }
    if (
      code === 'auth/disallowed-useragent' ||
      lowerMsg.includes('disallowed_useragent')
    ) {
      return nativeApk
        ? 'Google blocks embedded Android WebView sign-in for this environment. Tap "Continue with Google" for Chrome sign-in, or use Email / Phone Login below.'
        : 'Google Sign-In cannot run inside WhatsApp/in-app mini-browsers. Tap ⋮ (top-right) -> Open in Chrome / Vivo Browser, or use Email / Phone Login below.';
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
    if (code === 'auth/web-storage-unsupported') {
      return isEmbeddedIframe
        ? 'Browser storage for Google Sign-In is restricted inside this embedded preview frame. Tap "Open in New Tab" below to sign in cleanly, or use Email Sign-In.'
        : 'Browser storage or cookies required for Google Sign-In are disabled. Enable site cookies/storage or use Email Sign-In below.';
    }
    if (
      code === 'auth/popup-interrupted' ||
      code === 'auth/internal-error' ||
      lowerMsg.includes('pending promise was never set')
    ) {
      return isEmbeddedIframe
        ? 'Google Sign-In popup was interrupted inside this preview frame. Tap "Open in New Tab" below or try "Continue with Google" again.'
        : 'Google Sign-In was interrupted before completing. Please tap "Continue with Google" to try again.';
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      return isEmbeddedIframe
        ? 'Google Sign-In popup cannot open inside this embedded frame. Tap "Open in New Tab" below.'
        : 'This browser environment blocked Google Sign-In popups. Open the app in Chrome or use Email / Phone Login below.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'An account with this email already exists. Switch to Email Sign-In or reset your password.';
    }
    if (code === 'auth/invalid-email' || code === 'auth/missing-email') {
      return 'Please enter a valid email address (for example, name@example.com).';
    }
    if (code === 'auth/weak-password') {
      return 'Password is too weak. Use at least 6 characters with letters and numbers.';
    }
    if (code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Incorrect email or password. Please check your details or use Forgot Password.';
    }
    if (code === 'auth/user-disabled') {
      return 'This account has been disabled in Firebase Auth. Contact support or Super Admin.';
    }
    if (code === 'auth/invalid-credential') {
      return isEmailMode
        ? 'Incorrect email or password. If you have not created an Email/Password account yet (or previously signed in with Google), tap Create New Account or Continue with Google below.'
        : msg ||
            'Google Sign-In credential could not be verified. Please tap Continue with Google again or check that this APK SHA-1 fingerprint is added in Firebase Console.';
    }
    if (
      code === 'native/credential-unavailable' ||
      code === 'bridge/apk-bridge-unavailable'
    ) {
      return (
        msg ||
        'Native Google account picker and external Chrome bridge were unavailable. Ensure this APK SHA-1 fingerprint is registered in Firebase Console (practical-starlight-s7cdj) or try the fallback options below.'
      );
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'An account already exists with this email using a different sign-in method (such as Google). Please sign in with that provider.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while connecting to Firebase Auth. Check your internet connection and retry.';
    }
    if (code === 'auth/operation-not-allowed') {
      return isEmailMode
        ? 'Email/Password sign-in is disabled in Firebase Console (project practical-starlight-s7cdj -> Authentication -> Sign-in method -> Email/Password). Enable it in Console or use Continue with Google.'
        : 'Phone SMS sign-in is disabled on this Firebase project (or restricted on Starter Tier). Please use Continue with Google or Email Sign-In instead.';
    }
    if (code === 'auth/billing-not-enabled') {
      return 'Phone SMS OTP requires Firebase Blaze billing (unavailable on Starter Tier). Please sign in using Continue with Google or Email instead.';
    }
    if (
      code === 'auth/captcha-check-failed' ||
      code === 'auth/invalid-app-credential' ||
      code === 'auth/missing-client-identifier' ||
      code === 'auth/app-not-authorized'
    ) {
      return 'Verification (reCAPTCHA / App Credential) is blocked in this build or on Starter Tier. Please use Continue with Google or Email Sign-In instead.';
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
      return 'Too many attempts detected by Firebase Auth. Please wait a minute or sign in with Google instead.';
    }
    if (lowerMsg.includes('recaptcha has already been rendered')) {
      return 'Verification widget reset—please tap Send SMS OTP once more, or sign in with Google.';
    }
    if (lowerMsg.includes('password_login_disabled')) {
      return 'Email/Password login is currently disabled in Firebase Console (practical-starlight-s7cdj). Enable Email/Password in Firebase Auth -> Sign-in method, or use Continue with Google.';
    }
    return msg || 'Authentication failed.';
  };

  const handleGoogleSignIn = async () => {
    if (isLoading) return;
    if (!firebaseConfigStatus.valid) {
      setError(
        `Firebase configuration is incomplete (${firebaseConfigStatus.missingFields.join(', ')}). Check firebase-applet-config.json.`
      );
      return;
    }
    const attemptId = ++googleAttemptSeqRef.current;
    setError('');
    setInfoMessage('');
    setCanShowApkPopupFallback(false);
    setAwaitingApkBrowserAuth(false);
    setIsLoading(true);

    try {
      const result = await performGoogleSignIn();
      if (!isMountedRef.current || googleAttemptSeqRef.current !== attemptId) {
        return;
      }
      if (result.outcome === 'awaiting_browser_callback') {
        setAwaitingApkBrowserAuth(true);
        return;
      }
      setAwaitingApkBrowserAuth(false);
    } catch (err) {
      if (!isMountedRef.current || googleAttemptSeqRef.current !== attemptId) {
        return;
      }
      const code = getFirebaseErrorCode(err) || 'auth/unknown';
      logHandledAuthDiagnostic('[AuthWelcomeScreen] Google Sign-In:', err);

      setAwaitingApkBrowserAuth(false);
      setCanShowApkPopupFallback(
        isNativeApk &&
          (code === 'bridge/apk-bridge-unavailable' || code === 'native/credential-unavailable')
      );
      setError(mapAuthError(err, 'welcome'));
    } finally {
      if (isMountedRef.current && googleAttemptSeqRef.current === attemptId) {
        setIsLoading(false);
      }
    }
  };

  const handleApkPopupFallback = async () => {
    if (isLoading) return;
    const attemptId = ++googleAttemptSeqRef.current;
    setError('');
    setInfoMessage('');
    setIsLoading(true);
    try {
      await performWebViewPopupGoogleSignInFallback();
      if (isMountedRef.current && googleAttemptSeqRef.current === attemptId) {
        setCanShowApkPopupFallback(false);
      }
    } catch (err) {
      if (isMountedRef.current && googleAttemptSeqRef.current === attemptId) {
        setError(mapAuthError(err, 'welcome'));
      }
    } finally {
      if (isMountedRef.current && googleAttemptSeqRef.current === attemptId) {
        setIsLoading(false);
      }
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim();
    if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (!passwordInput) {
      setError('Enter your password to sign in.');
      return;
    }

    setError('');
    setInfoMessage('');
    setIsLoading(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, passwordInput);
    } catch (err) {
      logHandledAuthDiagnostic('[AuthWelcomeScreen] Email login:', err);
      if (isMountedRef.current) {
        setError(mapAuthError(err, 'email_login'));
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullNameInput.trim();
    const cleanEmail = emailInput.trim();
    if (cleanName.length < 2) {
      setError('Enter your full name (at least 2 characters).');
      return;
    }
    if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (passwordInput.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setError('Passwords do not match. Please re-enter carefully.');
      return;
    }

    setError('');
    setInfoMessage('');
    setIsLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, passwordInput);
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => undefined);
      await syncRegisteredUserProfileName(cred.user.uid, cleanName, cred.user.email).catch(
        () => undefined
      );
      void sendEmailVerification(cred.user).catch(() => undefined);
    } catch (err) {
      logHandledAuthDiagnostic('[AuthWelcomeScreen] Email registration:', err);
      if (isMountedRef.current) {
        setError(mapAuthError(err, 'email_register'));
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim();
    if (!EMAIL_FORMAT_REGEX.test(cleanEmail)) {
      setError('Enter a valid email address to receive a password reset link.');
      return;
    }

    setError('');
    setInfoMessage('');
    setIsLoading(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      if (isMountedRef.current) {
        setInfoMessage(
          `If an Email/Password account exists for ${cleanEmail}, Firebase has sent a password reset link. Check your inbox and spam folder.`
        );
      }
    } catch (err) {
      logHandledAuthDiagnostic('[AuthWelcomeScreen] Password reset:', err);
      if (isMountedRef.current) {
        setError(mapAuthError(err, 'email_reset'));
      }
    } finally {
      if (isMountedRef.current) {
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
    setInfoMessage('');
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
      logHandledAuthDiagnostic('[AuthWelcomeScreen] Phone signInWithPhoneNumber:', err);
      clearRecaptchaVerifier();
      setError(mapAuthError(err, 'phone'));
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
    setInfoMessage('');
    setIsLoading(true);
    try {
      await confirmationResult.confirm(code);
      clearRecaptchaVerifier();
    } catch (err) {
      logHandledAuthDiagnostic('[AuthWelcomeScreen] Phone OTP verification:', err);
      if (isMountedRef.current) {
        setError(mapAuthError(err, 'otp'));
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
            <span className="text-[11px] text-blue-600 dark:text-cyan-400 font-medium block leading-tight">
              Personal AI &amp; Cloud Memory
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          className="min-h-[44px] px-3.5 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/40 flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
        >
          {theme === 'light' ? (
            <>
              <Moon className="w-3.5 h-3.5 text-blue-600" />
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

      {/* Center hero + luminous cosmic auth card */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-xl w-full mx-auto my-auto py-6 space-y-5"
      >
        {!firebaseConfigStatus.valid && (
          <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/45 border border-rose-300 dark:border-rose-500/40 p-4 text-xs text-rose-800 dark:text-rose-200 space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>Firebase Configuration Incomplete</span>
            </p>
            <p className="leading-relaxed">
              Missing fields: {firebaseConfigStatus.missingFields.join(', ')}. Verify firebase-applet-config.json for project practical-starlight-s7cdj.
            </p>
          </div>
        )}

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
        <div className="text-center space-y-2.5">
          <div className="flex justify-center">
            <RobotMascot variant="hero" />
          </div>
          <p className="text-xs font-medium text-blue-600 dark:text-cyan-400 tracking-tight">
            Hinglish Voice AI · Encrypted Cloud Memory
          </p>
          <h1
            className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.15]"
            style={{ textWrap: 'balance' }}
          >
            Your personal AI, Hisab &amp; notes memory.
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
            Chat in Hinglish, Hindi, or English, log daily Auto-Hisab expenses, save private notes &amp; code snippets, and set spoken voice alarms.
          </p>
        </div>

        {/* 3 Compact Capability Cards */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-xl cosmic-card p-3 text-center space-y-1">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400 mx-auto" />
            <p className="text-[11px] font-semibold text-slate-900 dark:text-white">Hinglish Voice AI</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              Chat &amp; 12 natural voices
            </p>
          </div>
          <div className="rounded-xl cosmic-card p-3 text-center space-y-1">
            <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <p className="text-[11px] font-semibold text-slate-900 dark:text-white">Auto-Hisab &amp; Notes</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              ₹ ledger &amp; code vault
            </p>
          </div>
          <div className="rounded-xl cosmic-card p-3 text-center space-y-1">
            <ShieldCheck className="w-4 h-4 text-amber-500 mx-auto" />
            <p className="text-[11px] font-semibold text-slate-900 dark:text-white">Voice Alarms</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              Daily spoken reminders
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => switchAuthMode('phone')}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100/80 dark:bg-[#0b1228] border border-slate-200 dark:border-blue-400/20 text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-cyan-400/50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Phone className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  <span className="whitespace-nowrap">Phone OTP</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchAuthMode('email_login')}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100/80 dark:bg-[#0b1228] border border-slate-200 dark:border-blue-400/20 text-sm font-medium text-slate-800 dark:text-slate-100 hover:border-cyan-400/50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Mail className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  <span className="whitespace-nowrap">Email &amp; Password</span>
                </button>
              </div>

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
                    {canShowApkPopupFallback && (
                      <button
                        type="button"
                        onClick={() => void handleApkPopupFallback()}
                        disabled={isLoading}
                        className="inline-flex items-center gap-1.5 font-semibold underline text-cyan-700 dark:text-cyan-300 hover:opacity-80 cursor-pointer disabled:opacity-60"
                      >
                        <span>Use In-App Google Sign-In Fallback</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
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

          {mode === 'email_login' && (
            <form onSubmit={handleEmailLogin} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Sign in with Email
                </span>
                <button
                  type="button"
                  onClick={() => switchAuthMode('welcome')}
                  className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Back
                </button>
              </div>
              <input
                type="email"
                autoComplete="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Email address"
                className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                autoFocus
              />
              <div className="relative flex items-center rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 focus-within:border-cyan-400 overflow-hidden">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Password"
                  className="w-full bg-transparent px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="px-3 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => switchAuthMode('email_register')}
                  className="font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Create new account
                </button>
                <button
                  type="button"
                  onClick={() => switchAuthMode('email_reset')}
                  className="font-medium text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
                  <p className="leading-relaxed">{error}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <button
                      type="button"
                      onClick={() => switchAuthMode('email_register')}
                      className="inline-flex items-center gap-1 font-semibold underline text-rose-800 dark:text-rose-100 hover:opacity-80 cursor-pointer"
                    >
                      <span>Create new account</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchAuthMode('email_reset')}
                      className="inline-flex items-center gap-1 font-semibold underline text-slate-700 dark:text-slate-200 hover:opacity-80 cursor-pointer"
                    >
                      <span>Reset password</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        switchAuthMode('welcome');
                        void handleGoogleSignIn();
                      }}
                      className="inline-flex items-center gap-1.5 font-semibold underline text-cyan-700 dark:text-cyan-300 hover:opacity-80 cursor-pointer"
                    >
                      <span>Continue with Google instead</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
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
                    <span>Sign In</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {mode === 'email_register' && (
            <form onSubmit={handleEmailRegister} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Create Account
                </span>
                <button
                  type="button"
                  onClick={() => switchAuthMode('email_login')}
                  className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Already have an account? Sign In
                </button>
              </div>
              <input
                type="text"
                autoComplete="name"
                value={fullNameInput}
                onChange={(e) => setFullNameInput(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                autoFocus
              />
              <input
                type="email"
                autoComplete="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Email address"
                className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <div className="relative flex items-center rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 focus-within:border-cyan-400 overflow-hidden">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Password (min 6 characters)"
                  className="w-full bg-transparent px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="px-3 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPasswordInput}
                onChange={(e) => setConfirmPasswordInput(e.target.value)}
                placeholder="Confirm password"
                className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-400"
              />

              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
                  <p className="leading-relaxed">{error}</p>
                  <button
                    type="button"
                    onClick={() => {
                      switchAuthMode('welcome');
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
                    <span>Create Account</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {mode === 'email_reset' && (
            <form onSubmit={handlePasswordReset} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-cyan-500" />
                  <span>Reset Password</span>
                </span>
                <button
                  type="button"
                  onClick={() => switchAuthMode('email_login')}
                  className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
              <input
                type="email"
                autoComplete="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Registered email address"
                className="w-full rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/25 px-3.5 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                autoFocus
              />
              {infoMessage && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/35 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  <p className="leading-relaxed">{infoMessage}</p>
                </div>
              )}
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/35 p-3 text-xs text-rose-700 dark:text-rose-200 space-y-2">
                  <p className="leading-relaxed">{error}</p>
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
                    <span>Send Reset Link</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {mode === 'phone' && (
            <form onSubmit={handleSendOtp} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Firebase Phone Authentication
                </span>
                <button
                  type="button"
                  onClick={() => switchAuthMode('welcome')}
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
                      switchAuthMode('welcome');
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
                    setConfirmationResult(null);
                    setOtpInput('');
                    switchAuthMode('phone');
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
                      setConfirmationResult(null);
                      switchAuthMode('welcome');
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
