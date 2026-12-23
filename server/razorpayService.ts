import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Razorpay from 'razorpay';
import {
  PLAN_CATALOG,
  PERMANENT_PLAN_PRICES_INR,
  SUBSCRIPTION_BILLING_PERIOD_MS,
} from '../src/lib/plans.ts';
import {
  loadSubscriptionStore,
  resolveCycleUsageKey,
  saveSubscriptionStore,
  type SubscriptionUsageStore,
} from './subscriptionService.ts';
import type {
  PaymentGatewayMode,
  PlanTier,
  RazorpayOrderRecord,
  RazorpayOrderStatus,
  RazorpayPublicConfig,
  RazorpayWebhookEventRecord,
} from '../src/types.ts';
import { trackServerFirebaseRestOp } from './firebaseUsageService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_RAZORPAY_STORE_FILE = path.resolve(
  __dirname,
  '..',
  '.razorpay-payment-store.json'
);

export interface RazorpayGatewayRuntimeSettings {
  gatewayMode: PaymentGatewayMode;
  paymentsEnabled: boolean;
  merchantName: string;
  updatedBy: string;
  updatedAt: number;
}

export interface RazorpayLedgerStore {
  settings: RazorpayGatewayRuntimeSettings;
  orders: Record<string, RazorpayOrderRecord>;
  webhookEvents: Record<string, RazorpayWebhookEventRecord>;
}

export interface ResolvedRazorpayCredentials {
  mode: PaymentGatewayMode;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  merchantName: string;
  paymentsEnabled: boolean;
  configured: boolean;
  webhookConfigured: boolean;
  liveConfigured: boolean;
  configWarning?: string;
}

export interface RazorpayClientLike {
  orders: {
    create: (params: {
      amount: number;
      currency: string;
      receipt: string;
      notes?: Record<string, string>;
    }) => Promise<{
      id: string;
      amount: number | string;
      currency: string;
      receipt?: string;
      status?: string;
    }>;
    fetchPayments: (orderId: string) => Promise<{
      items?: Array<{
        id: string;
        order_id?: string;
        amount: number | string;
        currency: string;
        status: string;
        method?: string;
        email?: string;
        contact?: string;
        error_code?: string | null;
        error_reason?: string | null;
        error_description?: string | null;
      }>;
    }>;
  };
  payments: {
    fetch: (paymentId: string) => Promise<{
      id: string;
      order_id?: string;
      amount: number | string;
      currency: string;
      status: string;
      method?: string;
      email?: string;
      contact?: string;
      error_code?: string | null;
      error_reason?: string | null;
      error_description?: string | null;
    }>;
    capture?: (
      paymentId: string,
      amount: number,
      currency: string
    ) => Promise<{
      id: string;
      status: string;
    }>;
    refund: (
      paymentId: string,
      params?: { amount?: number; notes?: Record<string, string> }
    ) => Promise<{
      id: string;
      payment_id?: string;
      amount?: number;
      status?: string;
    }>;
  };
}

export interface RazorpayPromoEvaluation {
  appliedCode?: string;
  discountPercent: number;
  discountAmountInr: number;
  finalAmountInr: number;
}

export function createDefaultRazorpaySettings(): RazorpayGatewayRuntimeSettings {
  const envMode = (process.env.RAZORPAY_MODE || 'sandbox').trim().toLowerCase();
  const mode: PaymentGatewayMode = envMode === 'live' ? 'live' : 'sandbox';
  return {
    gatewayMode: mode,
    paymentsEnabled: true,
    merchantName:
      (process.env.RAZORPAY_MERCHANT_NAME || 'AI Memory Pass').trim().slice(0, 100) ||
      'AI Memory Pass',
    updatedBy: 'system',
    updatedAt: 0,
  };
}

export function loadRazorpayStore(
  filePath = DEFAULT_RAZORPAY_STORE_FILE
): RazorpayLedgerStore {
  const defaults = createDefaultRazorpaySettings();
  try {
    if (!fs.existsSync(filePath)) {
      return {
        settings: defaults,
        orders: {},
        webhookEvents: {},
      };
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<RazorpayLedgerStore>;
    const rawSettings = parsed.settings;
    const settings: RazorpayGatewayRuntimeSettings = {
      gatewayMode: rawSettings?.gatewayMode === 'live' ? 'live' : defaults.gatewayMode,
      paymentsEnabled:
        typeof rawSettings?.paymentsEnabled === 'boolean'
          ? rawSettings.paymentsEnabled
          : defaults.paymentsEnabled,
      merchantName:
        typeof rawSettings?.merchantName === 'string' && rawSettings.merchantName.trim()
          ? rawSettings.merchantName.trim().slice(0, 100)
          : defaults.merchantName,
      updatedBy:
        typeof rawSettings?.updatedBy === 'string'
          ? rawSettings.updatedBy
          : defaults.updatedBy,
      updatedAt: Number(rawSettings?.updatedAt) || 0,
    };
    return {
      settings,
      orders:
        parsed.orders && typeof parsed.orders === 'object' ? parsed.orders : {},
      webhookEvents:
        parsed.webhookEvents && typeof parsed.webhookEvents === 'object'
          ? parsed.webhookEvents
          : {},
    };
  } catch {
    return {
      settings: defaults,
      orders: {},
      webhookEvents: {},
    };
  }
}

export function saveRazorpayStore(
  store: RazorpayLedgerStore,
  filePath = DEFAULT_RAZORPAY_STORE_FILE
): void {
  try {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.warn('[RazorpayStore] Unable to persist payment ledger:', err);
  }
}

export function maskRazorpayKeyId(keyId?: string | null): string | null {
  const clean = (keyId || '').trim();
  if (!clean) return null;
  if (clean.length <= 12) return clean;
  return `${clean.slice(0, 10)}...${clean.slice(-4)}`;
}

export function resolveRazorpayCredentials(
  settings: RazorpayGatewayRuntimeSettings
): ResolvedRazorpayCredentials {
  const testKeyId = (
    process.env.RAZORPAY_TEST_KEY_ID ||
    process.env.RAZORPAY_KEY_ID ||
    ''
  ).trim();
  const testKeySecret = (
    process.env.RAZORPAY_TEST_KEY_SECRET ||
    process.env.RAZORPAY_KEY_SECRET ||
    ''
  ).trim();
  const testWebhookSecret = (
    process.env.RAZORPAY_TEST_WEBHOOK_SECRET ||
    process.env.RAZORPAY_WEBHOOK_SECRET ||
    ''
  ).trim();

  const liveKeyId = (process.env.RAZORPAY_LIVE_KEY_ID || '').trim();
  const liveKeySecret = (process.env.RAZORPAY_LIVE_KEY_SECRET || '').trim();
  const liveWebhookSecret = (process.env.RAZORPAY_LIVE_WEBHOOK_SECRET || '').trim();

  const liveConfigured =
    liveKeyId.startsWith('rzp_live_') &&
    liveKeySecret.length >= 8 &&
    liveWebhookSecret.length >= 8;

  // Enforce Sandbox unless explicitly switched to live AND live credentials are valid
  const requestedMode: PaymentGatewayMode =
    settings.gatewayMode === 'live' ? 'live' : 'sandbox';

  if (requestedMode === 'live') {
    if (!liveKeyId || !liveKeySecret) {
      return {
        mode: 'live',
        keyId: liveKeyId,
        keySecret: liveKeySecret,
        webhookSecret: liveWebhookSecret,
        merchantName: settings.merchantName || 'AI Memory Pass',
        paymentsEnabled: settings.paymentsEnabled,
        configured: false,
        webhookConfigured: Boolean(liveWebhookSecret),
        liveConfigured,
        configWarning:
          'Razorpay LIVE keys (RAZORPAY_LIVE_KEY_ID & RAZORPAY_LIVE_KEY_SECRET) are not configured on backend.',
      };
    }
    if (!liveKeyId.startsWith('rzp_live_')) {
      return {
        mode: 'live',
        keyId: '',
        keySecret: '',
        webhookSecret: liveWebhookSecret,
        merchantName: settings.merchantName || 'AI Memory Pass',
        paymentsEnabled: settings.paymentsEnabled,
        configured: false,
        webhookConfigured: Boolean(liveWebhookSecret),
        liveConfigured,
        configWarning:
          'LIVE mode rejected because RAZORPAY_LIVE_KEY_ID must begin with rzp_live_.',
      };
    }
    return {
      mode: 'live',
      keyId: liveKeyId,
      keySecret: liveKeySecret,
      webhookSecret: liveWebhookSecret,
      merchantName: settings.merchantName || 'AI Memory Pass',
      paymentsEnabled: settings.paymentsEnabled,
      configured: true,
      webhookConfigured: liveWebhookSecret.length >= 8,
      liveConfigured,
      ...(liveWebhookSecret.length < 8
        ? {
            configWarning:
              'RAZORPAY_LIVE_WEBHOOK_SECRET is not set. Add it in backend env for automatic webhook reconciliation.',
          }
        : {}),
    };
  }

  // Sandbox / Test Mode
  let configWarning: string | undefined;
  if (!testKeyId || !testKeySecret) {
    configWarning =
      'Razorpay Test Mode keys (RAZORPAY_TEST_KEY_ID & RAZORPAY_TEST_KEY_SECRET) are not set on backend environment.';
  } else if (testKeyId.startsWith('rzp_live_')) {
    configWarning =
      'Safety block: Live key prefix (rzp_live_) cannot be used inside RAZORPAY_TEST_KEY_ID.';
    return {
      mode: 'sandbox',
      keyId: '',
      keySecret: '',
      webhookSecret: testWebhookSecret,
      merchantName: settings.merchantName || 'AI Memory Pass',
      paymentsEnabled: settings.paymentsEnabled,
      configured: false,
      webhookConfigured: false,
      liveConfigured,
      configWarning,
    };
  }

  return {
    mode: 'sandbox',
    keyId: testKeyId,
    keySecret: testKeySecret,
    webhookSecret: testWebhookSecret,
    merchantName: settings.merchantName || 'AI Memory Pass',
    paymentsEnabled: settings.paymentsEnabled,
    configured: Boolean(testKeyId && testKeySecret),
    webhookConfigured: testWebhookSecret.length >= 8,
    liveConfigured,
    ...(configWarning ? { configWarning } : {}),
  };
}

export function buildRazorpayPublicConfig(
  settings: RazorpayGatewayRuntimeSettings
): RazorpayPublicConfig {
  const creds = resolveRazorpayCredentials(settings);
  return {
    ok: true,
    gateway: 'razorpay',
    mode: creds.mode,
    keyId: creds.configured ? creds.keyId : null,
    configured: creds.configured,
    webhookConfigured: creds.webhookConfigured,
    liveConfigured: creds.liveConfigured,
    paymentsEnabled: creds.paymentsEnabled,
    merchantName: creds.merchantName,
    currency: 'INR',
    proPriceInr: PERMANENT_PLAN_PRICES_INR.pro,
    ultraPriceInr: PERMANENT_PLAN_PRICES_INR.ultra,
    keyPreview: creds.configured ? maskRazorpayKeyId(creds.keyId) : null,
    ...(creds.configWarning ? { configWarning: creds.configWarning } : {}),
    starterTierNote:
      'Starter Tier Firebase project: verified orders & subscriptions persist on backend server ledger and sync securely across devices via /api/subscription/status.',
  };
}

export function createOfficialRazorpayClient(
  keyId: string,
  keySecret: string
): RazorpayClientLike {
  const client = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
  return client as unknown as RazorpayClientLike;
}

export function computeCheckoutSignature(
  orderId: string,
  paymentId: string,
  keySecret: string
): string {
  return crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

export function verifyCheckoutSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  const cleanOrderId = params.orderId.trim();
  const cleanPaymentId = params.paymentId.trim();
  const cleanSig = params.signature.trim().toLowerCase();
  if (!cleanOrderId || !cleanPaymentId || !cleanSig || !params.keySecret) {
    return false;
  }
  const expected = computeCheckoutSignature(
    cleanOrderId,
    cleanPaymentId,
    params.keySecret
  );
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(cleanSig, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function computeWebhookSignature(
  rawBody: Buffer | string,
  webhookSecret: string
): string {
  return crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
}

export function verifyWebhookSignature(params: {
  rawBody: Buffer | string;
  signatureHeader: string;
  webhookSecret: string;
}): boolean {
  const sig = params.signatureHeader.trim().toLowerCase();
  if (!sig || !params.webhookSecret) return false;
  const expected = computeWebhookSignature(params.rawBody, params.webhookSecret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(sig, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function computeServerPlanPricing(params: {
  plan: Exclude<PlanTier, 'free'>;
  promo?: {
    code: string;
    discountPercent: number;
    applicablePlans: 'all' | 'pro' | 'ultra';
    validUntil?: string;
    active: boolean;
    maxRedemptions?: number;
    redemptionsCount?: number;
  } | null;
  nowMs?: number;
}): {
  baseAmountInr: number;
  promoEvaluation: RazorpayPromoEvaluation;
  amountPaise: number;
} {
  const baseAmountInr = PERMANENT_PLAN_PRICES_INR[params.plan];
  const promo = params.promo;
  const nowMs = params.nowMs ?? Date.now();
  const todayKey = new Date(nowMs).toISOString().slice(0, 10);

  if (
    promo &&
    promo.active &&
    (promo.applicablePlans === 'all' || promo.applicablePlans === params.plan) &&
    (!promo.validUntil || promo.validUntil >= todayKey) &&
    (typeof promo.maxRedemptions !== 'number' ||
      promo.maxRedemptions <= 0 ||
      (promo.redemptionsCount ?? 0) < promo.maxRedemptions) &&
    promo.discountPercent >= 1 &&
    promo.discountPercent <= 95
  ) {
    const pct = Math.round(promo.discountPercent);
    const finalAmountInr = Math.max(
      1,
      Math.round(baseAmountInr * (1 - pct / 100))
    );
    return {
      baseAmountInr,
      promoEvaluation: {
        appliedCode: promo.code,
        discountPercent: pct,
        discountAmountInr: Math.max(0, baseAmountInr - finalAmountInr),
        finalAmountInr,
      },
      amountPaise: finalAmountInr * 100,
    };
  }

  return {
    baseAmountInr,
    promoEvaluation: {
      discountPercent: 0,
      discountAmountInr: 0,
      finalAmountInr: baseAmountInr,
    },
    amountPaise: baseAmountInr * 100,
  };
}

export async function fetchPromoCodeFromFirestore(params: {
  projectId: string;
  databaseId: string;
  bearerToken: string;
  promoCode?: string;
}): Promise<{
  code: string;
  discountPercent: number;
  applicablePlans: 'all' | 'pro' | 'ultra';
  validUntil?: string;
  active: boolean;
  maxRedemptions?: number;
  redemptionsCount?: number;
} | null> {
  if (typeof params.promoCode !== 'string') return null;
  const cleanPromo = params.promoCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (cleanPromo.length < 2) return null;

  try {
    const dbName = params.databaseId || '(default)';
    const promoUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      params.projectId
    )}/databases/${encodeURIComponent(
      dbName
    )}/documents/promoCodes/${encodeURIComponent(cleanPromo)}`;
    const promoResp = await fetch(promoUrl, {
      headers: { Authorization: `Bearer ${params.bearerToken}` },
      signal: AbortSignal.timeout(3500),
    });
    trackServerFirebaseRestOp('read', 'promoCodes', 1, 450);
    if (!promoResp.ok) return null;
    const rawText = await promoResp.text();
    if (!rawText.trim()) return null;
    const pDoc = JSON.parse(rawText) as {
      fields?: Record<
        string,
        {
          booleanValue?: boolean;
          stringValue?: string;
          integerValue?: string;
          doubleValue?: number;
        }
      >;
    };
    const f = pDoc?.fields;
    if (!f) return null;
    const appPlans =
      f.applicablePlans?.stringValue === 'pro' ||
      f.applicablePlans?.stringValue === 'ultra'
        ? f.applicablePlans.stringValue
        : 'all';
    return {
      code: cleanPromo,
      active: f.active?.booleanValue === true,
      validUntil: f.validUntil?.stringValue || undefined,
      applicablePlans: appPlans,
      discountPercent: Number(
        f.discountPercent?.doubleValue ?? f.discountPercent?.integerValue ?? 0
      ),
      maxRedemptions: Number(
        f.maxRedemptions?.doubleValue ?? f.maxRedemptions?.integerValue ?? 0
      ),
      redemptionsCount: Number(
        f.redemptionsCount?.doubleValue ?? f.redemptionsCount?.integerValue ?? 0
      ),
    };
  } catch {
    return null;
  }
}

export async function createRazorpayOrderRecord(params: {
  ledgerStore: RazorpayLedgerStore;
  client: RazorpayClientLike;
  mode: PaymentGatewayMode;
  uid: string;
  userEmail: string;
  userName: string;
  userPhone?: string;
  currentPlan: PlanTier;
  requestedPlan: Exclude<PlanTier, 'free'>;
  promo?: Parameters<typeof computeServerPlanPricing>[0]['promo'];
  isRenewal?: boolean;
  nowMs?: number;
  ledgerFilePath?: string | null;
}): Promise<RazorpayOrderRecord> {
  const nowMs = params.nowMs ?? Date.now();
  const pricing = computeServerPlanPricing({
    plan: params.requestedPlan,
    promo: params.promo,
    nowMs,
  });

  const shortUid = params.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'user';
  const receipt = `amp_${params.requestedPlan}_${shortUid}_${nowMs.toString(36)}`.slice(0, 40);

  const notes: Record<string, string> = {
    uid: params.uid,
    userEmail: params.userEmail.slice(0, 120),
    requestedPlan: params.requestedPlan,
    currentPlan: params.currentPlan,
    isRenewal: params.isRenewal ? 'true' : 'false',
    mode: params.mode,
    ...(pricing.promoEvaluation.appliedCode
      ? { promoCode: pricing.promoEvaluation.appliedCode }
      : {}),
  };

  const remoteOrder = await params.client.orders.create({
    amount: pricing.amountPaise,
    currency: 'INR',
    receipt,
    notes,
  });

  const record: RazorpayOrderRecord = {
    id: remoteOrder.id,
    orderId: remoteOrder.id,
    receipt,
    uid: params.uid,
    userEmail: params.userEmail,
    userName: params.userName,
    ...(params.userPhone ? { userPhone: params.userPhone } : {}),
    currentPlan: params.currentPlan,
    requestedPlan: params.requestedPlan,
    baseAmountInr: pricing.baseAmountInr,
    discountPercent: pricing.promoEvaluation.discountPercent,
    discountAmountInr: pricing.promoEvaluation.discountAmountInr,
    finalAmountInr: pricing.promoEvaluation.finalAmountInr,
    amountPaise: pricing.amountPaise,
    currency: 'INR',
    ...(pricing.promoEvaluation.appliedCode
      ? { promoCode: pricing.promoEvaluation.appliedCode }
      : {}),
    gateway: 'razorpay',
    mode: params.mode,
    status: 'created',
    signatureVerified: false,
    subscriptionActivated: false,
    notes,
    createdAt: nowMs,
    updatedAt: nowMs,
  };

  params.ledgerStore.orders[record.orderId] = record;
  if (params.ledgerFilePath !== null) {
    saveRazorpayStore(
      params.ledgerStore,
      params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
    );
  }
  return record;
}

export function activateSubscriptionForVerifiedOrder(params: {
  subscriptionStore: SubscriptionUsageStore;
  order: RazorpayOrderRecord;
  nowMs?: number;
  subscriptionFilePath?: string | null;
}): {
  action: 'activated' | 'renewed' | 'upgraded';
  expiresAt: number;
  billingCycleStart: number;
  billingCycleEnd: number;
} {
  const nowMs = params.nowMs ?? Date.now();
  const prev = params.subscriptionStore.privateUsers[params.order.uid];
  const prevPlan: PlanTier = prev?.activePlan ?? params.order.currentPlan ?? 'free';
  const prevExpiresAt = prev?.subscriptionExpiresAt ?? 0;

  // Determine renewal vs upgrade vs fresh activation
  const hasActivePaidTime =
    prevPlan !== 'free' && typeof prevExpiresAt === 'number' && prevExpiresAt > nowMs;

  let action: 'activated' | 'renewed' | 'upgraded' = 'activated';
  let nextExpiresAt = nowMs + SUBSCRIPTION_BILLING_PERIOD_MS;

  if (hasActivePaidTime && prevPlan === params.order.requestedPlan) {
    action = 'renewed';
    nextExpiresAt = prevExpiresAt + SUBSCRIPTION_BILLING_PERIOD_MS;
  } else if (hasActivePaidTime && prevPlan === 'pro' && params.order.requestedPlan === 'ultra') {
    action = 'upgraded';
    // Preserve remaining value on immediate Ultra Pro upgrade by giving full 30 days from now
    nextExpiresAt = nowMs + SUBSCRIPTION_BILLING_PERIOD_MS;
  }

  const cycleStart = nowMs;
  const cycleEnd = nowMs + SUBSCRIPTION_BILLING_PERIOD_MS;
  const nextMonthlyKey = resolveCycleUsageKey(
    params.order.requestedPlan,
    cycleStart,
    nowMs
  );

  params.subscriptionStore.privateUsers[params.order.uid] = {
    uid: params.order.uid,
    activePlan: params.order.requestedPlan,
    subscriptionStatus: 'active',
    subscriptionStartedAt: nowMs,
    subscriptionExpiresAt: nextExpiresAt,
    billingCycleStart: cycleStart,
    billingCycleEnd: cycleEnd,
    lastSubscriptionPlan: prevPlan,
    verifiedSource: 'razorpay_server',
    verifiedOrderId: params.order.orderId,
    verifiedPaymentId: params.order.paymentId,
    dailyUsageDate: prev?.dailyUsageDate || '',
    dailyMessagesUsed: prev?.dailyMessagesUsed || 0,
    monthlyUsageKey: nextMonthlyKey,
    monthlyMessagesUsed: 0,
    updatedAt: nowMs,
  };

  if (params.subscriptionFilePath !== null) {
    saveSubscriptionStore(
      params.subscriptionStore,
      params.subscriptionFilePath || undefined
    );
  }

  return {
    action,
    expiresAt: nextExpiresAt,
    billingCycleStart: cycleStart,
    billingCycleEnd: cycleEnd,
  };
}

export async function finalizeVerifiedRazorpayPayment(params: {
  ledgerStore: RazorpayLedgerStore;
  subscriptionStore: SubscriptionUsageStore;
  orderId: string;
  paymentId: string;
  signature?: string;
  keySecret: string;
  client: RazorpayClientLike | null;
  skipSignatureCheck?: boolean;
  webhookEventId?: string;
  expectedUid?: string;
  nowMs?: number;
  ledgerFilePath?: string | null;
  subscriptionFilePath?: string | null;
}): Promise<
  | {
      ok: true;
      alreadyProcessed: boolean;
      order: RazorpayOrderRecord;
      activation: {
        action: 'activated' | 'renewed' | 'upgraded';
        expiresAt: number;
      };
    }
  | {
      ok: false;
      status: number;
      error: string;
    }
> {
  const nowMs = params.nowMs ?? Date.now();
  const cleanOrderId = params.orderId.trim();
  const cleanPaymentId = params.paymentId.trim();

  const order = params.ledgerStore.orders[cleanOrderId];
  if (!order) {
    return {
      ok: false,
      status: 404,
      error: 'Payment order not found on server. Please initiate a fresh checkout.',
    };
  }

  if (params.expectedUid && order.uid !== params.expectedUid) {
    return {
      ok: false,
      status: 403,
      error: 'Order does not belong to the authenticated account.',
    };
  }

  // Idempotent return if this exact order & payment was already verified and activated
  if (
    order.status === 'paid' &&
    order.subscriptionActivated &&
    (!order.paymentId || order.paymentId === cleanPaymentId)
  ) {
    if (params.webhookEventId) {
      const evIds = new Set(order.webhookEventIds || []);
      evIds.add(params.webhookEventId);
      order.webhookConfirmed = true;
      order.webhookEventIds = [...evIds];
      order.updatedAt = nowMs;
      if (params.ledgerFilePath !== null) {
        saveRazorpayStore(
          params.ledgerStore,
          params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
        );
      }
    }
    return {
      ok: true,
      alreadyProcessed: true,
      order,
      activation: {
        action: order.subscriptionAction || 'activated',
        expiresAt:
          order.subscriptionExpiresAt || nowMs + SUBSCRIPTION_BILLING_PERIOD_MS,
      },
    };
  }

  // Reject if a different paymentId already paid this order or if already refunded
  if (order.status === 'refunded') {
    return {
      ok: false,
      status: 409,
      error: 'This payment order has already been refunded.',
    };
  }
  if (
    order.status === 'paid' &&
    order.paymentId &&
    order.paymentId !== cleanPaymentId
  ) {
    return {
      ok: false,
      status: 409,
      error: 'Order was already fulfilled by another verified payment.',
    };
  }

  if (!params.skipSignatureCheck) {
    const sigOk = verifyCheckoutSignature({
      orderId: cleanOrderId,
      paymentId: cleanPaymentId,
      signature: params.signature || '',
      keySecret: params.keySecret,
    });
    if (!sigOk) {
      order.status = 'failed';
      order.signatureVerified = false;
      order.failureCode = 'INVALID_SIGNATURE';
      order.failureReason = 'Razorpay HMAC-SHA256 payment signature verification failed.';
      order.updatedAt = nowMs;
      if (params.ledgerFilePath !== null) {
        saveRazorpayStore(
          params.ledgerStore,
          params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
        );
      }
      return {
        ok: false,
        status: 400,
        error: 'Payment signature verification failed. Subscription was not activated.',
      };
    }
  }

  // Cross-check payment directly with Razorpay API when client is available
  let paymentMethod = order.paymentMethod;
  let paymentEmail = order.paymentEmail;
  let paymentContact = order.paymentContact;

  if (params.client) {
    try {
      const remotePayment = await params.client.payments.fetch(cleanPaymentId);
      const remoteAmount = Number(remotePayment.amount);
      const remoteCurrency = (remotePayment.currency || 'INR').toUpperCase();
      const remoteStatus = (remotePayment.status || '').toLowerCase();

      if (remotePayment.order_id && remotePayment.order_id !== cleanOrderId) {
        return {
          ok: false,
          status: 400,
          error: 'Payment ID does not match the created Razorpay Order ID.',
        };
      }
      if (remoteCurrency !== 'INR' || remoteAmount !== order.amountPaise) {
        return {
          ok: false,
          status: 400,
          error: `Payment amount mismatch (expected ₹${order.finalAmountInr}).`,
        };
      }

      if (remoteStatus === 'authorized' && typeof params.client.payments.capture === 'function') {
        try {
          await params.client.payments.capture(cleanPaymentId, order.amountPaise, 'INR');
        } catch (capErr) {
          console.warn('[Razorpay] Payment capture note:', capErr);
        }
      } else if (remoteStatus !== 'captured' && remoteStatus !== 'authorized') {
        order.status = remoteStatus === 'failed' ? 'failed' : 'attempted';
        order.failureCode = remotePayment.error_code || remoteStatus.toUpperCase();
        order.failureReason =
          remotePayment.error_reason ||
          remotePayment.error_description ||
          `Payment is in "${remoteStatus}" state and has not been captured.`;
        order.updatedAt = nowMs;
        if (params.ledgerFilePath !== null) {
          saveRazorpayStore(
            params.ledgerStore,
            params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
          );
        }
        return {
          ok: false,
          status: 402,
          error: order.failureReason,
        };
      }

      paymentMethod = remotePayment.method || paymentMethod;
      paymentEmail = remotePayment.email || paymentEmail;
      paymentContact = remotePayment.contact || paymentContact;
    } catch (fetchErr) {
      // Only proceed if HMAC signature already cryptographically verified above and network failed transiently?
      // Better: fail safely unless this was a verified webhook event already signed by Razorpay!
      if (!params.skipSignatureCheck) {
        return {
          ok: false,
          status: 502,
          error:
            fetchErr instanceof Error
              ? `Unable to confirm payment status with Razorpay API: ${fetchErr.message}`
              : 'Unable to confirm payment status with Razorpay API.',
        };
      }
    }
  }

  order.paymentId = cleanPaymentId;
  order.signatureVerified = true;
  order.status = 'paid';
  order.paymentMethod = paymentMethod;
  order.paymentEmail = paymentEmail;
  order.paymentContact = paymentContact;
  order.failureCode = undefined;
  order.failureReason = undefined;
  order.failureDescription = undefined;
  order.cancellationReason = undefined;
  order.paidAt = order.paidAt || nowMs;
  order.updatedAt = nowMs;
  if (params.webhookEventId) {
    const evIds = new Set(order.webhookEventIds || []);
    evIds.add(params.webhookEventId);
    order.webhookConfirmed = true;
    order.webhookEventIds = [...evIds];
  }

  const activation = activateSubscriptionForVerifiedOrder({
    subscriptionStore: params.subscriptionStore,
    order,
    nowMs,
    subscriptionFilePath: params.subscriptionFilePath,
  });

  order.subscriptionActivated = true;
  order.subscriptionAction = activation.action;
  order.subscriptionExpiresAt = activation.expiresAt;

  if (params.ledgerFilePath !== null) {
    saveRazorpayStore(
      params.ledgerStore,
      params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
    );
  }

  return {
    ok: true,
    alreadyProcessed: false,
    order,
    activation: {
      action: activation.action,
      expiresAt: activation.expiresAt,
    },
  };
}

export function recordOrderFailureOrCancellation(params: {
  ledgerStore: RazorpayLedgerStore;
  orderId: string;
  uid?: string;
  outcome: 'failed' | 'cancelled';
  paymentId?: string;
  errorCode?: string;
  errorReason?: string;
  errorDescription?: string;
  nowMs?: number;
  ledgerFilePath?: string | null;
}): { ok: boolean; order?: RazorpayOrderRecord; error?: string } {
  const nowMs = params.nowMs ?? Date.now();
  const order = params.ledgerStore.orders[params.orderId.trim()];
  if (!order) {
    return { ok: false, error: 'Order not found.' };
  }
  if (params.uid && order.uid !== params.uid) {
    return { ok: false, error: 'Unauthorized order update.' };
  }
  // Never downgrade an already paid/refunded order
  if (order.status === 'paid' || order.status === 'refunded') {
    return { ok: true, order };
  }

  order.status = params.outcome;
  if (params.paymentId) {
    order.paymentId = params.paymentId.trim();
  }
  if (params.outcome === 'failed') {
    order.failureCode = (params.errorCode || 'PAYMENT_FAILED').slice(0, 80);
    order.failureReason = (
      params.errorReason || 'Payment failed during checkout.'
    ).slice(0, 240);
    if (params.errorDescription) {
      order.failureDescription = params.errorDescription.slice(0, 320);
    }
  } else {
    order.cancellationReason = (
      params.errorReason || 'User dismissed Razorpay checkout before completing payment.'
    ).slice(0, 240);
  }
  order.updatedAt = nowMs;

  if (params.ledgerFilePath !== null) {
    saveRazorpayStore(
      params.ledgerStore,
      params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
    );
  }
  return { ok: true, order };
}

export interface RazorpayWebhookPayload {
  event?: string;
  created_at?: number;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        method?: string;
        email?: string;
        contact?: string;
        error_code?: string;
        error_reason?: string;
        error_description?: string;
      };
    };
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        currency?: string;
        status?: string;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        status?: string;
      };
    };
  };
}

export async function processRazorpayWebhookEvent(params: {
  ledgerStore: RazorpayLedgerStore;
  subscriptionStore: SubscriptionUsageStore;
  rawBody: Buffer | string;
  signatureHeader: string;
  eventIdHeader?: string;
  creds: ResolvedRazorpayCredentials;
  client: RazorpayClientLike | null;
  nowMs?: number;
  ledgerFilePath?: string | null;
  subscriptionFilePath?: string | null;
}): Promise<{
  ok: boolean;
  status: number;
  duplicate?: boolean;
  eventRecord: RazorpayWebhookEventRecord;
  error?: string;
}> {
  const nowMs = params.nowMs ?? Date.now();
  const rawString = Buffer.isBuffer(params.rawBody)
    ? params.rawBody.toString('utf8')
    : params.rawBody;

  let parsed: RazorpayWebhookPayload = {};
  try {
    parsed = JSON.parse(rawString) as RazorpayWebhookPayload;
  } catch {
    const badRecord: RazorpayWebhookEventRecord = {
      id: `wh_invalid_${nowMs}`,
      eventId: params.eventIdHeader || `wh_invalid_${nowMs}`,
      eventType: 'invalid_json',
      mode: params.creds.mode,
      signatureValid: false,
      processed: false,
      outcome: 'Invalid JSON webhook body',
      receivedAt: nowMs,
    };
    return {
      ok: false,
      status: 400,
      eventRecord: badRecord,
      error: 'Invalid JSON payload.',
    };
  }

  const eventType = (parsed.event || 'unknown').trim();
  const paymentEntity = parsed.payload?.payment?.entity;
  const orderEntity = parsed.payload?.order?.entity;
  const refundEntity = parsed.payload?.refund?.entity;

  const orderId = paymentEntity?.order_id || orderEntity?.id;
  const paymentId = paymentEntity?.id || refundEntity?.payment_id;
  const refundId = refundEntity?.id;

  const fallbackDigest = crypto
    .createHash('sha256')
    .update(rawString)
    .digest('hex')
    .slice(0, 16);
  const eventId =
    (params.eventIdHeader || '').trim() ||
    `${eventType}:${orderId || paymentId || refundId || fallbackDigest}`;

  // Signature verification MUST succeed using configured webhook secret
  const sigValid = verifyWebhookSignature({
    rawBody: params.rawBody,
    signatureHeader: params.signatureHeader,
    webhookSecret: params.creds.webhookSecret,
  });

  if (!sigValid) {
    const rejectedRecord: RazorpayWebhookEventRecord = {
      id: `wh_sigfail_${nowMs}_${fallbackDigest}`,
      eventId,
      eventType,
      mode: params.creds.mode,
      orderId,
      paymentId,
      refundId,
      signatureValid: false,
      processed: false,
      outcome: 'Rejected: Invalid or missing X-Razorpay-Signature',
      receivedAt: nowMs,
    };
    params.ledgerStore.webhookEvents[rejectedRecord.id] = rejectedRecord;
    if (params.ledgerFilePath !== null) {
      saveRazorpayStore(
        params.ledgerStore,
        params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
      );
    }
    return {
      ok: false,
      status: 400,
      eventRecord: rejectedRecord,
      error: 'Invalid Razorpay webhook signature.',
    };
  }

  // Deduplicate identical webhook event deliveries
  const existingEvent = params.ledgerStore.webhookEvents[eventId];
  if (existingEvent && existingEvent.processed) {
    return {
      ok: true,
      status: 200,
      duplicate: true,
      eventRecord: {
        ...existingEvent,
        duplicateIgnored: true,
        outcome: `Duplicate ignored (${existingEvent.outcome})`,
      },
    };
  }

  let outcome = `Recorded ${eventType}`;
  let errorMessage: string | undefined;

  if (
    (eventType === 'payment.captured' ||
      eventType === 'payment.authorized' ||
      eventType === 'order.paid') &&
    orderId &&
    paymentId
  ) {
    const finalized = await finalizeVerifiedRazorpayPayment({
      ledgerStore: params.ledgerStore,
      subscriptionStore: params.subscriptionStore,
      orderId,
      paymentId,
      keySecret: params.creds.keySecret,
      client: params.client,
      skipSignatureCheck: true,
      webhookEventId: eventId,
      nowMs,
      ledgerFilePath: params.ledgerFilePath,
      subscriptionFilePath: params.subscriptionFilePath,
    });
    if (finalized.ok) {
      if (paymentEntity?.method) finalized.order.paymentMethod = paymentEntity.method;
      if (paymentEntity?.email) finalized.order.paymentEmail = paymentEntity.email;
      if (paymentEntity?.contact) finalized.order.paymentContact = paymentEntity.contact;
      outcome = finalized.alreadyProcessed
        ? `Webhook confirmed existing paid order (${finalized.order.requestedPlan})`
        : `Subscription ${finalized.activation.action} via webhook (${finalized.order.requestedPlan})`;
    } else {
      outcome = `Webhook verify skipped/failed: ${finalized.error}`;
      errorMessage = finalized.error;
    }
  } else if (eventType === 'payment.failed' && orderId) {
    recordOrderFailureOrCancellation({
      ledgerStore: params.ledgerStore,
      orderId,
      outcome: 'failed',
      paymentId,
      errorCode: paymentEntity?.error_code,
      errorReason: paymentEntity?.error_reason,
      errorDescription: paymentEntity?.error_description,
      nowMs,
      ledgerFilePath: params.ledgerFilePath,
    });
    outcome = `Marked order ${orderId} failed (${paymentEntity?.error_reason || 'payment.failed'})`;
  } else if (
    (eventType === 'refund.processed' || eventType === 'refund.created') &&
    paymentId
  ) {
    const matchedOrder = Object.values(params.ledgerStore.orders).find(
      (o) => o.paymentId === paymentId
    );
    if (matchedOrder) {
      matchedOrder.status = 'refunded';
      matchedOrder.refundId = refundId || matchedOrder.refundId;
      matchedOrder.refundAmountInr =
        typeof refundEntity?.amount === 'number'
          ? Math.round(refundEntity.amount / 100)
          : matchedOrder.finalAmountInr;
      matchedOrder.refundStatus =
        eventType === 'refund.processed' ? 'processed' : 'pending';
      matchedOrder.refundedAt = matchedOrder.refundedAt || nowMs;
      matchedOrder.updatedAt = nowMs;

      // Revert user subscription if their active subscription came from this refunded order
      const subUser = params.subscriptionStore.privateUsers[matchedOrder.uid];
      if (subUser && subUser.verifiedOrderId === matchedOrder.orderId) {
        subUser.lastSubscriptionPlan = subUser.activePlan;
        subUser.activePlan = 'free';
        subUser.subscriptionStatus = 'cancelled';
        subUser.subscriptionExpiresAt = null;
        subUser.billingCycleStart = null;
        subUser.billingCycleEnd = null;
        subUser.updatedAt = nowMs;
        if (params.subscriptionFilePath !== null) {
          saveSubscriptionStore(
            params.subscriptionStore,
            params.subscriptionFilePath || undefined
          );
        }
      }
      outcome = `Processed ${eventType} for order ${matchedOrder.orderId}`;
    } else {
      outcome = `Refund event received for untracked payment ${paymentId}`;
    }
  }

  const eventRecord: RazorpayWebhookEventRecord = {
    id: eventId,
    eventId,
    eventType,
    mode: params.creds.mode,
    orderId,
    paymentId,
    refundId,
    signatureValid: true,
    processed: true,
    outcome,
    ...(errorMessage ? { errorMessage } : {}),
    receivedAt: nowMs,
  };
  params.ledgerStore.webhookEvents[eventId] = eventRecord;

  if (params.ledgerFilePath !== null) {
    saveRazorpayStore(
      params.ledgerStore,
      params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
    );
  }

  return {
    ok: true,
    status: 200,
    eventRecord,
  };
}

export async function reconcileOrderWithRazorpay(params: {
  ledgerStore: RazorpayLedgerStore;
  subscriptionStore: SubscriptionUsageStore;
  orderId: string;
  keySecret: string;
  client: RazorpayClientLike;
  nowMs?: number;
  ledgerFilePath?: string | null;
  subscriptionFilePath?: string | null;
}): Promise<{ ok: boolean; order?: RazorpayOrderRecord; detail: string; error?: string }> {
  const nowMs = params.nowMs ?? Date.now();
  const order = params.ledgerStore.orders[params.orderId.trim()];
  if (!order) {
    return { ok: false, detail: 'Order not found.', error: 'Order not found.' };
  }

  const paymentsResp = await params.client.orders.fetchPayments(order.orderId);
  const items = Array.isArray(paymentsResp?.items) ? paymentsResp.items : [];
  if (items.length === 0) {
    return {
      ok: true,
      order,
      detail: 'No Razorpay payment attempts recorded yet for this order.',
    };
  }

  const captured = items.find(
    (p) => p.status === 'captured' || p.status === 'authorized'
  );
  if (captured) {
    const res = await finalizeVerifiedRazorpayPayment({
      ledgerStore: params.ledgerStore,
      subscriptionStore: params.subscriptionStore,
      orderId: order.orderId,
      paymentId: captured.id,
      keySecret: params.keySecret,
      client: params.client,
      skipSignatureCheck: true,
      nowMs,
      ledgerFilePath: params.ledgerFilePath,
      subscriptionFilePath: params.subscriptionFilePath,
    });
    if (res.ok) {
      return {
        ok: true,
        order: res.order,
        detail: res.alreadyProcessed
          ? `Order confirmed paid (${captured.id}).`
          : `Reconciled captured payment (${captured.id}) and activated ${res.order.requestedPlan.toUpperCase()}.`,
      };
    }
    return { ok: false, order, detail: res.error, error: res.error };
  }

  const failed = items[0];
  if (failed && failed.status === 'failed') {
    recordOrderFailureOrCancellation({
      ledgerStore: params.ledgerStore,
      orderId: order.orderId,
      outcome: 'failed',
      paymentId: failed.id,
      errorCode: failed.error_code || undefined,
      errorReason: failed.error_reason || undefined,
      errorDescription: failed.error_description || undefined,
      nowMs,
      ledgerFilePath: params.ledgerFilePath,
    });
    return {
      ok: true,
      order,
      detail: `Latest Razorpay attempt (${failed.id}) failed: ${failed.error_reason || 'Failed'}.`,
    };
  }

  return {
    ok: true,
    order,
    detail: `Latest Razorpay payment status: ${failed?.status || order.status}.`,
  };
}

export async function issueRefundForRazorpayOrder(params: {
  ledgerStore: RazorpayLedgerStore;
  subscriptionStore: SubscriptionUsageStore;
  orderId: string;
  adminEmail: string;
  reason?: string;
  client: RazorpayClientLike;
  nowMs?: number;
  ledgerFilePath?: string | null;
  subscriptionFilePath?: string | null;
}): Promise<{ ok: boolean; status: number; order?: RazorpayOrderRecord; error?: string }> {
  const nowMs = params.nowMs ?? Date.now();
  const order = params.ledgerStore.orders[params.orderId.trim()];
  if (!order) {
    return { ok: false, status: 404, error: 'Razorpay order not found.' };
  }
  if (order.status === 'refunded') {
    return { ok: false, status: 409, error: 'Order is already refunded.' };
  }
  if (order.status !== 'paid' || !order.paymentId) {
    return {
      ok: false,
      status: 400,
      error: 'Only paid orders with a captured Razorpay payment ID can be refunded.',
    };
  }

  const refundResp = await params.client.payments.refund(order.paymentId, {
    amount: order.amountPaise,
    notes: {
      reason: (params.reason || 'Admin issued refund').slice(0, 120),
      adminEmail: params.adminEmail.slice(0, 120),
      orderId: order.orderId,
    },
  });

  order.status = 'refunded';
  order.refundId = refundResp.id;
  order.refundAmountInr =
    typeof refundResp.amount === 'number'
      ? Math.round(refundResp.amount / 100)
      : order.finalAmountInr;
  order.refundStatus =
    refundResp.status === 'processed' ? 'processed' : 'pending';
  order.refundedAt = nowMs;
  order.refundedBy = params.adminEmail;
  order.updatedAt = nowMs;

  const subUser = params.subscriptionStore.privateUsers[order.uid];
  if (subUser && subUser.verifiedOrderId === order.orderId) {
    subUser.lastSubscriptionPlan = subUser.activePlan;
    subUser.activePlan = 'free';
    subUser.subscriptionStatus = 'cancelled';
    subUser.subscriptionExpiresAt = null;
    subUser.billingCycleStart = null;
    subUser.billingCycleEnd = null;
    subUser.updatedAt = nowMs;
    if (params.subscriptionFilePath !== null) {
      saveSubscriptionStore(
        params.subscriptionStore,
        params.subscriptionFilePath || undefined
      );
    }
  }

  if (params.ledgerFilePath !== null) {
    saveRazorpayStore(
      params.ledgerStore,
      params.ledgerFilePath || DEFAULT_RAZORPAY_STORE_FILE
    );
  }

  return { ok: true, status: 200, order };
}

export function buildAdminRazorpayMetrics(params: {
  ledgerStore: RazorpayLedgerStore;
  search?: string;
  statusFilter?: RazorpayOrderStatus | 'all';
  planFilter?: 'all' | 'pro' | 'ultra';
  modeFilter?: 'all' | PaymentGatewayMode;
  dateFromMs?: number;
  dateToMs?: number;
}) {
  const allOrders = Object.values(params.ledgerStore.orders).sort(
    (a, b) => b.createdAt - a.createdAt
  );
  const allWebhooks = Object.values(params.ledgerStore.webhookEvents).sort(
    (a, b) => b.receivedAt - a.receivedAt
  );

  let successfulCount = 0;
  let failedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let refundedCount = 0;
  let totalRevenueInr = 0;
  let refundedAmountInr = 0;
  let proPaidCount = 0;
  let ultraPaidCount = 0;

  for (const o of allOrders) {
    if (o.status === 'paid') {
      successfulCount += 1;
      totalRevenueInr += o.finalAmountInr;
      if (o.requestedPlan === 'pro') proPaidCount += 1;
      if (o.requestedPlan === 'ultra') ultraPaidCount += 1;
    } else if (o.status === 'failed') {
      failedCount += 1;
    } else if (o.status === 'cancelled') {
      cancelledCount += 1;
    } else if (o.status === 'refunded') {
      refundedCount += 1;
      refundedAmountInr += o.refundAmountInr ?? o.finalAmountInr;
    } else {
      pendingCount += 1;
    }
  }

  const q = (params.search || '').trim().toLowerCase();
  const filteredOrders = allOrders.filter((o) => {
    if (params.statusFilter && params.statusFilter !== 'all' && o.status !== params.statusFilter) {
      return false;
    }
    if (params.planFilter && params.planFilter !== 'all' && o.requestedPlan !== params.planFilter) {
      return false;
    }
    if (params.modeFilter && params.modeFilter !== 'all' && o.mode !== params.modeFilter) {
      return false;
    }
    if (typeof params.dateFromMs === 'number' && o.createdAt < params.dateFromMs) {
      return false;
    }
    if (typeof params.dateToMs === 'number' && o.createdAt > params.dateToMs) {
      return false;
    }
    if (!q) return true;
    return (
      o.orderId.toLowerCase().includes(q) ||
      (o.paymentId || '').toLowerCase().includes(q) ||
      o.uid.toLowerCase().includes(q) ||
      o.userEmail.toLowerCase().includes(q) ||
      o.userName.toLowerCase().includes(q) ||
      (o.promoCode || '').toLowerCase().includes(q)
    );
  });

  return {
    summary: {
      totalOrders: allOrders.length,
      successfulCount,
      failedCount,
      pendingCount,
      cancelledCount,
      refundedCount,
      totalRevenueInr,
      refundedAmountInr,
      netRevenueInr: Math.max(0, totalRevenueInr - refundedAmountInr),
      proPaidCount,
      ultraPaidCount,
    },
    orders: filteredOrders,
    webhookEvents: allWebhooks.slice(0, 100),
  };
}
