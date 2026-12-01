import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Crown,
  X,
  Loader2,
  AlertCircle,
  QrCode,
  Clock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Calendar,
  Gauge,
  History,
} from 'lucide-react';
import {
  PERMANENT_PAID_MONTHLY_QUOTAS,
  PERMANENT_PLAN_PRICES_INR,
  PLAN_CATALOG,
} from '../lib/plans';
import { fetchWithFirebaseAuth, safeParseJsonResponse } from '../lib/apiClient';
import { buildUpiPaymentUri } from '../lib/androidBridge';
import { UpiQrPaymentPanel, type UpiIntentSession } from './UpiQrPaymentPanel';
import type {
  PaymentSettingsConfig,
  PaymentVerificationRequest,
  PlanTier,
  PricingSettingsConfig,
  QuotaSettingsConfig,
  SubscriptionHistoryEntry,
  SubscriptionUsageSnapshot,
  UserProfile,
} from '../types';

interface PricingModalProps {
  isOpen: boolean;
  displayMode?: 'modal' | 'screen';
  user: UserProfile;
  paymentSettings: PaymentSettingsConfig;
  pricingSettings?: PricingSettingsConfig;
  quotaSettings?: QuotaSettingsConfig;
  subscriptionSnapshot?: SubscriptionUsageSnapshot | null;
  subscriptionHistory?: SubscriptionHistoryEntry[];
  userPaymentRequests: PaymentVerificationRequest[];
  onRefreshSubscription?: () => Promise<void> | void;
  onPlanUpdated: (
    plan: PlanTier,
    orderId: string,
    paymentId: string,
    status: 'verified' | 'downgraded'
  ) => Promise<void>;
  onClose: () => void;
}

const ORDERED_PLANS: PlanTier[] = ['free', 'pro', 'ultra'];

function formatDateShort(ms?: number | null): string {
  if (!ms || ms <= 0) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));
}

function formatDateTimeShort(ms?: number | null): string {
  if (!ms || ms <= 0) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export const PricingModal: React.FC<PricingModalProps> = ({
  isOpen,
  displayMode = 'modal',
  user,
  paymentSettings,
  pricingSettings,
  quotaSettings,
  subscriptionSnapshot,
  subscriptionHistory = [],
  userPaymentRequests,
  onRefreshSubscription,
  onPlanUpdated,
  onClose,
}) => {
  const [processingPlan, setProcessingPlan] = useState<PlanTier | null>(null);
  const [activeUpiSession, setActiveUpiSession] = useState<UpiIntentSession | null>(null);
  const [submittedNotice, setSubmittedNotice] = useState(false);
  const [error, setError] = useState('');
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setActiveUpiSession(null);
      setProcessingPlan(null);
      setSubmittedNotice(false);
      setError('');
    }
  }, [isOpen]);

  const effectivePlan: PlanTier = subscriptionSnapshot?.activePlan ?? user.activePlan;
  const effectiveStatus =
    subscriptionSnapshot?.subscriptionStatus ?? user.subscriptionStatus ?? 'active';
  const effectiveExpiresAt =
    subscriptionSnapshot?.subscriptionExpiresAt ?? user.subscriptionExpiresAt ?? 0;

  const getPermanentPriceInr = (tierId: PlanTier): number => {
    if (tierId === 'pro') return PERMANENT_PLAN_PRICES_INR.pro;
    if (tierId === 'ultra') return PERMANENT_PLAN_PRICES_INR.ultra;
    return PERMANENT_PLAN_PRICES_INR.free;
  };

  const getLiveSubtitle = (tierId: PlanTier): string => {
    if (tierId === 'pro' && pricingSettings?.proSubtitle) {
      return pricingSettings.proSubtitle;
    }
    if (tierId === 'ultra' && pricingSettings?.ultraSubtitle) {
      return pricingSettings.ultraSubtitle;
    }
    return PLAN_CATALOG[tierId].subtitle;
  };

  const getLivePriceLabel = (tierId: PlanTier): string =>
    `₹${getPermanentPriceInr(tierId).toLocaleString('en-IN')}`;

  const safePaymentRequests = Array.isArray(userPaymentRequests) ? userPaymentRequests : [];
  const safeSubscriptionHistory = Array.isArray(subscriptionHistory) ? subscriptionHistory : [];
  const latestRequest = safePaymentRequests[0] ?? null;
  const pendingRequestForPlan = (targetPlan: Exclude<PlanTier, 'free'>) =>
    safePaymentRequests.find(
      (r) => r.status === 'pending' && r.requestedPlan === targetPlan
    ) ?? null;

  const buildFallbackUpiSession = (
    targetPlan: Exclude<PlanTier, 'free'>,
    isRenewal: boolean
  ): UpiIntentSession | null => {
    const cleanVpa = (paymentSettings.upiVpa || '').trim();
    if (!cleanVpa || cleanVpa.length < 3 || cleanVpa.includes('YOUR_UPI_ID')) {
      return null;
    }
    const cleanMerchant = (paymentSettings.merchantName || 'AI Memory Pass').trim();
    const amountInr = getPermanentPriceInr(targetPlan);
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const transactionRef = `AMP_UPI_${targetPlan.toUpperCase()}_${Date.now()}_${suffix}`;
    const planLabel = targetPlan === 'ultra' ? 'Ultra Pro' : 'Pro';
    const upiUri = buildUpiPaymentUri({
      vpa: cleanVpa,
      merchantName: cleanMerchant,
      amountInr,
      transactionNote: `${planLabel} ${isRenewal ? 'Renewal' : 'Subscription'}`,
      transactionRef,
    });
    return {
      plan: targetPlan,
      amountInr,
      amountFormatted: amountInr.toFixed(2),
      modelId: PLAN_CATALOG[targetPlan].modelId,
      upiVpa: cleanVpa,
      merchantName: cleanMerchant,
      isPlaceholderVpa: false,
      transactionRef,
      upiUri,
      isRenewal,
    };
  };

  const startPaidCheckout = async (
    targetPlan: Exclude<PlanTier, 'free'>,
    isRenewal: boolean
  ) => {
    if (processingPlan) return;
    setError('');
    setSubmittedNotice(false);
    setProcessingPlan(targetPlan);

    try {
      if (!paymentSettings.paymentsEnabled) {
        throw new Error(
          'Payments are temporarily paused by the administrator. Free plan remains available.'
        );
      }

      const existingPending = pendingRequestForPlan(targetPlan);
      if (existingPending) {
        throw new Error(
          `${PLAN_CATALOG[targetPlan].name} के लिए आपकी एक UPI रिक्वेस्ट (Ref: ${existingPending.transactionRef}) पहले से Pending Verification में है। Admin वेरिफाई होते ही प्लान और कोटा अपने आप अपडेट हो जाएगा।`
        );
      }

      let serverResult: Awaited<ReturnType<typeof safeParseJsonResponse<UpiIntentSession>>> | null =
        null;
      try {
        const res = await fetchWithFirebaseAuth('/api/payments/upi-intent', {
          method: 'POST',
          body: JSON.stringify({
            plan: targetPlan,
            isRenewal,
          }),
        });
        serverResult = await safeParseJsonResponse<UpiIntentSession>(
          res,
          '/api/payments/upi-intent'
        );
      } catch (networkErr) {
        console.warn('[DirectUPI] Network error reaching /api/payments/upi-intent:', networkErr);
        const fallbackSession = buildFallbackUpiSession(targetPlan, isRenewal);
        if (fallbackSession) {
          setActiveUpiSession(fallbackSession);
          return;
        }
        throw new Error(
          'Network error reaching payment server. Please check your internet connection and retry.'
        );
      }

      if (serverResult.ok && serverResult.data?.upiUri) {
        setActiveUpiSession({
          ...serverResult.data,
          isRenewal,
        });
        return;
      }

      // If backend returned an explicit authorization/policy/validation error JSON, surface it
      if (
        serverResult.data &&
        !serverResult.isEmpty &&
        !serverResult.isHtml &&
        (serverResult.status === 400 ||
          serverResult.status === 401 ||
          serverResult.status === 403)
      ) {
        throw new Error(serverResult.errorMessage || 'Unable to start UPI payment.');
      }

      // Empty HTTP response, HTML proxy page, or transient 5xx: fall back safely to Firestore paymentSettings
      const fallbackSession = buildFallbackUpiSession(targetPlan, isRenewal);
      if (fallbackSession) {
        console.warn(
          '[DirectUPI] Falling back to Firestore paymentSettings after backend response issue:',
          serverResult.errorMessage
        );
        setActiveUpiSession(fallbackSession);
        return;
      }

      throw new Error(
        serverResult.errorMessage || 'Unable to generate Direct UPI link. Please try again.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start checkout.');
    } finally {
      setProcessingPlan(null);
    }
  };

  const handlePlanButtonClick = async (targetPlan: PlanTier) => {
    if (processingPlan) return;

    // Renew current paid tier (+30 days)
    if (targetPlan !== 'free' && targetPlan === effectivePlan) {
      await startPaidCheckout(targetPlan, true);
      return;
    }

    if (targetPlan === effectivePlan) return;

    setError('');
    setSubmittedNotice(false);

    // Downgrade to permanent Free plan activates immediately
    if (targetPlan === 'free') {
      setProcessingPlan('free');
      try {
        await onPlanUpdated(
          'free',
          `switch_${Date.now()}`,
          'free_tier',
          'downgraded'
        );
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to switch to Free plan.');
      } finally {
        setProcessingPlan(null);
      }
      return;
    }

    // Paid upgrade (Free -> Pro, Free -> Ultra Pro, or Pro -> Ultra Pro)
    await startPaidCheckout(targetPlan, false);
  };

  const getButtonLabel = (tierId: PlanTier) => {
    if (tierId === 'free') {
      return effectivePlan === 'free' ? 'Current Plan (Always Free)' : 'Switch to Free Plan';
    }
    if (tierId === effectivePlan) {
      return `Renew ${PLAN_CATALOG[tierId].name} (${getLivePriceLabel(tierId)})`;
    }
    return `Upgrade via UPI (${getLivePriceLabel(tierId)})`;
  };

  const freeDailyCap =
    quotaSettings?.freeDailyLimit ?? quotaSettings?.freeLimit ?? 10;
  const freeMonthlyCap =
    quotaSettings?.freeMonthlyLimit ?? Math.max(freeDailyCap * 10, 100);
  const proMonthlyCap =
    quotaSettings?.proMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro;
  const ultraMonthlyCap =
    quotaSettings?.ultraMonthlyLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra;

  const dailyLimit =
    subscriptionSnapshot?.dailyLimit ?? (effectivePlan === 'free' ? freeDailyCap : null);
  const dailyUsed =
    subscriptionSnapshot?.dailyUsed ?? user.dailyMessagesUsed ?? 0;
  const dailyRemaining =
    subscriptionSnapshot?.dailyRemaining ??
    (dailyLimit !== null ? Math.max(0, dailyLimit - dailyUsed) : null);

  const monthlyLimit =
    subscriptionSnapshot?.monthlyLimit ??
    (effectivePlan === 'ultra'
      ? ultraMonthlyCap
      : effectivePlan === 'pro'
        ? proMonthlyCap
        : freeMonthlyCap);
  const monthlyUsed =
    subscriptionSnapshot?.monthlyUsed ?? user.monthlyMessagesUsed ?? 0;
  const monthlyRemaining =
    subscriptionSnapshot?.monthlyRemaining ?? Math.max(0, monthlyLimit - monthlyUsed);

  const walletCredits =
    subscriptionSnapshot?.walletCreditsRemaining ??
    Math.max(0, (user.walletMessageCredits ?? 0) - (user.walletMessagesConsumed ?? 0));

  const monthlyPct =
    monthlyLimit > 0 ? Math.min(100, Math.round((monthlyUsed / monthlyLimit) * 100)) : 0;
  const dailyPct =
    dailyLimit && dailyLimit > 0
      ? Math.min(100, Math.round((dailyUsed / dailyLimit) * 100))
      : 0;

  const isScreenMode = displayMode === 'screen';

  const pricingBody = (
    <div
      className={
        isScreenMode
          ? 'flex-1 min-h-0 flex flex-col w-full max-w-4xl mx-auto px-3 sm:px-6 py-4 overflow-y-auto'
          : 'relative z-10 w-full max-w-4xl max-h-[92dvh] overflow-y-auto cosmic-card cosmic-card-glow rounded-t-3xl sm:rounded-2xl p-5 sm:p-7 shadow-2xl'
      }
    >
      {!isScreenMode && (
        <div className="w-10 h-1 bg-slate-300 dark:bg-white/15 rounded-full mx-auto mb-4 sm:hidden" />
      )}

      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          {isScreenMode && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl cosmic-card text-slate-600 dark:text-slate-300 hover:border-cyan-400/50 cursor-pointer shrink-0 mt-0.5"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h2
              id="pricing-modal-title"
              className="font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100"
            >
              {activeUpiSession
                ? activeUpiSession.isRenewal
                  ? 'Renew Subscription via UPI & QR'
                  : 'Direct UPI & QR Payment'
                : 'Subscription & Usage'}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {activeUpiSession
                ? 'Pay directly with GPay, PhonePe, Paytm, BHIM, or scan the UPI QR code. Plan activates after verified payment.'
                : 'View your live quota usage, expiry date, and upgrade or renew anytime via verified UPI.'}
            </p>
          </div>
        </div>
        {!isScreenMode && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close subscription modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {!activeUpiSession && (
        <div className="mt-5 rounded-2xl cosmic-card cosmic-card-glow p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                {effectivePlan === 'ultra' || effectivePlan === 'pro' ? (
                  <Crown className="w-5 h-5 text-amber-500 dark:text-amber-400" />
                ) : (
                  <Gauge className="w-5 h-5 text-cyan-500 dark:text-cyan-300" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {PLAN_CATALOG[effectivePlan].name}
                  </span>
                  <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-300">
                    {getLivePriceLabel(effectivePlan)}/mo
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                      effectiveStatus === 'expired'
                        ? 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300'
                        : effectivePlan === 'free'
                          ? 'bg-slate-200/70 dark:bg-white/[0.08] border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300'
                          : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {effectivePlan === 'free'
                      ? effectiveStatus === 'expired'
                        ? 'Paid Expired · Free Active'
                        : 'Always Free'
                      : effectiveStatus === 'active'
                        ? 'Active'
                        : effectiveStatus}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {effectivePlan === 'free'
                      ? 'No expiry · Permanent Free tier'
                      : `Expires: ${formatDateShort(effectiveExpiresAt)}`}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onRefreshSubscription && (
                <button
                  type="button"
                  disabled={refreshingStatus}
                  onClick={async () => {
                    setRefreshingStatus(true);
                    try {
                      await onRefreshSubscription();
                    } finally {
                      setRefreshingStatus(false);
                    }
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-cyan-500 ${refreshingStatus ? 'animate-spin' : ''}`}
                  />
                  <span>Sync Quota</span>
                </button>
              )}

              {effectivePlan !== 'free' && (
                <button
                  type="button"
                  disabled={Boolean(processingPlan) || !paymentSettings.paymentsEnabled}
                  onClick={() => void startPaidCheckout(effectivePlan, true)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  Renew (+30 Days)
                </button>
              )}
            </div>
          </div>

          {/* Live Quota Progress Bars */}
          <div
            className={`grid grid-cols-1 ${
              dailyLimit !== null ? 'sm:grid-cols-2' : ''
            } gap-3`}
          >
            {dailyLimit !== null && (
              <div className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Daily AI Message Limit
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {dailyUsed} / {dailyLimit}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      dailyPct >= 95
                        ? 'bg-rose-500'
                        : dailyPct >= 75
                          ? 'bg-amber-500'
                          : 'bg-gradient-to-r from-blue-500 to-cyan-400'
                    }`}
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Remaining today: {dailyRemaining}</span>
                  <span>Resets midnight IST</span>
                </div>
              </div>
            )}

            <div className="rounded-xl bg-white dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Monthly AI Message Limit
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {monthlyUsed} / {monthlyLimit}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    monthlyPct >= 95
                      ? 'bg-rose-500'
                      : monthlyPct >= 75
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-blue-500 to-cyan-400'
                  }`}
                  style={{ width: `${monthlyPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>Remaining this month: {monthlyRemaining}</span>
                <span>
                  {effectivePlan === 'free'
                    ? 'Resets 1st IST'
                    : `Cycle ends ${formatDateShort(effectiveExpiresAt)}`}
                </span>
              </div>
            </div>
          </div>

          {walletCredits > 0 && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
              Bonus message wallet credits available: +{walletCredits} messages
            </p>
          )}

          {quotaSettings && !quotaSettings.enforced && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Note: Admin currently has strict quota enforcement temporarily relaxed.
            </p>
          )}
        </div>
      )}

      {!paymentSettings.paymentsEnabled && (
        <div className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>
            Paid plan upgrades are temporarily paused by the administrator. Free tier remains permanently available.
          </span>
        </div>
      )}

      {submittedNotice && (
        <div className="mt-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 p-3.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          <span>
            पेमेंट रिक्वेस्ट सबमिट हो गई है! वेरिफिकेशन (Admin Approval) पूरा होते ही आपका प्लान और मैसेज कोटा बिना पेज रीलोड किए तुरंत अपडेट हो जाएगा।
          </span>
        </div>
      )}

      {!activeUpiSession && latestRequest && (
        <div
          className={`mt-4 rounded-xl border p-3.5 text-xs flex items-start justify-between gap-3 ${
            latestRequest.status === 'pending'
              ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-400/30 text-amber-900 dark:text-amber-200'
              : latestRequest.status === 'approved'
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {latestRequest.status === 'pending' ? (
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            ) : latestRequest.status === 'approved' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">
                {latestRequest.status === 'pending'
                  ? `Pending Verification · ${PLAN_CATALOG[latestRequest.requestedPlan].name} (₹${latestRequest.amountInr})`
                  : latestRequest.status === 'approved'
                    ? `Verified & Activated · ${PLAN_CATALOG[latestRequest.requestedPlan].name}`
                    : `Request Rejected · ${PLAN_CATALOG[latestRequest.requestedPlan].name}`}
              </p>
              <p className="mt-0.5 font-mono text-[11px] opacity-85 truncate">
                {latestRequest.utrNumber &&
                latestRequest.utrNumber !== 'UPI_INTENT_PENDING' &&
                latestRequest.utrNumber !== 'SCREENSHOT_ATTACHED'
                  ? `UTR: ${latestRequest.utrNumber} · `
                  : 'Direct UPI · '}
                Ref: {latestRequest.transactionRef}
              </p>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-3.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {activeUpiSession ? (
        <UpiQrPaymentPanel
          session={activeUpiSession}
          user={user}
          paymentSettings={paymentSettings}
          onBack={() => setActiveUpiSession(null)}
          onSubmitted={() => {
            setActiveUpiSession(null);
            setSubmittedNotice(true);
            void onRefreshSubscription?.();
          }}
        />
      ) : (
        <>
          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {ORDERED_PLANS.map((tierId) => {
              const tier = PLAN_CATALOG[tierId];
              const isActive = effectivePlan === tierId;
              const isBusy = processingPlan === tierId;
              const isPaidTier = tierId !== 'free';
              const disabledPayment =
                isPaidTier && !paymentSettings.paymentsEnabled;
              const isDisabled =
                Boolean(processingPlan) ||
                disabledPayment ||
                (isActive && tierId === 'free');

              const tierQuotaSummary =
                tierId === 'free'
                  ? `${freeDailyCap} msgs/day · ${freeMonthlyCap} msgs/month`
                  : tierId === 'pro'
                    ? `${proMonthlyCap} AI messages / month`
                    : `${ultraMonthlyCap} AI messages / month`;

              return (
                <div
                  key={tier.id}
                  className={`rounded-2xl p-5 flex flex-col justify-between transition-all ${
                    tier.highlighted || (isPaidTier && isActive)
                      ? 'cosmic-card cosmic-gold-glow'
                      : 'cosmic-card'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        {(tier.highlighted || tierId === 'ultra') && (
                          <Crown className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
                        )}
                        <span>{tier.name}</span>
                      </h3>
                      {isActive ? (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Active
                        </span>
                      ) : tier.highlighted ? (
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                          Recommended
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-slate-100">
                        {getLivePriceLabel(tierId)}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {tierId === 'free' ? 'forever' : '/month'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-mono text-blue-600 dark:text-cyan-300 font-medium">
                      {tierQuotaSummary}
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {getLiveSubtitle(tierId)}
                    </p>

                    <ul className="mt-4 space-y-2 border-t border-slate-200/80 dark:border-blue-400/10 pt-4">
                      {tier.features.map((feat, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed"
                        >
                          <Check
                            className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                              tier.highlighted
                                ? 'text-amber-500 dark:text-amber-400'
                                : 'text-blue-500 dark:text-cyan-300'
                            }`}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6">
                    <button
                      type="button"
                      onClick={() => void handlePlanButtonClick(tier.id)}
                      disabled={isDisabled}
                      className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-all cursor-pointer disabled:cursor-default disabled:opacity-60 ${
                        isActive && tierId === 'free'
                          ? 'bg-slate-200 dark:bg-white/[0.08] text-slate-500 dark:text-slate-400'
                          : tier.highlighted || isActive
                            ? 'bg-amber-400 text-slate-950 font-semibold hover:bg-amber-300 shadow-sm'
                            : isPaidTier
                              ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-semibold hover:opacity-95 shadow-sm'
                              : 'cosmic-card text-slate-800 dark:text-slate-100 hover:border-cyan-400/50'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>
                          {isPaidTier && <QrCode className="w-4 h-4 shrink-0" />}
                          <span>{getButtonLabel(tier.id)}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Subscription & Payment History */}
          {(safeSubscriptionHistory.length > 0 || safePaymentRequests.length > 0) && (
            <div className="mt-6 rounded-2xl cosmic-card p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <History className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                  <span>Subscription &amp; Payment History</span>
                </h3>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {safeSubscriptionHistory.length} event(s)
                </span>
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-blue-400/10 max-h-52 overflow-y-auto">
                {safeSubscriptionHistory.map((ev) => (
                  <div
                    key={ev.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-slate-100 capitalize">
                        {ev.action.replace(/_/g, ' ')} · {ev.plan.toUpperCase()}
                        {ev.amountInr > 0 ? ` (₹${ev.amountInr})` : ''}
                      </p>
                      {ev.note && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                          {ev.note}
                        </p>
                      )}
                    </div>
                    <div className="text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      <div>{formatDateTimeShort(ev.createdAt)}</div>
                      {ev.expiresAt && ev.expiresAt > 0 && (
                        <div>Exp: {formatDateShort(ev.expiresAt)}</div>
                      )}
                    </div>
                  </div>
                ))}

                {safeSubscriptionHistory.length === 0 &&
                  safePaymentRequests.map((req) => (
                    <div
                      key={req.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {PLAN_CATALOG[req.requestedPlan].name} (₹{req.amountInr}) ·{' '}
                          <span className="uppercase">{req.status}</span>
                        </p>
                        <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
                          {req.utrNumber &&
                          req.utrNumber !== 'UPI_INTENT_PENDING' &&
                          req.utrNumber !== 'SCREENSHOT_ATTACHED'
                            ? `UTR: ${req.utrNumber}`
                            : `Direct UPI · ${req.transactionRef}`}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {formatDateTimeShort(req.createdAt)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  if (isScreenMode) {
    return isOpen ? pricingBody : null;
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pricing-modal-title"
            className="contents"
          >
            {pricingBody}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
