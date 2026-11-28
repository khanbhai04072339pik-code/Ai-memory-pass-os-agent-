import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Crown,
  X,
  Loader2,
  AlertCircle,
  QrCode,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { PLAN_CATALOG } from '../lib/plans';
import { fetchWithFirebaseAuth } from '../lib/apiClient';
import { UpiQrPaymentPanel, type UpiIntentSession } from './UpiQrPaymentPanel';
import type {
  PaymentSettingsConfig,
  PaymentVerificationRequest,
  PlanTier,
  PricingSettingsConfig,
  UserProfile,
} from '../types';

interface PricingModalProps {
  isOpen: boolean;
  user: UserProfile;
  paymentSettings: PaymentSettingsConfig;
  pricingSettings?: PricingSettingsConfig;
  userPaymentRequests: PaymentVerificationRequest[];
  onPlanUpdated: (
    plan: PlanTier,
    orderId: string,
    paymentId: string,
    status: 'verified' | 'downgraded'
  ) => Promise<void>;
  onClose: () => void;
}

const ORDERED_PLANS: PlanTier[] = ['free', 'pro', 'ultra'];

export const PricingModal: React.FC<PricingModalProps> = ({
  isOpen,
  user,
  paymentSettings,
  pricingSettings,
  userPaymentRequests,
  onPlanUpdated,
  onClose,
}) => {
  const [processingPlan, setProcessingPlan] = useState<PlanTier | null>(null);
  const [activeUpiSession, setActiveUpiSession] = useState<UpiIntentSession | null>(null);
  const [submittedNotice, setSubmittedNotice] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setActiveUpiSession(null);
      setProcessingPlan(null);
      setSubmittedNotice(false);
      setError('');
    }
  }, [isOpen]);

  const getLivePriceInr = (tierId: PlanTier): number => {
    if (tierId === 'pro') {
      return pricingSettings?.proPriceInr ?? paymentSettings.proPriceInr;
    }
    if (tierId === 'ultra') {
      return pricingSettings?.ultraPriceInr ?? paymentSettings.ultraPriceInr;
    }
    return 0;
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
    `₹${getLivePriceInr(tierId).toLocaleString('en-IN')}`;

  const latestRequest = userPaymentRequests[0] ?? null;

  const handleSwitchPlan = async (targetPlan: PlanTier) => {
    if (targetPlan === user.activePlan || processingPlan) return;
    setError('');
    setSubmittedNotice(false);
    setProcessingPlan(targetPlan);

    try {
      const currentPrice = getLivePriceInr(user.activePlan);
      const targetPrice = getLivePriceInr(targetPlan);

      // Bidirectional downgrade to Free activates immediately
      if (targetPlan === 'free' || targetPrice < currentPrice) {
        await onPlanUpdated(
          targetPlan,
          `switch_${Date.now()}`,
          targetPlan === 'free' ? 'free_tier' : 'downgrade_credit',
          'downgraded'
        );
        onClose();
        return;
      }

      if (!paymentSettings.paymentsEnabled) {
        throw new Error(
          'Payments are temporarily paused by the administrator. Please check back shortly.'
        );
      }

      const res = await fetchWithFirebaseAuth('/api/payments/upi-intent', {
        method: 'POST',
        body: JSON.stringify({
          plan: targetPlan,
          uid: user.uid,
          upiVpa: paymentSettings.upiVpa,
          merchantName: paymentSettings.merchantName,
          amountInr: targetPrice,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.upiUri) {
        throw new Error(data.error || 'Unable to generate Direct UPI link.');
      }

      setActiveUpiSession(data as UpiIntentSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Plan switch failed.');
    } finally {
      setProcessingPlan(null);
    }
  };

  const getButtonLabel = (tierId: PlanTier) => {
    if (tierId === user.activePlan) return 'Current Plan';
    const currentPrice = getLivePriceInr(user.activePlan);
    const targetPrice = getLivePriceInr(tierId);
    if (targetPrice < currentPrice) {
      return `Switch to ${PLAN_CATALOG[tierId].name}`;
    }
    return `Pay ${getLivePriceLabel(tierId)} via UPI`;
  };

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
            className="fixed inset-0 bg-black/50 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pricing-modal-title"
            className="relative z-10 w-full max-w-3xl max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-2xl p-5 sm:p-7"
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-white/15 rounded-full mx-auto mb-4 sm:hidden" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="pricing-modal-title"
                  className="font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-[#F4F5F7]"
                >
                  {activeUpiSession ? 'Direct UPI & QR Payment' : 'Plans & Model Routing'}
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-[#9CA3AF]">
                  {activeUpiSession
                    ? 'Pay directly with GPay, PhonePe, Paytm, BHIM, or scan the UPI QR code.'
                    : 'Upgrade to Pro or Ultra Pro anytime via Direct UPI & QR Code.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close pricing"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!paymentSettings.paymentsEnabled && (
              <div className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  Paid plan upgrades are temporarily paused by the administrator. Free tier remains available.
                </span>
              </div>
            )}

            {submittedNotice && (
              <div className="mt-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 p-3.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <span>
                  UTR &amp; payment proof submitted! Your plan will upgrade automatically in real time as soon as Zeeshan verifies the transaction.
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
                          : `UTR Rejected · ${PLAN_CATALOG[latestRequest.requestedPlan].name}`}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] opacity-85 truncate">
                      UTR: {latestRequest.utrNumber} · Ref: {latestRequest.transactionRef}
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
                }}
              />
            ) : (
              <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
                {ORDERED_PLANS.map((tierId) => {
                  const tier = PLAN_CATALOG[tierId];
                  const isActive = user.activePlan === tierId;
                  const isBusy = processingPlan === tierId;
                  const livePrice = getLivePriceInr(tierId);
                  const currentPrice = getLivePriceInr(user.activePlan);
                  const isUpgrade = livePrice > currentPrice;
                  const disabledUpgrade =
                    isUpgrade && !paymentSettings.paymentsEnabled;

                  return (
                    <div
                      key={tier.id}
                      className={`rounded-2xl p-5 flex flex-col justify-between border transition-colors ${
                        tier.highlighted
                          ? 'bg-amber-50/50 dark:bg-[#161B23] border-amber-400 dark:border-amber-400/50'
                          : 'bg-slate-50 dark:bg-[#13161B] border-slate-200 dark:border-white/[0.08]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-[#F4F5F7] flex items-center gap-1.5">
                            {tier.highlighted && (
                              <Crown className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            )}
                            <span>{tier.name}</span>
                          </h3>
                          {tier.highlighted && (
                            <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                              Recommended
                            </span>
                          )}
                        </div>

                        <div className="mt-3 flex items-baseline gap-1">
                          <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900 dark:text-[#F4F5F7]">
                            {getLivePriceLabel(tierId)}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-[#9CA3AF]">
                            /month
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300/90 font-medium">
                          {tier.modelDisplayName}
                        </p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-[#9CA3AF] leading-relaxed">
                          {getLiveSubtitle(tierId)}
                        </p>

                        <ul className="mt-4 space-y-2.5 border-t border-slate-200 dark:border-white/[0.06] pt-4">
                          {tier.features.map((feat, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2 text-xs text-slate-700 dark:text-[#D1D5DB] leading-relaxed"
                            >
                              <Check
                                className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                                  tier.highlighted
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-[#9CA3AF]'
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
                          onClick={() => handleSwitchPlan(tier.id)}
                          disabled={isActive || Boolean(processingPlan) || disabledUpgrade}
                          className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-default disabled:opacity-60 ${
                            isActive
                              ? 'bg-slate-200 dark:bg-white/[0.08] text-slate-500 dark:text-[#9CA3AF]'
                              : tier.highlighted
                                ? 'bg-amber-400 text-slate-950 font-semibold hover:bg-amber-300'
                                : 'bg-slate-900 dark:bg-[#1F242D] text-white dark:text-[#F4F5F7] hover:bg-slate-800 dark:hover:bg-[#282E3A]'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <>
                              {isUpgrade && !isActive && <QrCode className="w-4 h-4 shrink-0" />}
                              <span>{getButtonLabel(tier.id)}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
