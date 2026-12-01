import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  QrCode,
  Smartphone,
  AlertCircle,
  Upload,
  Image as ImageIcon,
  Tag,
  Clock,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { PLAN_CATALOG } from '../lib/plans';
import {
  buildUpiPaymentUri,
  launchUpiIntent,
  UPI_APP_OPTIONS,
  type UpiAppId,
} from '../lib/androidBridge';
import {
  submitPaymentVerificationRequest,
  uploadUserPaymentScreenshot,
  validatePromoCodeForUser,
} from '../lib/firestoreService';
import type {
  PaymentSettingsConfig,
  PlanTier,
  PromoCodeEntry,
  UserProfile,
} from '../types';

export interface UpiIntentSession {
  plan: Exclude<PlanTier, 'free'>;
  amountInr: number;
  amountFormatted: string;
  modelId: string;
  upiVpa: string;
  merchantName: string;
  isPlaceholderVpa: boolean;
  transactionRef: string;
  upiUri: string;
  isRenewal?: boolean;
}

interface UpiQrPaymentPanelProps {
  session: UpiIntentSession;
  user: UserProfile;
  paymentSettings: PaymentSettingsConfig;
  onBack: () => void;
  onSubmitted: (requestId: string) => void;
}

export const UpiQrPaymentPanel: React.FC<UpiQrPaymentPanelProps> = ({
  session,
  user,
  paymentSettings,
  onBack,
  onSubmitted,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');
  const [utrInput, setUtrInput] = useState<string>('');
  const [copiedVpa, setCopiedVpa] = useState(false);
  const [selectedUpiApp, setSelectedUpiApp] = useState<UpiAppId>('chooser');
  const [upiFlowState, setUpiFlowState] = useState<
    'idle' | 'launched' | 'returned' | 'pending_in_app' | 'cancelled' | 'failed'
  >('idle');
  const [desktopIntentHint, setDesktopIntentHint] = useState(false);
  const [launchError, setLaunchError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [showOptionalProof, setShowOptionalProof] = useState(false);
  const submittedRefsRef = useRef<Set<string>>(new Set());

  const [screenshotUrl, setScreenshotUrl] = useState<string>('');
  const [screenshotStoragePath, setScreenshotStoragePath] = useState<string>('');
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const utrInputRef = useRef<HTMLInputElement>(null);

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoCodeEntry | null>(null);
  const [promoStatus, setPromoStatus] = useState<string>('');
  const [isCheckingPromo, setIsCheckingPromo] = useState(false);

  const isRenewalFlow = Boolean(session.isRenewal);
  const planSpec = PLAN_CATALOG[session.plan];
  const useCustomQr =
    paymentSettings.qrMode === 'custom' &&
    Boolean(paymentSettings.customQrUrl && paymentSettings.customQrUrl.trim());

  const finalAmountInr = appliedPromo
    ? Math.max(1, Math.round(session.amountInr * (1 - appliedPromo.discountPercent / 100)))
    : session.amountInr;
  const finalAmountFormatted = finalAmountInr.toFixed(2);
  const effectiveUpiUri = appliedPromo
    ? buildUpiPaymentUri({
        vpa: session.upiVpa,
        merchantName: session.merchantName,
        amountInr: finalAmountInr,
        transactionNote: `${planSpec.name} ${isRenewalFlow ? 'Renewal' : 'Upgrade'} (${appliedPromo.code})`,
        transactionRef: session.transactionRef,
      })
    : session.upiUri;

  useEffect(() => {
    if (useCustomQr) return;
    let active = true;
    QRCode.toDataURL(effectiveUpiUri, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0D10',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) {
          setQrDataUrl(url);
          setQrError('');
        }
      })
      .catch(() => {
        if (active) {
          setQrError('Unable to render QR code preview.');
        }
      });

    return () => {
      active = false;
    };
  }, [effectiveUpiUri, useCustomQr]);

  useEffect(() => {
    if (upiFlowState !== 'launched') return;
    const markReturned = () => {
      if (document.visibilityState === 'visible') {
        setUpiFlowState((prev) => (prev === 'launched' ? 'returned' : prev));
      }
    };
    const handleWindowFocus = () => {
      setUpiFlowState((prev) => (prev === 'launched' ? 'returned' : prev));
    };
    document.addEventListener('visibilitychange', markReturned);
    window.addEventListener('focus', handleWindowFocus);
    return () => {
      document.removeEventListener('visibilitychange', markReturned);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [upiFlowState]);

  const handleApplyPromo = async () => {
    if (isCheckingPromo) return;
    setPromoStatus('');
    if (!promoInput.trim()) return;
    setIsCheckingPromo(true);
    try {
      const result = await validatePromoCodeForUser(promoInput, session.plan);
      if (result.valid && result.promo) {
        setAppliedPromo(result.promo);
        setPromoStatus(`Applied ${result.promo.code} (${result.promo.discountPercent}% OFF)`);
      } else {
        setAppliedPromo(null);
        setPromoStatus(result.reason || 'Invalid promo code.');
      }
    } catch (err) {
      setAppliedPromo(null);
      setPromoStatus(
        err instanceof Error ? err.message : 'Unable to validate promo code right now.'
      );
    } finally {
      setIsCheckingPromo(false);
    }
  };

  const handleTriggerUpiApp = (overrideApp?: UpiAppId) => {
    setConfirmError('');
    setLaunchError('');
    const targetApp = overrideApp ?? selectedUpiApp;
    if (overrideApp) {
      setSelectedUpiApp(overrideApp);
    }
    const result = launchUpiIntent(effectiveUpiUri, targetApp);
    if (!result.launched) {
      setLaunchError(
        result.error || 'Could not open selected UPI app. Please scan the QR code or try Any UPI App.'
      );
      setUpiFlowState('failed');
      return;
    }
    setUpiFlowState('launched');
    setDesktopIntentHint(!result.isMobileDevice);
  };

  const handleCopyVpa = async () => {
    try {
      await navigator.clipboard.writeText(session.upiVpa);
      setCopiedVpa(true);
      setTimeout(() => setCopiedVpa(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleScreenshotPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setConfirmError('Please select a valid image screenshot (PNG, JPG, WebP).');
      return;
    }
    setConfirmError('');
    setUploadPct(0);
    try {
      const uploaded = await uploadUserPaymentScreenshot(user.uid, file, (pct) =>
        setUploadPct(pct)
      );
      setScreenshotUrl(uploaded.downloadUrl);
      setScreenshotStoragePath(uploaded.storagePath);
      setScreenshotName(file.name);
    } catch (err) {
      setConfirmError(
        err instanceof Error ? err.message : 'Unable to upload payment screenshot.'
      );
    } finally {
      setUploadPct(null);
    }
  };

  const handleSubmitVerification = async () => {
    if (isSubmitting || uploadPct !== null) return;
    if (submittedRefsRef.current.has(session.transactionRef)) {
      setConfirmError('यह पेमेंट रिक्वेस्ट पहले ही सबमिट हो चुकी है (Pending Verification).');
      return;
    }

    const cleanUtr = utrInput.trim();
    if (cleanUtr.length > 0 && cleanUtr.length < 4) {
      setConfirmError('यदि आप UTR दर्ज कर रहे हैं तो कम से कम 4 अक्षर/अंक लिखें, या इसे खाली छोड़ें।');
      return;
    }

    setConfirmError('');
    setIsSubmitting(true);
    try {
      const utrPayload =
        cleanUtr || (screenshotUrl ? 'SCREENSHOT_ATTACHED' : 'UPI_INTENT_PENDING');
      const reqId = await submitPaymentVerificationRequest({
        uid: user.uid,
        userEmail: user.email || user.phone || 'Verified User',
        userName: user.name,
        currentPlan: user.activePlan,
        requestedPlan: session.plan,
        amountInr: finalAmountInr,
        transactionRef: session.transactionRef,
        utrNumber: utrPayload,
        screenshotUrl: screenshotUrl || undefined,
        screenshotStoragePath: screenshotStoragePath || undefined,
        promoCode: appliedPromo?.code,
        discountPercent: appliedPromo?.discountPercent,
      });
      submittedRefsRef.current.add(session.transactionRef);
      onSubmitted(reqId);
    } catch (err) {
      setConfirmError(
        err instanceof Error
          ? err.message
          : 'पेमेंट रिक्वेस्ट सबमिट नहीं हो पाई। कृपया दोबारा प्रयास करें।'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mt-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-blue-400/15">
        <button
          type="button"
          onClick={onBack}
          disabled={isSubmitting}
          className="min-h-[40px] px-3 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Plans</span>
        </button>

        <div className="text-right">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {planSpec.name} · {isRenewalFlow ? '30-Day Renewal' : planSpec.modelDisplayName}
          </div>
          <div className="font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-slate-100">
            {appliedPromo && (
              <span className="text-xs line-through text-slate-400 mr-2">
                ₹{session.amountFormatted}
              </span>
            )}
            ₹{finalAmountFormatted}{' '}
            <span className="text-xs font-normal text-slate-500">/month</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
        {/* Left: QR Code Fallback / Desktop Scanner */}
        <div className="rounded-2xl cosmic-card cosmic-card-glow p-5 flex flex-col items-center text-center">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
            <QrCode className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            <span>{useCustomQr ? 'Scan Merchant QR' : 'Scan with any UPI App'}</span>
          </div>

          <div className="mt-3 p-3 rounded-xl bg-white border border-slate-200 shadow-xs">
            {useCustomQr ? (
              <img
                src={paymentSettings.customQrUrl}
                referrerPolicy="no-referrer"
                alt={`Merchant QR Code for ${session.merchantName}`}
                className="w-44 h-44 object-contain"
              />
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`UPI QR Code for ₹${finalAmountFormatted} to ${session.upiVpa}`}
                className="w-44 h-44 object-contain"
              />
            ) : qrError ? (
              <div className="w-44 h-44 flex items-center justify-center text-xs text-rose-600">
                {qrError}
              </div>
            ) : (
              <div className="w-44 h-44 flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
              </div>
            )}
          </div>

          <div className="mt-3 w-full space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Payee: <span className="font-medium text-slate-800 dark:text-slate-100">{session.merchantName}</span>
            </div>
            <div className="flex items-center justify-center gap-2">
              <code className="font-mono text-xs text-slate-800 dark:text-cyan-200 break-all">
                VPA: {session.upiVpa}
              </code>
              <button
                type="button"
                onClick={handleCopyVpa}
                aria-label="Copy UPI ID"
                className="min-h-[32px] px-2 py-1 rounded-lg cosmic-card text-xs text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedVpa ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right: Promo Code, Native UPI Intent & One-Tap Direct UPI Confirmation */}
        <div className="rounded-2xl cosmic-card p-5 space-y-4">
          <div className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 p-3 space-y-2">
            <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-amber-500" />
              <span>Have a Promo Code?</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={promoInput}
                disabled={Boolean(appliedPromo)}
                onChange={(e) =>
                  setPromoInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                }
                placeholder="e.g. ZEESHAN20"
                className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0b1124] border border-slate-200 dark:border-blue-400/20 font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500"
              />
              {appliedPromo ? (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedPromo(null);
                    setPromoInput('');
                    setPromoStatus('');
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-300 text-xs font-medium cursor-pointer"
                >
                  Remove
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCheckingPromo || promoInput.trim().length < 2}
                  onClick={() => void handleApplyPromo()}
                  className="min-h-[36px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isCheckingPromo ? '…' : 'Apply'}
                </button>
              )}
            </div>
            {promoStatus && (
              <p
                className={`text-[11px] ${
                  appliedPromo
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {promoStatus}
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Pay ₹{finalAmountFormatted} via Direct UPI
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              अपना UPI ऐप चुनें और {session.merchantName} ({session.upiVpa}) को ₹{finalAmountFormatted} पे करें।
            </p>

            {/* Compatible UPI App Selector */}
            <div className="flex flex-wrap gap-1.5">
              {UPI_APP_OPTIONS.map((appOpt) => {
                const active = selectedUpiApp === appOpt.id;
                return (
                  <button
                    key={appOpt.id}
                    type="button"
                    onClick={() => setSelectedUpiApp(appOpt.id)}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-600 border-emerald-500 text-white shadow-sm'
                        : 'bg-white dark:bg-[#070b18] border-slate-200 dark:border-blue-400/20 text-slate-700 dark:text-slate-200 hover:border-emerald-500/60'
                    }`}
                  >
                    {appOpt.label}
                  </button>
                );
              })}
            </div>

            <a
              href={effectiveUpiUri}
              onClick={(e) => {
                e.preventDefault();
                handleTriggerUpiApp();
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>
                Pay ₹{finalAmountFormatted} with{' '}
                {UPI_APP_OPTIONS.find((o) => o.id === selectedUpiApp)?.label || 'UPI App'}
              </span>
            </a>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                UPI PIN केवल आपके UPI ऐप में सुरक्षित रहता है। पेमेंट के बाद Admin वेरिफिकेशन से प्लान और कोटा तुरंत अपडेट होगा।
              </span>
            </p>

            {launchError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-2.5 text-xs text-rose-700 dark:text-rose-300 space-y-2">
                <div className="flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{launchError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleTriggerUpiApp('chooser')}
                  className="text-[11px] font-semibold underline cursor-pointer"
                >
                  Open System UPI App Chooser Instead
                </button>
              </div>
            )}

            {(upiFlowState === 'launched' || upiFlowState === 'returned') && !launchError && (
              <div className="rounded-xl bg-white dark:bg-[#070b18] border border-emerald-500/35 p-3 space-y-2 text-xs">
                <p className="text-emerald-700 dark:text-emerald-300 font-medium">
                  {desktopIntentHint
                    ? 'Desktop browser detected: बाईं तरफ का QR कोड GPay, PhonePe, Paytm या BHIM से स्कैन करें, फिर नीचे सबमिट दबाएं।'
                    : upiFlowState === 'returned'
                      ? 'UPI ऐप से वापस आने के बाद नीचे पेमेंट स्टेटस चुनें:'
                      : 'UPI ऐप खुल गया है। PIN डालकर पेमेंट पूरा करें और वापस आकर कन्फर्म करें:'}
                </p>
                {!desktopIntentHint && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={isSubmitting || uploadPct !== null}
                      onClick={() => void handleSubmitVerification()}
                      className="min-h-[32px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      Paid — Submit Request Now
                    </button>
                    <button
                      type="button"
                      onClick={() => setUpiFlowState('pending_in_app')}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[11px] font-semibold cursor-pointer"
                    >
                      Payment Pending
                    </button>
                    <button
                      type="button"
                      onClick={() => setUpiFlowState('cancelled')}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 text-[11px] font-medium cursor-pointer"
                    >
                      Cancelled / Failed
                    </button>
                  </div>
                )}
              </div>
            )}

            {upiFlowState === 'pending_in_app' && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/30 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  आपका पेमेंट UPI ऐप में Pending है। पेमेंट सफल होते ही नीचे &ldquo;Payment Completed — Submit Request&rdquo; बटन दबाएं।
                </span>
              </div>
            )}

            {upiFlowState === 'cancelled' && (
              <div className="rounded-xl bg-slate-100 dark:bg-white/[0.05] border border-slate-200 dark:border-white/10 p-3 text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between gap-2">
                <span>पेमेंट रद्द हुआ। कोई चार्ज नहीं कटा और प्लान नहीं बदला गया।</span>
                <button
                  type="button"
                  onClick={() => handleTriggerUpiApp()}
                  className="min-h-[30px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry UPI</span>
                </button>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200/80 dark:border-blue-400/15 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                2. Confirm UPI Payment ({isRenewalFlow ? 'Renew' : 'Upgrade'} {planSpec.name})
              </h3>
              <button
                type="button"
                onClick={() => setShowOptionalProof((v) => !v)}
                className="text-[11px] font-medium text-blue-600 dark:text-cyan-300 hover:underline cursor-pointer"
              >
                {showOptionalProof ? 'Hide UTR / Screenshot' : '+ Add UTR / Screenshot (Optional)'}
              </button>
            </div>

            {showOptionalProof && (
              <div className="space-y-2.5">
                <label className="block text-xs text-slate-600 dark:text-slate-400">
                  UPI Reference / UTR Number (Optional)
                  <input
                    ref={utrInputRef}
                    type="text"
                    value={utrInput}
                    onChange={(e) => setUtrInput(e.target.value)}
                    placeholder="Optional: e.g. 432198765432"
                    className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/20 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                  />
                </label>

                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleScreenshotPick}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadPct !== null}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-blue-400/25 bg-white dark:bg-[#070b18] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/60 flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {uploadPct !== null ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-500" />
                        <span>Uploading Screenshot ({uploadPct}%)…</span>
                      </>
                    ) : screenshotUrl ? (
                      <>
                        <ImageIcon className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="truncate">Attached: {screenshotName || 'Payment Proof'}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        <span>Attach Payment Screenshot (Optional)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {confirmError && (
              <div className="text-xs text-rose-600 dark:text-rose-400 flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{confirmError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSubmitVerification()}
              disabled={isSubmitting || uploadPct !== null}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:opacity-95 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 shadow-sm"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Payment Completed — Submit Request</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Ref: {session.transactionRef}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
