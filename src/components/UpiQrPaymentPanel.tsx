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
} from 'lucide-react';
import { PLAN_CATALOG } from '../lib/plans';
import { buildUpiPaymentUri, launchUpiIntent } from '../lib/androidBridge';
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
  const [intentLaunched, setIntentLaunched] = useState(false);
  const [desktopIntentHint, setDesktopIntentHint] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  const [screenshotUrl, setScreenshotUrl] = useState<string>('');
  const [screenshotStoragePath, setScreenshotStoragePath] = useState<string>('');
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoCodeEntry | null>(null);
  const [promoStatus, setPromoStatus] = useState<string>('');
  const [isCheckingPromo, setIsCheckingPromo] = useState(false);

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
        transactionNote: `${planSpec.name} (${appliedPromo.code})`,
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

  const handleApplyPromo = async () => {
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
    } finally {
      setIsCheckingPromo(false);
    }
  };

  const handleTriggerUpiApp = () => {
    setConfirmError('');
    const result = launchUpiIntent(effectiveUpiUri);
    setIntentLaunched(result.launched);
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
    const cleanUtr = utrInput.trim();
    if (cleanUtr.length < 6 && !screenshotUrl) {
      setConfirmError(
        'Enter your UPI Reference / UTR number (minimum 6 characters) or upload your payment screenshot.'
      );
      return;
    }

    setConfirmError('');
    setIsSubmitting(true);
    try {
      const reqId = await submitPaymentVerificationRequest({
        uid: user.uid,
        userEmail: user.email || user.phone || 'Verified User',
        userName: user.name,
        currentPlan: user.activePlan,
        requestedPlan: session.plan,
        amountInr: finalAmountInr,
        transactionRef: session.transactionRef,
        utrNumber: cleanUtr || 'SCREENSHOT_ATTACHED',
        screenshotUrl: screenshotUrl || undefined,
        screenshotStoragePath: screenshotStoragePath || undefined,
        promoCode: appliedPromo?.code,
        discountPercent: appliedPromo?.discountPercent,
      });
      onSubmitted(reqId);
    } catch (err) {
      setConfirmError(
        err instanceof Error ? err.message : 'Payment submission failed.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mt-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-white/[0.08]">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Plans</span>
        </button>

        <div className="text-right">
          <div className="text-xs text-slate-500 dark:text-[#9CA3AF]">
            {planSpec.name} · {planSpec.modelDisplayName}
          </div>
          <div className="font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-[#F4F5F7]">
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
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#13161B] p-5 flex flex-col items-center text-center">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-[#D1D5DB]">
            <QrCode className="w-4 h-4 text-amber-600 dark:text-amber-400" />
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
                alt={`UPI QR Code for ₹${session.amountFormatted} to ${session.upiVpa}`}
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
            <div className="text-xs text-slate-500 dark:text-[#9CA3AF]">
              Payee: <span className="font-medium text-slate-800 dark:text-[#F4F5F7]">{session.merchantName}</span>
            </div>
            <div className="flex items-center justify-center gap-2">
              <code className="font-mono text-xs text-slate-800 dark:text-[#E5E7EB] break-all">
                VPA: {session.upiVpa}
              </code>
              <button
                type="button"
                onClick={handleCopyVpa}
                aria-label="Copy UPI ID"
                className="min-h-[32px] px-2 py-1 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0D10] text-xs text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copiedVpa ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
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

        {/* Right: Promo Code, Native UPI Intent & UTR Verification Submission */}
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#13161B] p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0D10] p-3 space-y-2">
            <label className="text-[11px] font-medium text-slate-600 dark:text-[#9CA3AF] flex items-center gap-1.5">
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
                className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/10 font-mono text-xs text-slate-900 dark:text-[#F4F5F7] focus:outline-none"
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

          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-[#F4F5F7]">
              1. Pay ₹{finalAmountFormatted} via PhonePe / GPay / Paytm
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-[#9CA3AF] leading-relaxed">
              Tap below to open your UPI app with ₹{finalAmountFormatted} pre-filled for {session.merchantName}.
            </p>
            <a
              href={effectiveUpiUri}
              onClick={(e) => {
                e.preventDefault();
                handleTriggerUpiApp();
              }}
              className="mt-3 w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>Pay ₹{finalAmountFormatted} via UPI App</span>
            </a>

            {intentLaunched && (
              <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">
                {desktopIntentHint
                  ? 'On desktop, scan the QR code on the left with PhonePe, GPay, or Paytm.'
                  : 'UPI app opened. Complete payment and submit your UTR below.'}
              </p>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-white/[0.08] space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-[#F4F5F7]">
              2. Submit UTR / Proof to Activate {planSpec.name}
            </h3>

            <label className="block text-xs text-slate-600 dark:text-[#9CA3AF]">
              UPI Reference / UTR Number
              <input
                type="text"
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                placeholder="e.g. 432198765432"
                className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-[#F4F5F7] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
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
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-white/15 bg-white dark:bg-[#0B0D10] text-xs font-medium text-slate-700 dark:text-[#D1D5DB] hover:border-amber-500 dark:hover:border-amber-400/50 flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {uploadPct !== null ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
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

            {confirmError && (
              <div className="text-xs text-rose-600 dark:text-rose-400 flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{confirmError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleSubmitVerification}
              disabled={isSubmitting || uploadPct !== null}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-slate-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Submit Payment for Verification</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] font-mono">
              Ref: {session.transactionRef}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
