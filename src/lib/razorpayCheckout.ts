import {
  apiUrl,
  fetchWithFirebaseAuth,
  safeFetchJsonWithFirebaseAuth,
  safeParseJsonResponse,
} from './apiClient';
import type {
  PaymentGatewayMode,
  PaymentSettingsConfig,
  PlanTier,
  RazorpayOrderRecord,
  RazorpayOrderStatus,
  RazorpayPublicConfig,
  RazorpayWebhookEventRecord,
  SubscriptionUsageSnapshot,
} from '../types';

export interface RazorpayCheckoutOptionsPayload {
  key: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  order_id: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  notes?: Record<string, string>;
}

export interface RazorpayOrderCreateResponse {
  ok: boolean;
  mode: PaymentGatewayMode;
  keyId: string;
  merchantName: string;
  order: RazorpayOrderRecord;
  checkoutOptions: RazorpayCheckoutOptionsPayload;
  error?: string;
}

export interface RazorpayVerifyResponse {
  ok: boolean;
  alreadyProcessed?: boolean;
  order: RazorpayOrderRecord;
  activation?: {
    action: 'activated' | 'renewed' | 'upgraded';
    expiresAt: number;
  };
  subscription?: SubscriptionUsageSnapshot;
  error?: string;
}

export interface AdminRazorpaySummary {
  totalOrders: number;
  successfulCount: number;
  failedCount: number;
  pendingCount: number;
  cancelledCount: number;
  refundedCount: number;
  totalRevenueInr: number;
  refundedAmountInr: number;
  netRevenueInr: number;
  proPaidCount: number;
  ultraPaidCount: number;
}

export interface AdminRazorpayDashboardResponse {
  ok: boolean;
  config: RazorpayPublicConfig;
  summary: AdminRazorpaySummary;
  orders: RazorpayOrderRecord[];
  webhookEvents: RazorpayWebhookEventRecord[];
  error?: string;
}

export type RazorpayCheckoutOutcome =
  | {
      status: 'verified';
      order: RazorpayOrderRecord;
      activation?: RazorpayVerifyResponse['activation'];
      subscription?: SubscriptionUsageSnapshot;
      message: string;
    }
  | {
      status: 'failed';
      order?: RazorpayOrderRecord;
      errorCode?: string;
      errorReason?: string;
      message: string;
    }
  | {
      status: 'cancelled';
      order?: RazorpayOrderRecord;
      message: string;
    };

interface RazorpayCheckoutSuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutFailedEvent {
  error?: {
    code?: string;
    description?: string;
    source?: string;
    step?: string;
    reason?: string;
    metadata?: {
      order_id?: string;
      payment_id?: string;
    };
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (
    event: 'payment.failed',
    handler: (response: RazorpayCheckoutFailedEvent) => void
  ) => void;
}

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

const RAZORPAY_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptLoadPromise: Promise<RazorpayConstructor> | null = null;

export async function loadRazorpayCheckoutScript(): Promise<RazorpayConstructor> {
  if (typeof window === 'undefined') {
    throw new Error('Razorpay Checkout is only available in a browser/WebView environment.');
  }
  if (typeof window.Razorpay === 'function') {
    return window.Razorpay;
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<RazorpayConstructor>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_SCRIPT_URL}"]`
    );

    const timeoutId = window.setTimeout(() => {
      scriptLoadPromise = null;
      reject(
        new Error(
          'Timed out loading Razorpay Checkout SDK. Check your internet connection and retry.'
        )
      );
    }, 15000);

    const cleanupAndResolve = () => {
      window.clearTimeout(timeoutId);
      if (typeof window.Razorpay === 'function') {
        resolve(window.Razorpay);
      } else {
        scriptLoadPromise = null;
        reject(new Error('Razorpay Checkout SDK loaded without window.Razorpay constructor.'));
      }
    };

    const cleanupAndReject = () => {
      window.clearTimeout(timeoutId);
      scriptLoadPromise = null;
      reject(
        new Error(
          'Failed to load official Razorpay Checkout script. Please check internet connectivity and try again.'
        )
      );
    };

    if (existing) {
      if (typeof window.Razorpay === 'function') {
        cleanupAndResolve();
        return;
      }
      existing.addEventListener('load', cleanupAndResolve, { once: true });
      existing.addEventListener('error', cleanupAndReject, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_SCRIPT_URL;
    script.async = true;
    script.onload = cleanupAndResolve;
    script.onerror = cleanupAndReject;
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

export async function fetchRazorpayPublicConfig(): Promise<RazorpayPublicConfig> {
  const path = '/api/payments/razorpay/config';
  const primary = apiUrl(path);
  let res: Response;
  try {
    res = await fetch(primary, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    if (
      typeof window !== 'undefined' &&
      window.location?.origin &&
      primary !== path
    ) {
      res = await fetch(path, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
    } else {
      throw err;
    }
  }
  const parsed = await safeParseJsonResponse<RazorpayPublicConfig>(res, path);
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.errorMessage || 'Unable to load Razorpay gateway configuration.');
  }
  return parsed.data;
}

export async function createRazorpayOrder(params: {
  plan: Exclude<PlanTier, 'free'>;
  promoCode?: string;
  isRenewal?: boolean;
  userName?: string;
  userPhone?: string;
}): Promise<RazorpayOrderCreateResponse> {
  const parsed = await safeFetchJsonWithFirebaseAuth<RazorpayOrderCreateResponse>(
    '/api/payments/razorpay/order',
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
    '/api/payments/razorpay/order'
  );
  if (!parsed.ok || !parsed.data?.order || !parsed.data?.checkoutOptions) {
    throw new Error(parsed.errorMessage || 'Unable to create Razorpay payment order.');
  }
  return parsed.data;
}

export async function verifyRazorpayPayment(
  payload: RazorpayCheckoutSuccessPayload
): Promise<RazorpayVerifyResponse> {
  const parsed = await safeFetchJsonWithFirebaseAuth<RazorpayVerifyResponse>(
    '/api/payments/razorpay/verify',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    '/api/payments/razorpay/verify'
  );
  if (!parsed.ok || !parsed.data?.ok || !parsed.data?.order) {
    throw new Error(
      parsed.errorMessage || 'Payment signature verification failed on backend.'
    );
  }
  return parsed.data;
}

export async function reportRazorpayCancelOrFail(payload: {
  orderId: string;
  outcome: 'failed' | 'cancelled';
  paymentId?: string;
  errorCode?: string;
  errorReason?: string;
  errorDescription?: string;
}): Promise<RazorpayOrderRecord | null> {
  const parsed = await safeFetchJsonWithFirebaseAuth<{
    ok: boolean;
    order?: RazorpayOrderRecord;
  }>(
    '/api/payments/razorpay/cancel-or-fail',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    '/api/payments/razorpay/cancel-or-fail'
  );
  return parsed.ok && parsed.data?.order ? parsed.data.order : null;
}

export async function fetchUserRazorpayOrders(): Promise<RazorpayOrderRecord[]> {
  const parsed = await safeFetchJsonWithFirebaseAuth<{
    ok: boolean;
    orders?: RazorpayOrderRecord[];
  }>('/api/payments/razorpay/order-status', { method: 'GET' }, '/api/payments/razorpay/order-status');
  if (!parsed.ok || !parsed.data) return [];
  return Array.isArray(parsed.data.orders) ? parsed.data.orders : [];
}

export async function fetchAdminRazorpayDashboard(params: {
  adminEmail: string;
  search?: string;
  status?: RazorpayOrderStatus | 'all';
  plan?: 'all' | 'pro' | 'ultra';
  mode?: 'all' | PaymentGatewayMode;
  dateFrom?: string;
  dateTo?: string;
}): Promise<AdminRazorpayDashboardResponse> {
  const qs = new URLSearchParams();
  qs.set('adminEmail', params.adminEmail);
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.plan && params.plan !== 'all') qs.set('plan', params.plan);
  if (params.mode && params.mode !== 'all') qs.set('mode', params.mode);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);

  const path = `/api/admin/payments/razorpay?${qs.toString()}`;
  const parsed = await safeFetchJsonWithFirebaseAuth<AdminRazorpayDashboardResponse>(
    path,
    { method: 'GET' },
    '/api/admin/payments/razorpay'
  );
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.errorMessage || 'Failed to load Razorpay admin ledger.');
  }
  return parsed.data;
}

export async function refreshAdminRazorpayOrder(
  adminEmail: string,
  orderId: string
): Promise<{ ok: boolean; order?: RazorpayOrderRecord; detail: string }> {
  const parsed = await safeFetchJsonWithFirebaseAuth<{
    ok: boolean;
    order?: RazorpayOrderRecord;
    detail?: string;
    error?: string;
  }>(
    '/api/admin/payments/razorpay/refresh',
    {
      method: 'POST',
      body: JSON.stringify({ adminEmail, orderId }),
    },
    '/api/admin/payments/razorpay/refresh'
  );
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.errorMessage || 'Failed to refresh Razorpay order status.');
  }
  return {
    ok: true,
    order: parsed.data.order,
    detail: parsed.data.detail || 'Order reconciled with Razorpay.',
  };
}

export async function refundAdminRazorpayOrder(
  adminEmail: string,
  orderId: string,
  reason?: string
): Promise<{ ok: boolean; order?: RazorpayOrderRecord }> {
  const parsed = await safeFetchJsonWithFirebaseAuth<{
    ok: boolean;
    order?: RazorpayOrderRecord;
    error?: string;
  }>(
    '/api/admin/payments/razorpay/refund',
    {
      method: 'POST',
      body: JSON.stringify({ adminEmail, orderId, reason }),
    },
    '/api/admin/payments/razorpay/refund'
  );
  if (!parsed.ok || !parsed.data) {
    throw new Error(parsed.errorMessage || 'Failed to issue Razorpay refund.');
  }
  return { ok: true, order: parsed.data.order };
}

export async function updateAdminRazorpaySettings(payload: {
  adminEmail: string;
  gatewayMode?: PaymentGatewayMode;
  paymentsEnabled?: boolean;
  merchantName?: string;
}): Promise<RazorpayPublicConfig> {
  const parsed = await safeFetchJsonWithFirebaseAuth<{
    ok: boolean;
    config?: RazorpayPublicConfig;
    error?: string;
  }>(
    '/api/admin/payments/razorpay/settings',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    '/api/admin/payments/razorpay/settings'
  );
  if (!parsed.ok || !parsed.data?.config) {
    throw new Error(parsed.errorMessage || 'Failed to update Razorpay gateway settings.');
  }
  return parsed.data.config;
}

export function buildPaymentSettingsPatchFromConfig(
  cfg: RazorpayPublicConfig,
  actorEmail: string
): Omit<PaymentSettingsConfig, 'updatedAt' | 'updatedBy'> & {
  updatedBy?: string;
} {
  return {
    gateway: 'razorpay',
    gatewayMode: cfg.mode,
    merchantName: cfg.merchantName,
    proPriceInr: cfg.proPriceInr,
    ultraPriceInr: cfg.ultraPriceInr,
    paymentsEnabled: cfg.paymentsEnabled,
    updatedBy: actorEmail,
  };
}

export async function openRazorpayCheckoutAndVerify(params: {
  orderResponse: RazorpayOrderCreateResponse;
  onVerifying?: () => void;
}): Promise<RazorpayCheckoutOutcome> {
  const { orderResponse, onVerifying } = params;
  const RazorpayCtor = await loadRazorpayCheckoutScript();
  const orderId = orderResponse.order.orderId;

  return new Promise<RazorpayCheckoutOutcome>((resolve) => {
    let settled = false;
    let lastFailure: {
      paymentId?: string;
      code?: string;
      reason?: string;
      description?: string;
    } | null = null;

    const finish = (outcome: RazorpayCheckoutOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const rzp = new RazorpayCtor({
      ...orderResponse.checkoutOptions,
      theme: {
        color: '#0ea5e9',
      },
      retry: {
        enabled: true,
        max_count: 2,
      },
      modal: {
        confirm_close: true,
        escape: true,
        ondismiss: async () => {
          if (settled) return;
          if (lastFailure) {
            const failedOrder = await reportRazorpayCancelOrFail({
              orderId,
              outcome: 'failed',
              paymentId: lastFailure.paymentId,
              errorCode: lastFailure.code,
              errorReason: lastFailure.reason,
              errorDescription: lastFailure.description,
            }).catch(() => null);
            finish({
              status: 'failed',
              order: failedOrder ?? undefined,
              errorCode: lastFailure.code,
              errorReason: lastFailure.reason,
              message:
                lastFailure.description ||
                lastFailure.reason ||
                'Payment failed during Razorpay checkout. No amount was charged to your plan.',
            });
            return;
          }

          const cancelledOrder = await reportRazorpayCancelOrFail({
            orderId,
            outcome: 'cancelled',
            errorReason: 'Checkout closed by user before payment completion.',
          }).catch(() => null);
          finish({
            status: 'cancelled',
            order: cancelledOrder ?? undefined,
            message: 'Checkout was cancelled before payment completed. You can retry anytime.',
          });
        },
      },
      handler: async (response: RazorpayCheckoutSuccessPayload) => {
        onVerifying?.();
        try {
          const verified = await verifyRazorpayPayment({
            razorpay_order_id: response.razorpay_order_id || orderId,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          });
          finish({
            status: 'verified',
            order: verified.order,
            activation: verified.activation,
            subscription: verified.subscription,
            message: `Payment verified! ${verified.order.requestedPlan.toUpperCase()} plan is now active.`,
          });
        } catch (err) {
          const errMsg =
            err instanceof Error
              ? err.message
              : 'Payment signature verification failed on backend.';
          finish({
            status: 'failed',
            errorCode: 'VERIFICATION_FAILED',
            errorReason: errMsg,
            message: errMsg,
          });
        }
      },
    });

    rzp.on('payment.failed', (failedEvent: RazorpayCheckoutFailedEvent) => {
      const errObj = failedEvent?.error;
      lastFailure = {
        paymentId: errObj?.metadata?.payment_id,
        code: errObj?.code || 'PAYMENT_FAILED',
        reason: errObj?.reason || 'payment_failed',
        description: errObj?.description || 'Transaction failed inside Razorpay.',
      };
      // Report asynchronously immediately so ledger updates even if user keeps modal open to retry
      void reportRazorpayCancelOrFail({
        orderId: errObj?.metadata?.order_id || orderId,
        outcome: 'failed',
        paymentId: lastFailure.paymentId,
        errorCode: lastFailure.code,
        errorReason: lastFailure.reason,
        errorDescription: lastFailure.description,
      }).catch(() => undefined);
    });

    try {
      rzp.open();
    } catch (openErr) {
      finish({
        status: 'failed',
        errorCode: 'CHECKOUT_OPEN_ERROR',
        errorReason:
          openErr instanceof Error ? openErr.message : 'Unable to open Razorpay Checkout.',
        message:
          openErr instanceof Error
            ? openErr.message
            : 'Unable to open Razorpay Checkout window.',
      });
    }
  });
}

// Unused helper guard for explicit fetch status check
export function isPendingOrderStatus(status?: RazorpayOrderStatus): boolean {
  return status === 'created' || status === 'attempted';
}
