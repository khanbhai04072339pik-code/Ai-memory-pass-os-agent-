import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  PLAN_CATALOG,
  PERMANENT_PAID_MONTHLY_QUOTAS,
  PERMANENT_PLAN_PRICES_INR,
  SUBSCRIPTION_BILLING_PERIOD_MS,
} from '../src/lib/plans.ts';
import type {
  PlanTier,
  QuotaLimitScope,
  QuotaSettingsConfig,
  SubscriptionHistoryAction,
  SubscriptionStatus,
  SubscriptionUsageSnapshot,
} from '../src/types.ts';
import { trackServerFirebaseRestOp } from './firebaseUsageService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_SUBSCRIPTION_STORE_FILE = path.resolve(
  __dirname,
  '..',
  '.subscription-usage-store.json'
);

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface ServerQuotaPolicy {
  enforced: boolean;
  limitScope: QuotaLimitScope;
  freeLimit: number;
  proLimit: number;
  ultraLimit: number;
  freeDailyLimit: number;
  freeMonthlyLimit: number;
  proMonthlyLimit: number;
  ultraMonthlyLimit: number;
  updatedAt: number;
}

export interface PersistedUserUsageRecord {
  uid: string;
  activePlan: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  subscriptionStartedAt: number | null;
  subscriptionExpiresAt: number | null;
  billingCycleStart: number | null;
  billingCycleEnd: number | null;
  lastSubscriptionPlan?: PlanTier;
  verifiedSource?: 'razorpay_server' | 'admin_panel';
  verifiedOrderId?: string;
  verifiedPaymentId?: string;
  dailyUsageDate: string;
  dailyMessagesUsed: number;
  monthlyUsageKey: string;
  monthlyMessagesUsed: number;
  updatedAt: number;
}

export interface FirestoreUserSubscriptionDoc {
  uid: string;
  email?: string;
  activePlan: PlanTier;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionStartedAt?: number;
  subscriptionExpiresAt?: number;
  billingCycleStart?: number;
  billingCycleEnd?: number;
  lastSubscriptionPlan?: PlanTier;
  dailyUsageDate?: string;
  dailyMessagesUsed?: number;
  monthlyUsageKey?: string;
  monthlyMessagesUsed?: number;
  walletMessageCredits: number;
  walletMessagesConsumed: number;
  isSuspended: boolean;
  suspendedReason?: string;
  updatedAt?: number;
}

export interface EffectiveUserSubscription {
  uid: string;
  activePlan: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  subscriptionStartedAt: number | null;
  subscriptionExpiresAt: number | null;
  billingCycleStart: number | null;
  billingCycleEnd: number | null;
  lastSubscriptionPlan?: PlanTier;
  expiredRevertedFrom: PlanTier | null;
  walletCreditsRemaining: number;
  isSuspended: boolean;
  suspendedReason?: string;
}

export interface SubscriptionUsageStore {
  privateUsers: Record<string, PersistedUserUsageRecord>;
}

export function getIstDateKey(nowMs = Date.now()): string {
  return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function getIstMonthKey(nowMs = Date.now()): string {
  return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 7);
}

export function getNextIstMidnightIso(nowMs = Date.now()): string {
  const istNow = new Date(nowMs + IST_OFFSET_MS);
  const nextMidnightIst = Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth(),
    istNow.getUTCDate() + 1,
    0,
    0,
    0,
    0
  );
  return new Date(nextMidnightIst - IST_OFFSET_MS).toISOString();
}

export function getNextIstMonthStartIso(nowMs = Date.now()): string {
  const istNow = new Date(nowMs + IST_OFFSET_MS);
  const nextMonthIst = Date.UTC(
    istNow.getUTCFullYear(),
    istNow.getUTCMonth() + 1,
    1,
    0,
    0,
    0,
    0
  );
  return new Date(nextMonthIst - IST_OFFSET_MS).toISOString();
}

export function createDefaultServerQuotaPolicy(): ServerQuotaPolicy {
  return {
    enforced: true,
    limitScope: 'daily',
    freeLimit: 10,
    proLimit: PERMANENT_PAID_MONTHLY_QUOTAS.pro,
    ultraLimit: PERMANENT_PAID_MONTHLY_QUOTAS.ultra,
    freeDailyLimit: 10,
    freeMonthlyLimit: 100,
    proMonthlyLimit: PERMANENT_PAID_MONTHLY_QUOTAS.pro,
    ultraMonthlyLimit: PERMANENT_PAID_MONTHLY_QUOTAS.ultra,
    updatedAt: 0,
  };
}

export function normalizeServerQuotaPolicy(
  raw: unknown,
  fallback?: ServerQuotaPolicy
): ServerQuotaPolicy | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const base = fallback ?? createDefaultServerQuotaPolicy();

  const clampCount = (val: unknown, defVal: number) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return defVal;
    return Math.max(1, Math.min(10000, Math.round(n)));
  };

  const freeDailyLimit = clampCount(
    obj.freeDailyLimit ?? obj.freeLimit,
    base.freeDailyLimit
  );
  const freeMonthlyLimit = Math.max(
    freeDailyLimit,
    clampCount(obj.freeMonthlyLimit, base.freeMonthlyLimit)
  );
  // Pro (100/billing month) and Ultra Pro (250/billing month) remain canonical defaults
  const proMonthlyLimit = clampCount(
    obj.proMonthlyLimit ?? obj.proLimit,
    PERMANENT_PAID_MONTHLY_QUOTAS.pro
  );
  const ultraMonthlyLimit = clampCount(
    obj.ultraMonthlyLimit ?? obj.ultraLimit,
    PERMANENT_PAID_MONTHLY_QUOTAS.ultra
  );

  const scope: QuotaLimitScope =
    obj.limitScope === 'monthly' ||
    obj.limitScope === 'hourly' ||
    obj.limitScope === 'session'
      ? obj.limitScope
      : 'daily';

  return {
    enforced: typeof obj.enforced === 'boolean' ? obj.enforced : true,
    limitScope: scope,
    freeLimit: freeDailyLimit,
    proLimit: proMonthlyLimit,
    ultraLimit: ultraMonthlyLimit,
    freeDailyLimit,
    freeMonthlyLimit,
    proMonthlyLimit,
    ultraMonthlyLimit,
    updatedAt: Number(obj.updatedAt) || 0,
  };
}

export function loadSubscriptionStore(
  filePath = DEFAULT_SUBSCRIPTION_STORE_FILE
): SubscriptionUsageStore {
  try {
    if (!fs.existsSync(filePath)) {
      return { privateUsers: {} };
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as {
      privateUsers?: Record<string, PersistedUserUsageRecord>;
    };
    return {
      privateUsers:
        parsed && parsed.privateUsers && typeof parsed.privateUsers === 'object'
          ? parsed.privateUsers
          : {},
    };
  } catch {
    return { privateUsers: {} };
  }
}

export function saveSubscriptionStore(
  store: SubscriptionUsageStore,
  filePath = DEFAULT_SUBSCRIPTION_STORE_FILE
): void {
  try {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.warn('[SubscriptionStore] Unable to persist usage store:', err);
  }
}

export function resolveCycleUsageKey(
  plan: PlanTier,
  billingCycleStart: number | null,
  nowMs = Date.now()
): string {
  if (plan === 'free') {
    return `free_${getIstMonthKey(nowMs)}`;
  }
  if (billingCycleStart && billingCycleStart > 0) {
    return `${plan}_cycle_${billingCycleStart}`;
  }
  return `${plan}_${getIstMonthKey(nowMs)}`;
}

export function resolveEffectiveSubscription(params: {
  uid: string;
  firestoreDoc?: FirestoreUserSubscriptionDoc | null;
  storedRecord?: PersistedUserUsageRecord | null;
  nowMs?: number;
}): EffectiveUserSubscription {
  const nowMs = params.nowMs ?? Date.now();
  const fsDoc = params.firestoreDoc ?? null;
  const cached = params.storedRecord ?? null;

  // On Starter Tier Firebase, client Firestore docs stay 'free' until an Admin syncs them.
  // Preserve an active server-verified Razorpay subscription unless Firestore was explicitly updated later (e.g. Admin downgrade).
  const hasActiveVerifiedRazorpay =
    Boolean(cached) &&
    cached!.verifiedSource === 'razorpay_server' &&
    cached!.activePlan !== 'free' &&
    cached!.subscriptionStatus === 'active' &&
    (!cached!.subscriptionExpiresAt || cached!.subscriptionExpiresAt > nowMs);

  const fsExplicitlyOverrodeAfterVerification =
    Boolean(fsDoc) &&
    typeof fsDoc?.updatedAt === 'number' &&
    typeof cached?.updatedAt === 'number' &&
    fsDoc.updatedAt > cached.updatedAt + 3000 &&
    (fsDoc.activePlan === 'free' || fsDoc.subscriptionStatus === 'cancelled');

  const preferCachedRazorpay =
    hasActiveVerifiedRazorpay &&
    !fsExplicitlyOverrodeAfterVerification &&
    (!fsDoc || fsDoc.activePlan === 'free');

  let activePlan: PlanTier = preferCachedRazorpay
    ? cached!.activePlan
    : fsDoc?.activePlan ?? cached?.activePlan ?? 'free';
  let subscriptionStatus: SubscriptionStatus = preferCachedRazorpay
    ? cached!.subscriptionStatus
    : fsDoc?.subscriptionStatus ??
      cached?.subscriptionStatus ??
      (activePlan === 'free' ? 'free' : 'active');
  let subscriptionStartedAt = preferCachedRazorpay
    ? cached?.subscriptionStartedAt ?? null
    : typeof fsDoc?.subscriptionStartedAt === 'number' && fsDoc.subscriptionStartedAt > 0
      ? fsDoc.subscriptionStartedAt
      : cached?.subscriptionStartedAt ?? null;
  let subscriptionExpiresAt = preferCachedRazorpay
    ? cached?.subscriptionExpiresAt ?? null
    : typeof fsDoc?.subscriptionExpiresAt === 'number' && fsDoc.subscriptionExpiresAt > 0
      ? fsDoc.subscriptionExpiresAt
      : cached?.subscriptionExpiresAt ?? null;
  let billingCycleStart = preferCachedRazorpay
    ? cached?.billingCycleStart ?? subscriptionStartedAt
    : typeof fsDoc?.billingCycleStart === 'number' && fsDoc.billingCycleStart > 0
      ? fsDoc.billingCycleStart
      : cached?.billingCycleStart ?? subscriptionStartedAt;
  let billingCycleEnd = preferCachedRazorpay
    ? cached?.billingCycleEnd ?? subscriptionExpiresAt
    : typeof fsDoc?.billingCycleEnd === 'number' && fsDoc.billingCycleEnd > 0
      ? fsDoc.billingCycleEnd
      : cached?.billingCycleEnd ?? subscriptionExpiresAt;
  let lastSubscriptionPlan = preferCachedRazorpay
    ? cached?.lastSubscriptionPlan ?? fsDoc?.lastSubscriptionPlan
    : fsDoc?.lastSubscriptionPlan ?? cached?.lastSubscriptionPlan;

  let expiredRevertedFrom: PlanTier | null = null;

  // Automatic return to Free when paid subscription expiry timestamp is passed
  if (
    activePlan !== 'free' &&
    subscriptionExpiresAt !== null &&
    subscriptionExpiresAt > 0 &&
    nowMs > subscriptionExpiresAt
  ) {
    expiredRevertedFrom = activePlan;
    lastSubscriptionPlan = activePlan;
    activePlan = 'free';
    subscriptionStatus = 'expired';
    subscriptionExpiresAt = null;
    billingCycleStart = null;
    billingCycleEnd = null;
  } else if (activePlan === 'free') {
    subscriptionExpiresAt = null;
    billingCycleStart = null;
    billingCycleEnd = null;
    if (subscriptionStatus === 'active') {
      subscriptionStatus = 'free';
    }
  } else {
    // Active paid plan: if cycle ended before overall subscriptionExpiresAt (e.g. multi-month grant), advance cycle cleanly
    if (
      billingCycleStart &&
      billingCycleEnd &&
      billingCycleEnd > 0 &&
      nowMs > billingCycleEnd &&
      (!subscriptionExpiresAt || nowMs <= subscriptionExpiresAt)
    ) {
      const elapsedCycles = Math.max(
        1,
        Math.floor((nowMs - billingCycleStart) / SUBSCRIPTION_BILLING_PERIOD_MS)
      );
      billingCycleStart =
        billingCycleStart + elapsedCycles * SUBSCRIPTION_BILLING_PERIOD_MS;
      billingCycleEnd = Math.min(
        subscriptionExpiresAt ?? billingCycleStart + SUBSCRIPTION_BILLING_PERIOD_MS,
        billingCycleStart + SUBSCRIPTION_BILLING_PERIOD_MS
      );
    }
    subscriptionStatus = 'active';
  }

  const walletCreditsRemaining = fsDoc
    ? Math.max(
        0,
        (fsDoc.walletMessageCredits || 0) - (fsDoc.walletMessagesConsumed || 0)
      )
    : 0;

  return {
    uid: params.uid,
    activePlan,
    subscriptionStatus,
    subscriptionStartedAt,
    subscriptionExpiresAt,
    billingCycleStart,
    billingCycleEnd,
    lastSubscriptionPlan,
    expiredRevertedFrom,
    walletCreditsRemaining,
    isSuspended: Boolean(fsDoc?.isSuspended),
    suspendedReason: fsDoc?.suspendedReason,
  };
}

export function reconcileUsageCounters(params: {
  uid: string;
  subscription: EffectiveUserSubscription;
  firestoreDoc?: FirestoreUserSubscriptionDoc | null;
  storedRecord?: PersistedUserUsageRecord | null;
  nowMs?: number;
}): PersistedUserUsageRecord {
  const nowMs = params.nowMs ?? Date.now();
  const todayKey = getIstDateKey(nowMs);
  const sub = params.subscription;
  const fsDoc = params.firestoreDoc ?? null;
  const stored = params.storedRecord ?? null;

  const targetMonthlyKey = resolveCycleUsageKey(
    sub.activePlan,
    sub.billingCycleStart,
    nowMs
  );

  // Daily count (strict monotonic floor across Firestore & server store)
  let dailyUsed = 0;
  if (stored?.dailyUsageDate === todayKey) {
    dailyUsed = Math.max(dailyUsed, stored.dailyMessagesUsed || 0);
  }
  if (fsDoc?.dailyUsageDate === todayKey) {
    dailyUsed = Math.max(dailyUsed, fsDoc.dailyMessagesUsed || 0);
  }

  // Monthly / billing-cycle count
  let monthlyUsed = 0;
  if (stored?.monthlyUsageKey === targetMonthlyKey) {
    monthlyUsed = Math.max(monthlyUsed, stored.monthlyMessagesUsed || 0);
  }
  if (fsDoc?.monthlyUsageKey === targetMonthlyKey) {
    monthlyUsed = Math.max(monthlyUsed, fsDoc.monthlyMessagesUsed || 0);
  }

  return {
    uid: params.uid,
    activePlan: sub.activePlan,
    subscriptionStatus: sub.subscriptionStatus,
    subscriptionStartedAt: sub.subscriptionStartedAt,
    subscriptionExpiresAt: sub.subscriptionExpiresAt,
    billingCycleStart: sub.billingCycleStart,
    billingCycleEnd: sub.billingCycleEnd,
    lastSubscriptionPlan: sub.lastSubscriptionPlan,
    ...(sub.activePlan !== 'free' && stored?.verifiedSource
      ? {
          verifiedSource: stored.verifiedSource,
          verifiedOrderId: stored.verifiedOrderId,
          verifiedPaymentId: stored.verifiedPaymentId,
        }
      : {}),
    dailyUsageDate: todayKey,
    dailyMessagesUsed: dailyUsed,
    monthlyUsageKey: targetMonthlyKey,
    monthlyMessagesUsed: monthlyUsed,
    updatedAt: nowMs,
  };
}

export function buildSubscriptionSnapshot(params: {
  subscription: EffectiveUserSubscription;
  usage: PersistedUserUsageRecord;
  policy: ServerQuotaPolicy;
  nowMs?: number;
}): SubscriptionUsageSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const { subscription, usage, policy } = params;
  const planSpec = PLAN_CATALOG[subscription.activePlan];

  const dailyLimit =
    subscription.activePlan === 'free' ? policy.freeDailyLimit : null;
  const monthlyLimit =
    subscription.activePlan === 'ultra'
      ? policy.ultraMonthlyLimit
      : subscription.activePlan === 'pro'
        ? policy.proMonthlyLimit
        : policy.freeMonthlyLimit;

  const dailyRemaining =
    dailyLimit === null ? null : Math.max(0, dailyLimit - usage.dailyMessagesUsed);
  const monthlyRemaining = Math.max(0, monthlyLimit - usage.monthlyMessagesUsed);

  const monthlyResetAt =
    subscription.activePlan !== 'free' && subscription.billingCycleEnd
      ? new Date(subscription.billingCycleEnd).toISOString()
      : getNextIstMonthStartIso(nowMs);

  return {
    activePlan: subscription.activePlan,
    planName: planSpec.name,
    monthlyPriceInr: PERMANENT_PLAN_PRICES_INR[subscription.activePlan],
    subscriptionStatus: subscription.subscriptionStatus,
    subscriptionStartedAt: subscription.subscriptionStartedAt,
    subscriptionExpiresAt: subscription.subscriptionExpiresAt,
    billingCycleStart: subscription.billingCycleStart,
    billingCycleEnd: subscription.billingCycleEnd,
    expiredRevertedFrom: subscription.expiredRevertedFrom,
    quotaEnforced: policy.enforced,
    dailyLimit,
    dailyUsed: usage.dailyMessagesUsed,
    dailyRemaining,
    monthlyLimit,
    monthlyUsed: usage.monthlyMessagesUsed,
    monthlyRemaining,
    walletCreditsRemaining: subscription.walletCreditsRemaining,
    dailyResetAt: getNextIstMidnightIso(nowMs),
    monthlyResetAt,
  };
}

export type QuotaConsumeResult =
  | {
      allowed: true;
      usedWalletCredit: boolean;
      usage: PersistedUserUsageRecord;
      snapshot: SubscriptionUsageSnapshot;
    }
  | {
      allowed: false;
      code: 'QUOTA_EXCEEDED';
      error: string;
      used: number;
      limit: number;
      remaining: number;
      dailyUsed: number;
      dailyLimit: number | null;
      monthlyUsed: number;
      monthlyLimit: number;
      resetAt: string;
      scope: QuotaLimitScope;
      activePlan: PlanTier;
      snapshot: SubscriptionUsageSnapshot;
    };

export function checkAndConsumeSubscriptionQuota(params: {
  store: SubscriptionUsageStore;
  uid: string;
  firestoreDoc?: FirestoreUserSubscriptionDoc | null;
  policy: ServerQuotaPolicy;
  nowMs?: number;
  storeFilePath?: string | null;
}): {
  subscription: EffectiveUserSubscription;
  result: QuotaConsumeResult;
} {
  const nowMs = params.nowMs ?? Date.now();
  const existingStored = params.store.privateUsers[params.uid] ?? null;

  const subscription = resolveEffectiveSubscription({
    uid: params.uid,
    firestoreDoc: params.firestoreDoc,
    storedRecord: existingStored,
    nowMs,
  });

  const usage = reconcileUsageCounters({
    uid: params.uid,
    subscription,
    firestoreDoc: params.firestoreDoc,
    storedRecord: existingStored,
    nowMs,
  });

  const baseSnapshot = buildSubscriptionSnapshot({
    subscription,
    usage,
    policy: params.policy,
    nowMs,
  });

  if (params.policy.enforced) {
    // 1. Free plan enforces BOTH daily AND monthly caps
    if (subscription.activePlan === 'free') {
      if (usage.dailyMessagesUsed >= params.policy.freeDailyLimit) {
        if (subscription.walletCreditsRemaining > 0) {
          return {
            subscription,
            result: {
              allowed: true,
              usedWalletCredit: true,
              usage,
              snapshot: baseSnapshot,
            },
          };
        }
        return {
          subscription,
          result: {
            allowed: false,
            code: 'QUOTA_EXCEEDED',
            error: `Daily Free Plan limit reached (${usage.dailyMessagesUsed}/${params.policy.freeDailyLimit} messages used today). Resets at midnight IST or upgrade to Pro (₹399/mo · 100 msgs).`,
            used: usage.dailyMessagesUsed,
            limit: params.policy.freeDailyLimit,
            remaining: 0,
            dailyUsed: usage.dailyMessagesUsed,
            dailyLimit: params.policy.freeDailyLimit,
            monthlyUsed: usage.monthlyMessagesUsed,
            monthlyLimit: params.policy.freeMonthlyLimit,
            resetAt: baseSnapshot.dailyResetAt,
            scope: 'daily',
            activePlan: 'free',
            snapshot: baseSnapshot,
          },
        };
      }

      if (usage.monthlyMessagesUsed >= params.policy.freeMonthlyLimit) {
        if (subscription.walletCreditsRemaining > 0) {
          return {
            subscription,
            result: {
              allowed: true,
              usedWalletCredit: true,
              usage,
              snapshot: baseSnapshot,
            },
          };
        }
        return {
          subscription,
          result: {
            allowed: false,
            code: 'QUOTA_EXCEEDED',
            error: `Monthly Free Plan limit reached (${usage.monthlyMessagesUsed}/${params.policy.freeMonthlyLimit} messages used this month). Upgrade to Pro (₹399/mo) or Ultra Pro (₹599/mo) to continue.`,
            used: usage.monthlyMessagesUsed,
            limit: params.policy.freeMonthlyLimit,
            remaining: 0,
            dailyUsed: usage.dailyMessagesUsed,
            dailyLimit: params.policy.freeDailyLimit,
            monthlyUsed: usage.monthlyMessagesUsed,
            monthlyLimit: params.policy.freeMonthlyLimit,
            resetAt: baseSnapshot.monthlyResetAt,
            scope: 'monthly',
            activePlan: 'free',
            snapshot: baseSnapshot,
          },
        };
      }
    } else {
      // 2. Pro (100/billing month) & Ultra Pro (250/billing month)
      const monthlyCap =
        subscription.activePlan === 'ultra'
          ? params.policy.ultraMonthlyLimit
          : params.policy.proMonthlyLimit;

      if (usage.monthlyMessagesUsed >= monthlyCap) {
        if (subscription.walletCreditsRemaining > 0) {
          return {
            subscription,
            result: {
              allowed: true,
              usedWalletCredit: true,
              usage,
              snapshot: baseSnapshot,
            },
          };
        }
        const planTitle = PLAN_CATALOG[subscription.activePlan].name;
        const upgradeHint =
          subscription.activePlan === 'pro'
            ? ' Upgrade to Ultra Pro (₹599/mo · 250 msgs) or renew your cycle.'
            : ' Renew or request bonus credits from Admin to continue.';
        return {
          subscription,
          result: {
            allowed: false,
            code: 'QUOTA_EXCEEDED',
            error: `${planTitle} monthly limit reached (${usage.monthlyMessagesUsed}/${monthlyCap} AI messages used this billing cycle).${upgradeHint}`,
            used: usage.monthlyMessagesUsed,
            limit: monthlyCap,
            remaining: 0,
            dailyUsed: usage.dailyMessagesUsed,
            dailyLimit: null,
            monthlyUsed: usage.monthlyMessagesUsed,
            monthlyLimit: monthlyCap,
            resetAt: baseSnapshot.monthlyResetAt,
            scope: 'monthly',
            activePlan: subscription.activePlan,
            snapshot: baseSnapshot,
          },
        };
      }
    }
  }

  // Increment usage atomically for uid
  const nextUsage: PersistedUserUsageRecord = {
    ...usage,
    dailyMessagesUsed: usage.dailyMessagesUsed + 1,
    monthlyMessagesUsed: usage.monthlyMessagesUsed + 1,
    updatedAt: nowMs,
  };
  params.store.privateUsers[params.uid] = nextUsage;

  if (params.storeFilePath !== null) {
    saveSubscriptionStore(
      params.store,
      params.storeFilePath || DEFAULT_SUBSCRIPTION_STORE_FILE
    );
  }

  const nextSnapshot = buildSubscriptionSnapshot({
    subscription,
    usage: nextUsage,
    policy: params.policy,
    nowMs,
  });

  return {
    subscription,
    result: {
      allowed: true,
      usedWalletCredit: false,
      usage: nextUsage,
      snapshot: nextSnapshot,
    },
  };
}

// ============================================================================
// Firestore REST Helpers (Authenticated strictly with caller's Bearer token)
// ============================================================================

type FirestoreRestField = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
};

function readRestNumber(f?: FirestoreRestField): number | undefined {
  if (!f) return undefined;
  if (typeof f.doubleValue === 'number') return f.doubleValue;
  if (typeof f.integerValue === 'string') {
    const n = Number(f.integerValue);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function readRestString(f?: FirestoreRestField): string | undefined {
  return typeof f?.stringValue === 'string' ? f.stringValue : undefined;
}

function toRestNumberField(n: number): FirestoreRestField {
  return Number.isInteger(n) ? { integerValue: String(n) } : { doubleValue: n };
}

export async function fetchFirestoreUserSubscriptionViaRest(params: {
  projectId: string;
  databaseId: string;
  uid: string;
  bearerToken: string;
}): Promise<FirestoreUserSubscriptionDoc | null> {
  try {
    const dbName = params.databaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      params.projectId
    )}/databases/${encodeURIComponent(dbName)}/documents/users/${encodeURIComponent(
      params.uid
    )}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${params.bearerToken}` },
    });
    trackServerFirebaseRestOp('read', 'users', 1, 900);
    if (!resp.ok) return null;
    const doc = (await resp.json()) as { fields?: Record<string, FirestoreRestField> };
    const fields = doc?.fields;
    if (!fields) return null;

    const rawPlan = readRestString(fields.activePlan);
    const activePlan: PlanTier =
      rawPlan === 'ultra' || rawPlan === 'pro' ? rawPlan : 'free';
    const rawStatus = readRestString(fields.subscriptionStatus);
    const subscriptionStatus: SubscriptionStatus | undefined =
      rawStatus === 'active' ||
      rawStatus === 'expired' ||
      rawStatus === 'cancelled' ||
      rawStatus === 'free'
        ? rawStatus
        : undefined;
    const rawLast = readRestString(fields.lastSubscriptionPlan);
    const lastSubscriptionPlan: PlanTier | undefined =
      rawLast === 'ultra' || rawLast === 'pro' || rawLast === 'free'
        ? rawLast
        : undefined;

    return {
      uid: params.uid,
      email: readRestString(fields.email),
      activePlan,
      subscriptionStatus,
      subscriptionStartedAt: readRestNumber(fields.subscriptionStartedAt),
      subscriptionExpiresAt: readRestNumber(fields.subscriptionExpiresAt),
      billingCycleStart: readRestNumber(fields.billingCycleStart),
      billingCycleEnd: readRestNumber(fields.billingCycleEnd),
      lastSubscriptionPlan,
      dailyUsageDate: readRestString(fields.dailyUsageDate),
      dailyMessagesUsed: readRestNumber(fields.dailyMessagesUsed),
      monthlyUsageKey: readRestString(fields.monthlyUsageKey),
      monthlyMessagesUsed: readRestNumber(fields.monthlyMessagesUsed),
      walletMessageCredits: readRestNumber(fields.walletMessageCredits) ?? 0,
      walletMessagesConsumed: readRestNumber(fields.walletMessagesConsumed) ?? 0,
      isSuspended: fields.isSuspended?.booleanValue === true,
      suspendedReason: readRestString(fields.suspendedReason),
      updatedAt: fields.updatedAt?.timestampValue
        ? Date.parse(fields.updatedAt.timestampValue) || undefined
        : readRestNumber(fields.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function fetchQuotaPolicyFromFirestoreViaRest(params: {
  projectId: string;
  databaseId: string;
  bearerToken: string;
}): Promise<QuotaSettingsConfig | null> {
  try {
    const dbName = params.databaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      params.projectId
    )}/databases/${encodeURIComponent(dbName)}/documents/config/quotaSettings`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${params.bearerToken}` },
    });
    trackServerFirebaseRestOp('read', 'config', 1, 550);
    if (!resp.ok) return null;
    const doc = (await resp.json()) as { fields?: Record<string, FirestoreRestField> };
    const f = doc?.fields;
    if (!f) return null;

    const rawScope = readRestString(f.limitScope);
    const limitScope: QuotaLimitScope =
      rawScope === 'monthly' || rawScope === 'hourly' || rawScope === 'session'
        ? rawScope
        : 'daily';

    const updatedMs = f.updatedAt?.timestampValue
      ? Date.parse(f.updatedAt.timestampValue) || 0
      : 0;

    return {
      enforced: f.enforced?.booleanValue !== false,
      limitScope,
      freeLimit: readRestNumber(f.freeLimit) ?? 10,
      proLimit: readRestNumber(f.proLimit) ?? 100,
      ultraLimit: readRestNumber(f.ultraLimit) ?? 250,
      freeDailyLimit: readRestNumber(f.freeDailyLimit),
      freeMonthlyLimit: readRestNumber(f.freeMonthlyLimit),
      proMonthlyLimit: readRestNumber(f.proMonthlyLimit),
      ultraMonthlyLimit: readRestNumber(f.ultraMonthlyLimit),
      updatedBy: readRestString(f.updatedBy) || '',
      updatedAt: updatedMs,
    };
  } catch {
    return null;
  }
}

export async function commitFirestoreUserFieldsViaRest(params: {
  projectId: string;
  databaseId: string;
  uid: string;
  bearerToken: string;
  fields: Record<string, FirestoreRestField>;
}): Promise<boolean> {
  try {
    const dbName = params.databaseId || '(default)';
    const docName = `projects/${params.projectId}/databases/${dbName}/documents/users/${params.uid}`;
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      params.projectId
    )}/databases/${encodeURIComponent(dbName)}/documents:commit`;

    const fieldPaths = Object.keys(params.fields);
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields: params.fields,
            },
            updateMask: { fieldPaths },
            currentDocument: { exists: true },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });
    if (resp.ok) {
      trackServerFirebaseRestOp('write', 'users', 1, 700);
    }
    return resp.ok;
  } catch {
    return false;
  }
}

export async function appendSubscriptionHistoryViaRest(params: {
  projectId: string;
  databaseId: string;
  uid: string;
  bearerToken: string;
  plan: PlanTier;
  previousPlan?: PlanTier;
  action: SubscriptionHistoryAction;
  amountInr: number;
  note?: string;
  actorEmail?: string;
  expiresAt?: number;
}): Promise<boolean> {
  try {
    const dbName = params.databaseId || '(default)';
    const eventId = `sub_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    const docName = `projects/${params.projectId}/databases/${dbName}/documents/users/${params.uid}/subscriptionHistory/${eventId}`;
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      params.projectId
    )}/databases/${encodeURIComponent(dbName)}/documents:commit`;

    const fields: Record<string, FirestoreRestField> = {
      uid: { stringValue: params.uid },
      plan: { stringValue: params.plan },
      action: { stringValue: params.action },
      amountInr: toRestNumberField(Math.max(0, Math.round(params.amountInr))),
    };
    if (params.previousPlan) {
      fields.previousPlan = { stringValue: params.previousPlan };
    }
    if (params.note) {
      fields.note = { stringValue: params.note.slice(0, 300) };
    }
    if (params.actorEmail) {
      fields.actorEmail = { stringValue: params.actorEmail.slice(0, 160) };
    }
    if (typeof params.expiresAt === 'number' && params.expiresAt >= 0) {
      fields.expiresAt = toRestNumberField(params.expiresAt);
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            currentDocument: { exists: false },
            updateTransforms: [
              {
                fieldPath: 'createdAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });
    if (resp.ok) {
      trackServerFirebaseRestOp('write', 'subscriptionHistory', 1, 650);
    }
    return resp.ok;
  } catch {
    return false;
  }
}

export async function syncUsageToFirestoreViaRest(params: {
  projectId: string;
  databaseId: string;
  uid: string;
  bearerToken: string;
  usage: PersistedUserUsageRecord;
}): Promise<void> {
  await commitFirestoreUserFieldsViaRest({
    projectId: params.projectId,
    databaseId: params.databaseId,
    uid: params.uid,
    bearerToken: params.bearerToken,
    fields: {
      dailyUsageDate: { stringValue: params.usage.dailyUsageDate },
      dailyMessagesUsed: toRestNumberField(params.usage.dailyMessagesUsed),
      monthlyUsageKey: { stringValue: params.usage.monthlyUsageKey },
      monthlyMessagesUsed: toRestNumberField(params.usage.monthlyMessagesUsed),
    },
  });
}

export async function syncExpiredPlanToFreeViaRest(params: {
  projectId: string;
  databaseId: string;
  uid: string;
  bearerToken: string;
  expiredFromPlan: PlanTier;
}): Promise<boolean> {
  const ok = await commitFirestoreUserFieldsViaRest({
    projectId: params.projectId,
    databaseId: params.databaseId,
    uid: params.uid,
    bearerToken: params.bearerToken,
    fields: {
      activePlan: { stringValue: 'free' },
      activeModel: { stringValue: PLAN_CATALOG.free.modelId },
      subscriptionStatus: { stringValue: 'expired' },
      subscriptionExpiresAt: toRestNumberField(0),
      billingCycleStart: toRestNumberField(0),
      billingCycleEnd: toRestNumberField(0),
      lastSubscriptionPlan: { stringValue: params.expiredFromPlan },
    },
  });
  if (ok) {
    await appendSubscriptionHistoryViaRest({
      projectId: params.projectId,
      databaseId: params.databaseId,
      uid: params.uid,
      bearerToken: params.bearerToken,
      plan: 'free',
      previousPlan: params.expiredFromPlan,
      action: 'expired_to_free',
      amountInr: 0,
      note: `${PLAN_CATALOG[params.expiredFromPlan].name} expired and automatically returned to Free Plan.`,
    });
  }
  return ok;
}
