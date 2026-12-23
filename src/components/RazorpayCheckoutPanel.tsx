import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FlaskConical,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Tag,
  XCircle,
} from 'lucide-react';
import { PLAN_CATALOG } from '../lib/plans';
import {
  createRazorpayOrder,
  openRazorpayCheckoutAndVerify,
  type RazorpayCheckoutOutcome,
  type RazorpayOrderCreateResponse,
} from '../lib/razorpayCheckout';
import type {
  PlanTier,
  RazorpayOrderRecord,
  RazorpayPublicConfig,
  SubscriptionUsageSnapshot,
  UserProfile,
} from '../types';

interface RazorpayCheckoutPanelProps {
  plan: Exclude<PlanTier, 'free'>;
  isRenewal: boolean;
  user: UserProfile;
  gatewayConfig: RazorpayPublicConfig | null;
  initialPromoCode?: string;
  onBack: () => void;
  onPaymentVerified: (payload: {
    order: RazorpayOrderRecord;
    subscription?: SubscriptionUsageSnapshot;
    message: string;
  }) => void;
  onOrderRecorded?: (order?: RazorpayOrderRecord) => void;
}

export const RazorpayCheckoutPanel: React.FC<RazorpayCheckoutPanelProps> = ({
  plan,
  isRenewal,
  user,
  gatewayConfig,
  initialPromoCode = '',
  onBack,
  onPaymentVerified,
  onOrderRecorded,
}) => {
  const planSpec = PLAN_CATALOG[plan];
  const basePriceInr =
    plan === 'ultra'
      ? gatewayConfig?.ultraPriceInr ?? 599
      : gatewayConfig?.proPriceInr ?? 399;

  const [promoCode, setPromoCode] = useState(initialPromoCode);
  const [stage, setStage] = useState<
    'ready' | 'creating_order' | 'checkout_open' | 'verifying' | 'verified' | 'failed' | 'cancelled'
  >('ready');
  const [createdOrderResp, setCreatedOrderResp] =
    useState<RazorpayOrderCreateResponse | null>(null);
  const [outcome, setOutcome] = useState<RazorpayCheckoutOutcome | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const isSandbox = (gatewayConfig?.mode ?? 'sandbox') === 'sandbox';
  const isGatewayReady = Boolean(
    gatewayConfig ? gatewayConfig.configured && gatewayConfig.paymentsEnabled : true
  );

  const handleStartPayment = async () => {
    if (
      stage === 'creating_order' ||
      stage === 'checkout_open' ||
      stage === 'verifying'
    ) {
      return;
    }

    setErrorMsg('');
    setOutcome(null);
    setStage('creating_order');

    try {
      const orderResp = await createRazorpayOrder({
        plan,
        promoCode: promoCode.trim() || undefined,
        isRenewal,
        userName: user.name,
        userPhone: user.phone,
      });
      setCreatedOrderResp(orderResp);
      onOrderRecorded?.(orderResp.order);

      setStage('checkout_open');
      const result = await openRazorpayCheckoutAndVerify({
        orderResponse: orderResp,
        onVerifying: () => setStage('verifying'),
      });

      setOutcome(result);
      if (result.order) {
        onOrderRecorded?.(result.order);
      }

      if (result.status === 'verified') {
        setStage('verified');
        onPaymentVerified({
          order: result.order,
          subscription: result.subscription,
          message: result.message,
        });
      } else if (result.status === 'cancelled') {
        setStage('cancelled');
      } else {
        setStage('failed');
        setErrorMsg(result.message);
      }
    } catch (err) {
      setStage('failed');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to initiate Razorpay payment. Please try again.'
      );
    }
  };

  const activeOrder = createdOrderResp?.order;
  const displayAmountInr = activeOrder ? activeOrder.finalAmountInr : basePriceInr;

  return (
    <div className="mt-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          disabled={stage === 'verifying' || stage === 'creating_order'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Plans</span>
        </button>

        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg border bg-slate-100 dark:bg-[#070b18] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300">
          {isSandbox ? (
            <>
              <FlaskConical className="w-3.5 h-3.5 text-amber-500" />
              <span>Razorpay Sandbox (Test Mode)</span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>Razorpay Live Checkout</span>
            </>
          )}
        </div>
      </div>

      {/* Order Summary Card */}
      <div className="rounded-2xl cosmic-card cosmic-gold-glow p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-wider text-amber-600 dark:text-amber-300 font-semibold">
              {isRenewal ? '30-Day Subscription Renewal' : 'Official Razorpay Checkout'}
            </p>
            <h3 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-white">
              {planSpec.name} · 30 Days
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              {plan === 'ultra'
                ? '250 AI messages/month · Priority Gemini 3.1 Pro'
                : '100 AI messages/month · Smart OS Automation & Voice'}
            </p>
          </div>

          <div className="text-right">
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              ₹{displayAmountInr.toLocaleString('en-IN')}
            </p>
            {activeOrder && activeOrder.discountAmountInr > 0 && (
              <p className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                Promo {activeOrder.promoCode}: -₹{activeOrder.discountAmountInr} (
                {activeOrder.discountPercent}% off)
              </p>
            )}
          </div>
        </div>

        {/* Promo Code Input */}
        <div className="pt-3 border-t border-slate-200/80 dark:border-white/10 flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Tag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Promo Code (validated securely on server)</span>
          </div>
          <input
            type="text"
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
            disabled={stage === 'verifying' || stage === 'creating_order' || stage === 'verified'}
            placeholder="Optional promo code"
            className="sm:w-52 min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#070b18] border border-slate-300 dark:border-blue-400/20 text-xs font-mono uppercase text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400 disabled:opacity-60"
          />
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-[#070b18] border border-slate-200 dark:border-blue-400/15 p-3 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
          <p className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
            <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>
              Supports UPI Apps (GPay, PhonePe, Paytm, BHIM), Cards, Netbanking &amp; Wallets
            </span>
          </p>
          <p>
            Your subscription activates only after cryptographic HMAC-SHA256 signature verification on the backend server.
          </p>
        </div>
      </div>

      {/* Config Warning from Backend */}
      {gatewayConfig && !gatewayConfig.configured && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-400/30 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>
            {gatewayConfig.configWarning ||
              'Razorpay test credentials are not configured on the backend server yet.'}
          </span>
        </div>
      )}

      {/* Status / Error Feedback */}
      {stage === 'verifying' && (
        <div className="rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-400/30 p-4 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-3">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-cyan-400 shrink-0" />
          <div>
            <p className="font-semibold">Verifying payment signature…</p>
            <p className="opacity-80 mt-0.5">
              Confirming cryptographic signature with Razorpay &amp; unlocking your {planSpec.name} quota.
            </p>
          </div>
        </div>
      )}

      {stage === 'verified' && outcome?.status === 'verified' && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 p-4 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-3">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          <div className="space-y-1">
            <p className="font-semibold">{outcome.message}</p>
            <p className="font-mono text-[11px] opacity-85">
              Order: {outcome.order.orderId}
              {outcome.order.paymentId ? ` · Payment: ${outcome.order.paymentId}` : ''}
            </p>
          </div>
        </div>
      )}

      {(stage === 'failed' || stage === 'cancelled') && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 p-4 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-3">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          <div className="space-y-1">
            <p className="font-semibold">
              {stage === 'cancelled'
                ? 'Checkout Cancelled'
                : 'Payment Not Completed'}
            </p>
            <p className="leading-relaxed">
              {errorMsg ||
                outcome?.message ||
                'Payment was cancelled or could not be verified. Your current plan was not modified.'}
            </p>
            {activeOrder && (
              <p className="font-mono text-[11px] opacity-80">
                Order Ref: {activeOrder.orderId}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Primary Action Bar */}
      {stage !== 'verified' && (
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            disabled={
              !isGatewayReady ||
              stage === 'creating_order' ||
              stage === 'checkout_open' ||
              stage === 'verifying'
            }
            onClick={() => void handleStartPayment()}
            className="flex-1 min-h-[46px] px-5 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:opacity-95 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
          >
            {stage === 'creating_order' || stage === 'checkout_open' || stage === 'verifying' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {stage === 'creating_order'
                    ? 'Creating Order…'
                    : stage === 'checkout_open'
                      ? 'Complete Payment in Razorpay…'
                      : 'Verifying Signature…'}
                </span>
              </>
            ) : stage === 'failed' || stage === 'cancelled' ? (
              <>
                <RefreshCw className="w-4 h-4" />
                <span>Retry Payment (₹{basePriceInr})</span>
              </>
            ) : (
              <>
                <CreditCard className="w-4 h-4" />
                <span>Pay Securely with Razorpay (₹{basePriceInr})</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onBack}
            disabled={stage === 'verifying' || stage === 'creating_order'}
            className="min-h-[46px] px-4 py-3 rounded-xl cosmic-card text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
};
