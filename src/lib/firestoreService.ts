import {
  collection,
  deleteDoc as fbDeleteDoc,
  doc,
  getDoc as fbGetDoc,
  getDocFromCache,
  limit,
  onSnapshot as fbOnSnapshot,
  orderBy,
  query,
  runTransaction as fbRunTransaction,
  serverTimestamp,
  setDoc as fbSetDoc,
  Timestamp,
  updateDoc as fbUpdateDoc,
  where,
  writeBatch as fbWriteBatch,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type FirestoreError,
  type Query,
  type QuerySnapshot,
  type SetOptions,
  type Transaction,
  type Unsubscribe,
  type WriteBatch,
} from 'firebase/firestore';
import {
  deleteObject as fbDeleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable as fbUploadBytesResumable,
  type StorageReference,
  type UploadMetadata,
  type UploadTask,
} from 'firebase/storage';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebase';
import {
  registerActiveFirestoreListener,
  trackClientFirestoreOp,
  trackClientStorageOp,
} from './firebaseUsageTracker';

function extractFirestoreTargetPath(target: unknown): string {
  if (!target || typeof target !== 'object') return 'other';
  const obj = target as {
    path?: unknown;
    _query?: { path?: { segments?: string[] }; collectionGroup?: string };
  };
  if (typeof obj.path === 'string' && obj.path) return obj.path;
  if (obj._query?.path?.segments && Array.isArray(obj._query.path.segments)) {
    return obj._query.path.segments.join('/') || 'other';
  }
  if (typeof obj._query?.collectionGroup === 'string') {
    return obj._query.collectionGroup;
  }
  return 'other';
}

async function getDoc<AppModelType = DocumentData, DbModelType extends DocumentData = DocumentData>(
  reference: DocumentReference<AppModelType, DbModelType>
): Promise<DocumentSnapshot<AppModelType, DbModelType>> {
  const snap = await fbGetDoc(reference);
  if (!snap.metadata?.fromCache) {
    trackClientFirestoreOp('read', extractFirestoreTargetPath(reference), 1);
  }
  return snap;
}

async function setDoc<AppModelType = DocumentData, DbModelType extends DocumentData = DocumentData>(
  reference: DocumentReference<AppModelType, DbModelType>,
  data: AppModelType,
  options?: SetOptions
): Promise<void> {
  if (options) {
    await fbSetDoc(reference, data, options);
  } else {
    await fbSetDoc(reference, data);
  }
  trackClientFirestoreOp('write', extractFirestoreTargetPath(reference), 1);
}

async function updateDoc(
  reference: DocumentReference<unknown, DocumentData>,
  data: Record<string, unknown>
): Promise<void> {
  await fbUpdateDoc(reference, data as never);
  trackClientFirestoreOp('write', extractFirestoreTargetPath(reference), 1);
}

async function deleteDoc(reference: DocumentReference<unknown, DocumentData>): Promise<void> {
  await fbDeleteDoc(reference);
  trackClientFirestoreOp('delete', extractFirestoreTargetPath(reference), 1);
}

function onSnapshot<AppModelType = DocumentData, DbModelType extends DocumentData = DocumentData>(
  target: DocumentReference<AppModelType, DbModelType>,
  onNext: (snapshot: DocumentSnapshot<AppModelType, DbModelType>) => void,
  onError?: (error: FirestoreError) => void
): Unsubscribe;
function onSnapshot<AppModelType = DocumentData, DbModelType extends DocumentData = DocumentData>(
  target: Query<AppModelType, DbModelType>,
  onNext: (snapshot: QuerySnapshot<AppModelType, DbModelType>) => void,
  onError?: (error: FirestoreError) => void
): Unsubscribe;
function onSnapshot(
  target: DocumentReference<unknown, DocumentData> | Query<unknown, DocumentData>,
  onNext: (snapshot: never) => void,
  onError?: (error: FirestoreError) => void
): Unsubscribe {
  const path = extractFirestoreTargetPath(target);
  const unregisterListener = registerActiveFirestoreListener(path);
  let isFirstDelivery = true;
  const unsub = fbOnSnapshot(
    target as Query<unknown, DocumentData>,
    (snap: QuerySnapshot<unknown, DocumentData> | DocumentSnapshot<unknown, DocumentData>) => {
      const fromCache = Boolean((snap as { metadata?: { fromCache?: boolean } })?.metadata?.fromCache);
      if (!fromCache) {
        if ('docChanges' in snap && typeof snap.docChanges === 'function') {
          const changes = snap.docChanges().length;
          const count = isFirstDelivery ? Math.max(1, snap.docs.length) : Math.max(1, changes);
          trackClientFirestoreOp('snapshot', path, count);
        } else {
          trackClientFirestoreOp('snapshot', path, 1);
        }
      }
      isFirstDelivery = false;
      onNext(snap as never);
    },
    onError
  );
  return () => {
    unregisterListener();
    unsub();
  };
}

function writeBatch(firestore: Firestore): WriteBatch {
  const realBatch = fbWriteBatch(firestore);
  const pendingWrites: Array<{ path: string; kind: 'write' | 'delete' }> = [];
  const wrapper: WriteBatch = {
    set(docRef: DocumentReference<unknown, DocumentData>, data: unknown, options?: SetOptions) {
      pendingWrites.push({ path: extractFirestoreTargetPath(docRef), kind: 'write' });
      if (options) {
        realBatch.set(docRef, data as never, options);
      } else {
        realBatch.set(docRef, data as never);
      }
      return wrapper;
    },
    update(docRef: DocumentReference<unknown, DocumentData>, ...rest: unknown[]) {
      pendingWrites.push({ path: extractFirestoreTargetPath(docRef), kind: 'write' });
      (realBatch.update as (...args: unknown[]) => WriteBatch)(docRef, ...rest);
      return wrapper;
    },
    delete(docRef: DocumentReference<unknown, DocumentData>) {
      pendingWrites.push({ path: extractFirestoreTargetPath(docRef), kind: 'delete' });
      realBatch.delete(docRef);
      return wrapper;
    },
    async commit() {
      await realBatch.commit();
      for (const item of pendingWrites) {
        trackClientFirestoreOp(item.kind, item.path, 1);
      }
    },
  } as WriteBatch;
  return wrapper;
}

async function runTransaction<T>(
  firestore: Firestore,
  updateFunction: (transaction: Transaction) => Promise<T>
): Promise<T> {
  const pendingOps: Array<{ path: string; kind: 'read' | 'write' | 'delete' }> = [];
  const result = await fbRunTransaction(firestore, async (realTx) => {
    pendingOps.length = 0;
    const wrappedTx: Transaction = {
      async get(docRef: DocumentReference<unknown, DocumentData>) {
        const snap = await realTx.get(docRef);
        pendingOps.push({ path: extractFirestoreTargetPath(docRef), kind: 'read' });
        return snap;
      },
      set(docRef: DocumentReference<unknown, DocumentData>, data: unknown, options?: SetOptions) {
        pendingOps.push({ path: extractFirestoreTargetPath(docRef), kind: 'write' });
        if (options) {
          realTx.set(docRef, data as never, options);
        } else {
          realTx.set(docRef, data as never);
        }
        return wrappedTx;
      },
      update(docRef: DocumentReference<unknown, DocumentData>, ...rest: unknown[]) {
        pendingOps.push({ path: extractFirestoreTargetPath(docRef), kind: 'write' });
        (realTx.update as (...args: unknown[]) => Transaction)(docRef, ...rest);
        return wrappedTx;
      },
      delete(docRef: DocumentReference<unknown, DocumentData>) {
        pendingOps.push({ path: extractFirestoreTargetPath(docRef), kind: 'delete' });
        realTx.delete(docRef);
        return wrappedTx;
      },
    } as Transaction;
    return updateFunction(wrappedTx);
  });
  for (const op of pendingOps) {
    trackClientFirestoreOp(op.kind, op.path, 1);
  }
  return result;
}

function uploadBytesResumable(
  ref: StorageReference,
  data: Blob | Uint8Array | ArrayBuffer,
  metadata?: UploadMetadata
): UploadTask {
  const size = data instanceof Blob ? data.size : data.byteLength;
  trackClientStorageOp('upload', size);
  return fbUploadBytesResumable(ref, data, metadata);
}

async function deleteObject(ref: StorageReference): Promise<void> {
  await fbDeleteObject(ref);
  trackClientStorageOp('delete', 0);
}

import { fetchWithFirebaseAuth, safeParseJsonResponse } from './apiClient';
import { buildDefaultEnabledApps } from './appRegistry';
import {
  DEFAULT_AGENT_SETTINGS,
  PERMANENT_PAID_MONTHLY_QUOTAS,
  PERMANENT_PLAN_PRICES_INR,
  PLAN_CATALOG,
  SUBSCRIPTION_BILLING_PERIOD_MS,
} from './plans';
import {
  DEFAULT_AI_BEHAVIOR_SETTINGS,
  DEFAULT_APP_MASTER_SWITCHES,
  DEFAULT_BROADCAST_ALERT,
  DEFAULT_FEATURE_KILL_SWITCH,
  DEFAULT_GLOBAL_KILL_SWITCH,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_POPUP_BANNER,
  DEFAULT_PRICING_SETTINGS,
  DEFAULT_QUOTA_SETTINGS,
  isSuperAdminUser,
} from './adminConfig';
import { DEFAULT_VOICE_ID } from './voiceRegistry';
import { decryptVaultText, encryptVaultText, isEncryptedPayload } from './vaultCrypto';
import {
  ALL_TARGET_APPS,
  type ActivityHistoryCategory,
  type ActivityHistoryEntry,
  type ActivityHistoryInput,
  type ActivityHistoryStatus,
  type ActivityPaymentMethod,
  type AdminAuditLogEntry,
  type AdminRoleEntry,
  type AdminRoleType,
  type AgentAction,
  type AgentSettings,
  type AiBehaviorSettingsConfig,
  type AnnouncementAudience,
  type AppBuilderPlatform,
  type AppBuilderStage,
  type AppBuildPipeline,
  type AppBuildPipelineInput,
  type AppMasterSwitchesConfig,
  type AuditLogCategory,
  type BroadcastAlertConfig,
  type CallLogEntry,
  type ChatMessage,
  type ChatSession,
  type CodeSnippet,
  type EncryptedKeyVaultBackup,
  type FeatureKillSwitchConfig,
  type GlobalKillSwitchConfig,
  type HisabEntry,
  type MediaActionType,
  type MediaItem,
  type MemorySaveRecord,
  type NoteEntry,
  type ParsedTaskPlan,
  type PaymentRecord,
  type PaymentSettingsConfig,
  type PlanTier,
  type PopupBannerConfig,
  type PricingSettingsConfig,
  type PromoCodeEntry,
  type QuotaLimitScope,
  type QuotaSettingsConfig,
  type ScamReportEntry,
  type ScheduledTask,
  type ScheduledTaskExecutionMode,
  type ScheduledTaskInput,
  type ScheduledTaskStatus,
  type ScheduledTaskType,
  type SubscriptionHistoryAction,
  type SubscriptionHistoryEntry,
  type SubscriptionStatus,
  type SubscriptionUsageSnapshot,
  type TargetApp,
  type TokenUsageMetrics,
  type UserProfile,
  type UserSessionEntry,
  type VoiceAlarm,
  type WalletTransactionEntry,
} from '../types';

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

/**
 * Recursively strips `undefined` properties and array entries from plain objects
 * while preserving Firestore FieldValue sentinels (e.g. serverTimestamp()).
 */
function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => stripUndefinedDeep(item))
      .filter((item) => item !== undefined) as unknown as T;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    // Preserve Firestore FieldValue / Timestamp / Date instances untouched
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    const cleaned = stripUndefinedDeep(v);
    if (cleaned !== undefined) {
      out[k] = cleaned;
    }
  }
  return out as T;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function sanitizeEnabledApps(raw?: Record<string, unknown> | null): Record<string, boolean> {
  const clean: Record<string, boolean> = { ...DEFAULT_AGENT_SETTINGS.enabledApps };
  if (!raw || typeof raw !== 'object') {
    return clean;
  }
  for (const appName of ALL_TARGET_APPS) {
    if (typeof raw[appName] === 'boolean') {
      clean[appName] = raw[appName] as boolean;
    }
  }
  return clean;
}

function mapUserProfileDoc(
  uid: string,
  data: Record<string, unknown>,
  fallbackName = 'User',
  fallbackProvider: UserProfile['authProvider'] = 'google'
): UserProfile {
  const activePlan: PlanTier =
    data.activePlan === 'ultra' || data.activePlan === 'pro' ? data.activePlan : 'free';
  const rawStatus = data.subscriptionStatus;
  const subscriptionStatus: SubscriptionStatus =
    rawStatus === 'active' ||
    rawStatus === 'expired' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'free'
      ? rawStatus
      : activePlan === 'free'
        ? 'free'
        : 'active';
  const rawLastPlan = data.lastSubscriptionPlan;
  const lastSubscriptionPlan: PlanTier | undefined =
    rawLastPlan === 'free' || rawLastPlan === 'pro' || rawLastPlan === 'ultra'
      ? rawLastPlan
      : undefined;

  return {
    uid,
    name: String(data.name || fallbackName),
    email: data.email ? String(data.email) : undefined,
    phone: data.phone ? String(data.phone) : undefined,
    authProvider: (data.authProvider as UserProfile['authProvider']) || fallbackProvider,
    activePlan,
    activeModel: String(data.activeModel || PLAN_CATALOG[activePlan].modelId),
    subscriptionStatus,
    subscriptionStartedAt:
      typeof data.subscriptionStartedAt === 'number' && data.subscriptionStartedAt > 0
        ? data.subscriptionStartedAt
        : undefined,
    subscriptionExpiresAt:
      typeof data.subscriptionExpiresAt === 'number' && data.subscriptionExpiresAt > 0
        ? data.subscriptionExpiresAt
        : undefined,
    billingCycleStart:
      typeof data.billingCycleStart === 'number' && data.billingCycleStart > 0
        ? data.billingCycleStart
        : undefined,
    billingCycleEnd:
      typeof data.billingCycleEnd === 'number' && data.billingCycleEnd > 0
        ? data.billingCycleEnd
        : undefined,
    lastSubscriptionPlan,
    dailyUsageDate: data.dailyUsageDate ? String(data.dailyUsageDate) : undefined,
    dailyMessagesUsed: Number(data.dailyMessagesUsed || 0),
    monthlyUsageKey: data.monthlyUsageKey ? String(data.monthlyUsageKey) : undefined,
    monthlyMessagesUsed: Number(data.monthlyMessagesUsed || 0),
    voiceLanguage: (data.voiceLanguage as AgentSettings['voiceLanguage']) || 'hinglish',
    preferredVoice: data.preferredVoice ? String(data.preferredVoice) : DEFAULT_VOICE_ID,
    securityShieldAlwaysOn:
      typeof data.securityShieldAlwaysOn === 'boolean'
        ? data.securityShieldAlwaysOn
        : true,
    callSecretaryEnabled:
      typeof data.callSecretaryEnabled === 'boolean'
        ? data.callSecretaryEnabled
        : true,
    enabledApps: sanitizeEnabledApps(data.enabledApps as Record<string, unknown> | undefined),
    isSuspended: Boolean(data.isSuspended),
    suspendedReason: data.suspendedReason ? String(data.suspendedReason) : undefined,
    totalPromptTokens: Number(data.totalPromptTokens || 0),
    totalCompletionTokens: Number(data.totalCompletionTokens || 0),
    totalTokensUsed: Number(data.totalTokensUsed || 0),
    dailyTokenDate: data.dailyTokenDate ? String(data.dailyTokenDate) : undefined,
    dailyTokensUsed: Number(data.dailyTokensUsed || 0),
    estimatedTokenCostInr: Number(data.estimatedTokenCostInr || 0),
    walletMessageCredits: Number(data.walletMessageCredits || 0),
    walletMessagesConsumed: Number(data.walletMessagesConsumed || 0),
    walletTokenBonus: Number(data.walletTokenBonus || 0),
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };
}

export function buildFallbackUserProfile(
  fbUser: FirebaseUser,
  authProvider: 'google' | 'phone' | 'email'
): UserProfile {
  const resolvedEmail = (
    fbUser.email ||
    fbUser.providerData?.find((p) => Boolean(p?.email))?.email ||
    ''
  ).trim();
  const rawName = (
    fbUser.displayName ||
    fbUser.providerData?.find((p) => Boolean(p?.displayName))?.displayName ||
    resolvedEmail.split('@')[0] ||
    fbUser.phoneNumber ||
    'User'
  ).trim();
  const displayName = (rawName || 'User').slice(0, 120);

  return {
    uid: fbUser.uid,
    name: displayName,
    email: resolvedEmail || undefined,
    phone: fbUser.phoneNumber || undefined,
    authProvider,
    activePlan: 'free',
    activeModel: PLAN_CATALOG.free.modelId,
    subscriptionStatus: 'free',
    dailyMessagesUsed: 0,
    monthlyMessagesUsed: 0,
    voiceLanguage: DEFAULT_AGENT_SETTINGS.voiceLanguage,
    preferredVoice: DEFAULT_AGENT_SETTINGS.preferredVoice || DEFAULT_VOICE_ID,
    securityShieldAlwaysOn: DEFAULT_AGENT_SETTINGS.securityShieldAlwaysOn,
    callSecretaryEnabled: DEFAULT_AGENT_SETTINGS.callSecretaryEnabled,
    enabledApps: DEFAULT_AGENT_SETTINGS.enabledApps,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function isTransientFirestoreSyncError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code).toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code.includes('permission-denied') ||
    code.includes('unauthenticated') ||
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable')
  );
}

function resolveAuthProviderForFirebaseUser(
  fbUser: FirebaseUser
): 'google' | 'phone' | 'email' {
  const providerIds =
    fbUser.providerData?.map((p) => p?.providerId).filter(Boolean) || [];
  if (providerIds.includes('google.com')) return 'google';
  if (providerIds.includes('phone') || fbUser.phoneNumber) return 'phone';
  if (providerIds.includes('password')) return 'email';
  return 'google';
}

function buildInitialUserProfilePayload(
  fbUser: FirebaseUser,
  authProvider: 'google' | 'phone' | 'email',
  settingsOverride?: Partial<AgentSettings>
): { payload: Record<string, unknown>; profile: UserProfile } {
  const fallback = buildFallbackUserProfile(fbUser, authProvider);
  const validLang: AgentSettings['voiceLanguage'] =
    settingsOverride?.voiceLanguage === 'en-IN' ||
    settingsOverride?.voiceLanguage === 'hi-IN' ||
    settingsOverride?.voiceLanguage === 'hinglish'
      ? settingsOverride.voiceLanguage
      : DEFAULT_AGENT_SETTINGS.voiceLanguage;
  const preferredVoice =
    (settingsOverride?.preferredVoice || '').trim().slice(0, 64) ||
    DEFAULT_AGENT_SETTINGS.preferredVoice ||
    DEFAULT_VOICE_ID;
  const securityShieldAlwaysOn =
    typeof settingsOverride?.securityShieldAlwaysOn === 'boolean'
      ? settingsOverride.securityShieldAlwaysOn
      : DEFAULT_AGENT_SETTINGS.securityShieldAlwaysOn;
  const callSecretaryEnabled =
    typeof settingsOverride?.callSecretaryEnabled === 'boolean'
      ? settingsOverride.callSecretaryEnabled
      : DEFAULT_AGENT_SETTINGS.callSecretaryEnabled;
  const enabledApps = settingsOverride?.enabledApps
    ? sanitizeEnabledApps(settingsOverride.enabledApps)
    : DEFAULT_AGENT_SETTINGS.enabledApps;

  const payload: Record<string, unknown> = {
    uid: fbUser.uid,
    name: fallback.name,
    authProvider,
    activePlan: 'free',
    activeModel: PLAN_CATALOG.free.modelId,
    subscriptionStatus: 'free',
    subscriptionExpiresAt: 0,
    dailyMessagesUsed: 0,
    monthlyMessagesUsed: 0,
    voiceLanguage: validLang,
    preferredVoice,
    securityShieldAlwaysOn,
    callSecretaryEnabled,
    enabledApps,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (fallback.email) payload.email = fallback.email.slice(0, 160);
  if (fbUser.phoneNumber) payload.phone = fbUser.phoneNumber.slice(0, 32);

  return {
    payload,
    profile: {
      ...fallback,
      voiceLanguage: validLang,
      preferredVoice,
      securityShieldAlwaysOn,
      callSecretaryEnabled,
      enabledApps,
    },
  };
}

export async function ensureUserProfile(
  fbUser: FirebaseUser,
  authProvider: 'google' | 'phone' | 'email'
): Promise<UserProfile> {
  const path = `users/${fbUser.uid}`;
  const userDocRef = doc(db, 'users', fbUser.uid);

  const attemptSync = async (): Promise<UserProfile> => {
    const { payload, profile } = buildInitialUserProfilePayload(fbUser, authProvider);
    const existingSnap = await getDoc(userDocRef);
    if (existingSnap.exists()) {
      return mapUserProfileDoc(
        fbUser.uid,
        existingSnap.data() as Record<string, unknown>,
        profile.name,
        authProvider
      );
    }

    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(userDocRef);
      if (snap.exists()) {
        return mapUserProfileDoc(
          fbUser.uid,
          snap.data() as Record<string, unknown>,
          profile.name,
          authProvider
        );
      }

      tx.set(userDocRef, payload);
      return profile;
    });
  };

  try {
    try {
      const cachedSnap = await getDocFromCache(userDocRef);
      if (cachedSnap.exists()) {
        void getDoc(userDocRef).catch(() => undefined);
        return mapUserProfileDoc(
          fbUser.uid,
          cachedSnap.data() as Record<string, unknown>,
          buildFallbackUserProfile(fbUser, authProvider).name,
          authProvider
        );
      }
    } catch {
      // Cache miss; proceed to network sync
    }
    return await attemptSync();
  } catch (firstError) {
    if (isTransientFirestoreSyncError(firstError)) {
      if (auth.currentUser?.uid === fbUser.uid) {
        try {
          await fbUser.getIdToken(true);
        } catch {
          // Ignore token refresh failure before retry
        }
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (auth.currentUser?.uid === fbUser.uid) {
          try {
            return await attemptSync();
          } catch (retryError) {
            try {
              const cachedSnap = await getDocFromCache(userDocRef);
              if (cachedSnap.exists()) {
                return mapUserProfileDoc(
                  fbUser.uid,
                  cachedSnap.data() as Record<string, unknown>,
                  buildFallbackUserProfile(fbUser, authProvider).name,
                  authProvider
                );
              }
            } catch {
              // Ignore cache miss
            }
            handleFirestoreError(retryError, OperationType.WRITE, path);
          }
        }
      }
    }
    try {
      const cachedSnap = await getDocFromCache(userDocRef);
      if (cachedSnap.exists()) {
        return mapUserProfileDoc(
          fbUser.uid,
          cachedSnap.data() as Record<string, unknown>,
          buildFallbackUserProfile(fbUser, authProvider).name,
          authProvider
        );
      }
    } catch {
      // Ignore cache miss
    }
    handleFirestoreError(firstError, OperationType.WRITE, path);
  }
}

export async function syncRegisteredUserProfileName(
  uid: string,
  displayName: string,
  email?: string | null
): Promise<void> {
  const cleanName = displayName.trim().slice(0, 120);
  if (!uid || !cleanName || !auth.currentUser || auth.currentUser.uid !== uid) return;
  try {
    const userDocRef = doc(db, 'users', uid);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userDocRef);
      if (!snap.exists()) return;
      const patch: Record<string, unknown> = {
        name: cleanName,
        updatedAt: serverTimestamp(),
      };
      if (email && email.trim()) {
        patch.email = email.trim().slice(0, 160);
      }
      tx.update(userDocRef, patch);
    });
  } catch {
    // Non-fatal; profile doc will sync on next snapshot/login
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      onData(mapUserProfileDoc(uid, snap.data() as Record<string, unknown>));
    },
    (error) => {
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function updateAgentSettingsInCloud(
  uid: string,
  settings: AgentSettings
): Promise<void> {
  const initialUser = auth.currentUser;
  if (!initialUser || initialUser.uid !== uid) {
    throw new Error('Authentication session mismatch while saving settings.');
  }

  const path = `users/${uid}`;
  const validLang: AgentSettings['voiceLanguage'] =
    settings.voiceLanguage === 'en-IN' ||
    settings.voiceLanguage === 'hi-IN' ||
    settings.voiceLanguage === 'hinglish'
      ? settings.voiceLanguage
      : 'hinglish';
  const cleanVoice = (settings.preferredVoice || '').trim().slice(0, 64) || DEFAULT_VOICE_ID;
  const cleanApps = sanitizeEnabledApps(settings.enabledApps);
  const patch = {
    voiceLanguage: validLang,
    preferredVoice: cleanVoice,
    securityShieldAlwaysOn: Boolean(settings.securityShieldAlwaysOn),
    callSecretaryEnabled: Boolean(settings.callSecretaryEnabled),
    enabledApps: cleanApps,
    updatedAt: serverTimestamp(),
  };

  const userRef = doc(db, 'users', uid);
  const attemptUpdate = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser || fbUser.uid !== uid) {
      return;
    }
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists()) {
        const { payload } = buildInitialUserProfilePayload(
          fbUser,
          resolveAuthProviderForFirebaseUser(fbUser),
          {
            voiceLanguage: validLang,
            preferredVoice: cleanVoice,
            securityShieldAlwaysOn: Boolean(settings.securityShieldAlwaysOn),
            callSecretaryEnabled: Boolean(settings.callSecretaryEnabled),
            enabledApps: cleanApps,
          }
        );
        tx.set(userRef, payload);
        return;
      }

      const existing = snap.data() as Record<string, unknown>;
      const existingApps =
        existing.enabledApps && typeof existing.enabledApps === 'object'
          ? (existing.enabledApps as Record<string, unknown>)
          : {};
      const appsUnchanged =
        Object.keys(existingApps).length === ALL_TARGET_APPS.length &&
        ALL_TARGET_APPS.every((appName) => existingApps[appName] === cleanApps[appName]);
      const isNoOp =
        existing.voiceLanguage === validLang &&
        existing.preferredVoice === cleanVoice &&
        existing.securityShieldAlwaysOn === Boolean(settings.securityShieldAlwaysOn) &&
        existing.callSecretaryEnabled === Boolean(settings.callSecretaryEnabled) &&
        appsUnchanged;
      if (isNoOp) {
        return;
      }

      tx.update(userRef, patch);
    });
  };

  try {
    await attemptUpdate();
  } catch (firstError) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) {
      return;
    }
    if (isTransientFirestoreSyncError(firstError)) {
      try {
        await auth.currentUser.getIdToken(true);
      } catch {
        // Ignore token refresh failure before retry
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!auth.currentUser || auth.currentUser.uid !== uid) {
        return;
      }
      try {
        await attemptUpdate();
        return;
      } catch (retryError) {
        if (!auth.currentUser || auth.currentUser.uid !== uid) {
          return;
        }
        handleFirestoreError(retryError, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(firstError, OperationType.UPDATE, path);
  }
}

export async function updateUserPlanInCloud(
  uid: string,
  plan: PlanTier,
  orderId: string,
  paymentId: string,
  status: 'verified' | 'downgraded'
): Promise<void> {
  if (plan !== 'free' || status !== 'downgraded') {
    throw new Error(
      'Paid subscriptions must be verified and activated via Razorpay or Admin approval.'
    );
  }
  const initialUser = auth.currentUser;
  if (!initialUser || initialUser.uid !== uid) {
    throw new Error('Authentication session mismatch while updating subscription plan.');
  }

  const userPath = `users/${uid}`;
  const freeSpec = PLAN_CATALOG.free;
  const cleanOrderId = (orderId || '').trim().slice(0, 128) || `switch_${Date.now()}`;
  const cleanPaymentId = (paymentId || '').trim().slice(0, 128) || 'free_tier';
  const userRef = doc(db, 'users', uid);

  const attemptDowngrade = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser || fbUser.uid !== uid) {
      return;
    }
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(userRef);
      const prevPlan: PlanTier =
        snap.exists() && (snap.data().activePlan === 'pro' || snap.data().activePlan === 'ultra')
          ? snap.data().activePlan
          : 'free';

      if (!snap.exists()) {
        const { payload } = buildInitialUserProfilePayload(
          fbUser,
          resolveAuthProviderForFirebaseUser(fbUser)
        );
        tx.set(userRef, payload);
      } else {
        tx.update(userRef, {
          activePlan: 'free',
          activeModel: freeSpec.modelId,
          subscriptionStatus: 'cancelled',
          subscriptionExpiresAt: 0,
          billingCycleStart: 0,
          billingCycleEnd: 0,
          lastSubscriptionPlan: prevPlan,
          updatedAt: serverTimestamp(),
        });
      }

      const payId = generateId('pay');
      tx.set(doc(db, 'users', uid, 'payments', payId), {
        uid,
        plan: 'free',
        amountInr: 0,
        orderId: cleanOrderId,
        paymentId: cleanPaymentId,
        status: 'downgraded',
        createdAt: serverTimestamp(),
      });

      const histId = generateId('sub');
      tx.set(doc(db, 'users', uid, 'subscriptionHistory', histId), {
        uid,
        plan: 'free',
        previousPlan: prevPlan,
        action: 'downgraded',
        amountInr: 0,
        paymentRef: cleanOrderId,
        note: 'Returned to permanently Free Plan (₹0).',
        expiresAt: 0,
        createdAt: serverTimestamp(),
      });
    });
  };

  try {
    await attemptDowngrade();
  } catch (firstError) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) {
      return;
    }
    if (isTransientFirestoreSyncError(firstError)) {
      try {
        await auth.currentUser.getIdToken(true);
      } catch {
        // Ignore token refresh failure before retry
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!auth.currentUser || auth.currentUser.uid !== uid) {
        return;
      }
      try {
        await attemptDowngrade();
        return;
      } catch (retryError) {
        if (!auth.currentUser || auth.currentUser.uid !== uid) {
          return;
        }
        handleFirestoreError(retryError, OperationType.UPDATE, userPath);
      }
    }
    handleFirestoreError(firstError, OperationType.UPDATE, userPath);
  }
}

export function subscribeChats(
  uid: string,
  onData: (chats: ChatSession[]) => void
): Unsubscribe {
  const path = `users/${uid}/chats`;
  const q = query(
    collection(db, 'users', uid, 'chats'),
    where('uid', '==', uid),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatSession[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid),
          title: String(data.title || 'New Chat'),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function createChatSession(
  uid: string,
  title: string
): Promise<string> {
  const chatId = generateId('chat');
  const path = `users/${uid}/chats/${chatId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'chats', chatId), {
      uid,
      title: title.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function renameChatSession(
  uid: string,
  chatId: string,
  newTitle: string
): Promise<void> {
  const cleanTitle = newTitle.trim().slice(0, 120);
  if (!cleanTitle) return;
  const path = `users/${uid}/chats/${chatId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'chats', chatId), {
      title: cleanTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChatSession(
  uid: string,
  chatId: string
): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'chats', chatId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMessages(
  uid: string,
  chatId: string,
  onData: (messages: ChatMessage[]) => void
): Unsubscribe {
  const path = `users/${uid}/chats/${chatId}/messages`;
  const q = query(
    collection(db, 'users', uid, 'chats', chatId, 'messages'),
    where('uid', '==', uid),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatMessage[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid),
          role: data.role === 'user' ? 'user' : 'assistant',
          content: String(data.content || ''),
          timestamp: toMillis(data.createdAt),
          detectedLanguage: data.detectedLanguage
            ? String(data.detectedLanguage)
            : undefined,
          modelUsed: data.modelUsed ? String(data.modelUsed) : undefined,
          action: data.action ? (data.action as AgentAction) : undefined,
          taskPlan: data.taskPlan ? (data.taskPlan as ParsedTaskPlan) : undefined,
          memorySaved: data.memorySaved
            ? (data.memorySaved as MemorySaveRecord)
            : undefined,
        };
      });
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function addChatMessage(
  uid: string,
  chatId: string,
  msg: {
    role: 'user' | 'assistant';
    content: string;
    detectedLanguage?: string;
    modelUsed?: string;
    action?: AgentAction;
    taskPlan?: ParsedTaskPlan;
    memorySaved?: MemorySaveRecord;
  }
): Promise<string> {
  const messageId = generateId('msg');
  const path = `users/${uid}/chats/${chatId}/messages/${messageId}`;
  const payload: Record<string, unknown> = {
    uid,
    role: msg.role,
    content: msg.content.slice(0, 20000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (msg.detectedLanguage) {
    payload.detectedLanguage = msg.detectedLanguage.slice(0, 40);
  }
  if (msg.modelUsed) {
    payload.modelUsed = msg.modelUsed.slice(0, 64);
  }
  if (msg.action) {
    payload.action = stripUndefinedDeep(msg.action);
  }
  if (msg.taskPlan) {
    payload.taskPlan = stripUndefinedDeep(msg.taskPlan);
  }
  if (msg.memorySaved) {
    payload.memorySaved = stripUndefinedDeep(msg.memorySaved);
  }

  try {
    await setDoc(doc(db, 'users', uid, 'chats', chatId, 'messages', messageId), payload);
    void updateDoc(doc(db, 'users', uid, 'chats', chatId), {
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMessageActionState(
  uid: string,
  chatId: string,
  messageId: string,
  action: AgentAction
): Promise<void> {
  const path = `users/${uid}/chats/${chatId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'chats', chatId, 'messages', messageId), {
      action: stripUndefinedDeep(action),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeHisab(
  uid: string,
  onData: (entries: HisabEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/hisab`;
  const q = query(
    collection(db, 'users', uid, 'hisab'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid),
            title: String(data.title || ''),
            amount: Number(data.amount || 0),
            type: data.type === 'income' ? 'income' : 'expense',
            category: String(data.category || 'General'),
            createdAt: toMillis(data.createdAt),
          };
        })
      );
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function addHisabEntry(
  uid: string,
  item: { title: string; amount: number; type: 'expense' | 'income'; category: string }
): Promise<string> {
  const entryId = generateId('hisab');
  const path = `users/${uid}/hisab/${entryId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'hisab', entryId), {
      uid,
      title: item.title.slice(0, 160),
      amount: Math.max(1, Math.min(100000000, Number(item.amount))),
      type: item.type,
      category: (item.category || 'General').slice(0, 64),
      createdAt: serverTimestamp(),
    });
    return entryId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteHisabEntry(uid: string, entryId: string): Promise<void> {
  const path = `users/${uid}/hisab/${entryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'hisab', entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeNotes(
  uid: string,
  onData: (notes: NoteEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/notes`;
  const q = query(
    collection(db, 'users', uid, 'notes'),
    where('uid', '==', uid),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    async (snap) => {
      try {
        const decryptedNotes = await Promise.all(
          snap.docs.map(async (d) => {
            const data = d.data();
            const rawContent = String(data.content || '');
            let plainContent = rawContent;
            try {
              plainContent = await decryptVaultText(uid, rawContent);
            } catch {
              // Keep raw fallback text if decryption fails on an entry
            }
            return {
              id: d.id,
              uid: String(data.uid),
              title: String(data.title || ''),
              content: plainContent,
              createdAt: toMillis(data.createdAt),
              updatedAt: toMillis(data.updatedAt),
            };
          })
        );
        onData(decryptedNotes);
      } catch (err) {
        console.warn(`Firestore notes decrypt handler warning (${path}):`, err);
        onData([]);
      }
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function addNoteEntry(
  uid: string,
  item: { title: string; content: string }
): Promise<string> {
  const noteId = generateId('note');
  const path = `users/${uid}/notes/${noteId}`;
  try {
    const encryptedContent = await encryptVaultText(uid, item.content);
    await setDoc(doc(db, 'users', uid, 'notes', noteId), {
      uid,
      title: item.title.slice(0, 160),
      content: encryptedContent.slice(0, 10000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return noteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteNoteEntry(uid: string, noteId: string): Promise<void> {
  const path = `users/${uid}/notes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeCodeSnippets(
  uid: string,
  onData: (items: CodeSnippet[]) => void
): Unsubscribe {
  const path = `users/${uid}/codeSnippets`;
  const q = query(
    collection(db, 'users', uid, 'codeSnippets'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid),
            title: String(data.title || ''),
            language: String(data.language || 'typescript'),
            code: String(data.code || ''),
            createdAt: toMillis(data.createdAt),
          };
        })
      );
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function addCodeSnippet(
  uid: string,
  item: { title: string; language: string; code: string }
): Promise<string> {
  const snippetId = generateId('code');
  const path = `users/${uid}/codeSnippets/${snippetId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'codeSnippets', snippetId), {
      uid,
      title: item.title.slice(0, 160),
      language: item.language.slice(0, 40),
      code: item.code.slice(0, 50000),
      createdAt: serverTimestamp(),
    });
    return snippetId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCodeSnippet(uid: string, snippetId: string): Promise<void> {
  const path = `users/${uid}/codeSnippets/${snippetId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'codeSnippets', snippetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMediaItems(
  uid: string,
  onData: (items: MediaItem[]) => void
): Unsubscribe {
  const path = `users/${uid}/mediaItems`;
  const q = query(
    collection(db, 'users', uid, 'mediaItems'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid),
            title: String(data.title || ''),
            mediaType: (data.mediaType as MediaItem['mediaType']) || 'image',
            summary: String(data.summary || ''),
            storagePath: String(data.storagePath || ''),
            downloadUrl: String(data.downloadUrl || ''),
            mimeType: data.mimeType ? String(data.mimeType) : undefined,
            sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : undefined,
            sourceApp: data.sourceApp ? String(data.sourceApp) : undefined,
            vaultFolder: data.vaultFolder ? String(data.vaultFolder) : undefined,
            tags: Array.isArray(data.tags)
              ? data.tags.map((t) => String(t)).filter(Boolean).slice(0, 10)
              : undefined,
            mediaActionType: data.mediaActionType
              ? (String(data.mediaActionType) as MediaActionType)
              : undefined,
            isEdited: typeof data.isEdited === 'boolean' ? data.isEdited : undefined,
            createdAt: toMillis(data.createdAt),
          };
        })
      );
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export interface MediaVaultExtendedMeta {
  sourceApp?: string;
  vaultFolder?: string;
  tags?: string[];
  mediaActionType?: MediaActionType;
  isEdited?: boolean;
}

function buildOptionalMediaMetaFields(meta?: MediaVaultExtendedMeta): Record<string, unknown> {
  if (!meta) return {};
  const extra: Record<string, unknown> = {};
  if (meta.sourceApp?.trim()) {
    extra.sourceApp = meta.sourceApp.trim().slice(0, 64);
  }
  if (meta.vaultFolder?.trim()) {
    extra.vaultFolder = meta.vaultFolder.trim().slice(0, 64);
  }
  if (
    meta.mediaActionType === 'video_edit' ||
    meta.mediaActionType === 'video_generate' ||
    meta.mediaActionType === 'image_generate' ||
    meta.mediaActionType === 'media_import'
  ) {
    extra.mediaActionType = meta.mediaActionType;
  }
  if (typeof meta.isEdited === 'boolean') {
    extra.isEdited = meta.isEdited;
  }
  if (Array.isArray(meta.tags)) {
    const cleanTags = Array.from(
      new Set(
        meta.tags
          .map((t) => String(t || '').trim().replace(/^#/, '').slice(0, 32))
          .filter(Boolean)
      )
    ).slice(0, 10);
    if (cleanTags.length > 0) {
      extra.tags = cleanTags;
    }
  }
  return extra;
}

export async function uploadMediaFileToVault(
  uid: string,
  file: File,
  title: string,
  summary: string,
  onProgress?: (percent: number) => void,
  meta?: MediaVaultExtendedMeta
): Promise<string> {
  const mediaId = generateId('media');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `users/${uid}/media/${mediaId}_${safeName}`;
  const fileRef = storageRef(storage, storagePath);

  const mediaType: MediaItem['mediaType'] = file.type.startsWith('video/')
    ? 'video'
    : file.type.startsWith('audio/')
      ? 'audio'
      : 'image';

  const uploadTask = uploadBytesResumable(fileRef, file, {
    contentType: file.type || 'application/octet-stream',
  });

  await new Promise<void>((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (err) => reject(err),
      () => resolve()
    );
  });

  const downloadUrl = await getDownloadURL(fileRef);
  const path = `users/${uid}/mediaItems/${mediaId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'mediaItems', mediaId), {
      uid,
      title: (title || file.name).slice(0, 160),
      mediaType,
      summary: (summary || `${file.name} uploaded to Firebase Storage`).slice(0, 1000),
      storagePath: storagePath.slice(0, 500),
      downloadUrl: downloadUrl.slice(0, 2000),
      mimeType: (file.type || 'application/octet-stream').slice(0, 100),
      sizeBytes: file.size,
      ...buildOptionalMediaMetaFields(meta),
      createdAt: serverTimestamp(),
    });
    return mediaId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveMediaStudioRecordToVault(
  uid: string,
  params: {
    title: string;
    mediaType: MediaItem['mediaType'];
    summary: string;
    downloadUrl: string;
    storagePath?: string;
    mimeType?: string;
    sizeBytes?: number;
    meta?: MediaVaultExtendedMeta;
  }
): Promise<string> {
  const mediaId = generateId('media');
  const path = `users/${uid}/mediaItems/${mediaId}`;
  const cleanTitle = (params.title || 'Studio Media Asset').trim().slice(0, 160);
  const cleanSummary = (params.summary || 'Saved from Cross-App Media Studio').trim().slice(0, 1000);
  const cleanStoragePath = (params.storagePath || `studio/${params.mediaType}/${mediaId}`)
    .trim()
    .slice(0, 500);
  const cleanDownloadUrl = (params.downloadUrl || 'https://photos.google.com/')
    .trim()
    .slice(0, 2000);

  let timerId: number | undefined;
  try {
    await Promise.race([
      setDoc(doc(db, 'users', uid, 'mediaItems', mediaId), {
        uid,
        title: cleanTitle || 'Studio Media Asset',
        mediaType: params.mediaType,
        summary: cleanSummary || 'Saved from Cross-App Media Studio',
        storagePath: cleanStoragePath,
        downloadUrl: cleanDownloadUrl,
        ...(params.mimeType ? { mimeType: params.mimeType.slice(0, 100) } : {}),
        ...(typeof params.sizeBytes === 'number' && params.sizeBytes >= 0
          ? { sizeBytes: params.sizeBytes }
          : {}),
        ...buildOptionalMediaMetaFields(params.meta),
        createdAt: serverTimestamp(),
      }),
      new Promise<never>((_, reject) => {
        timerId = window.setTimeout(
          () => reject(new Error('Media Vault save timed out (4.5s). Please retry.')),
          4500
        );
      }),
    ]);
    return mediaId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('timed out')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  } finally {
    if (timerId !== undefined) window.clearTimeout(timerId);
  }
}

export async function uploadGeneratedChatImage(
  uid: string,
  dataUrl: string,
  vaultMeta?: {
    title?: string;
    summary?: string;
    saveToMediaVault?: boolean;
    sourceApp?: string;
    vaultFolder?: string;
    tags?: string[];
    mediaActionType?: MediaActionType;
    isEdited?: boolean;
  }
): Promise<string | null> {
  try {
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
    if (!match) return null;
    const mimeType = match[1] || 'image/png';
    const base64 = match[2];
    const binaryStr = atob(base64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i += 1) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
    const imgId = generateId('chatimg');
    const storagePath = `users/${uid}/media/${imgId}.${ext}`;
    const fileRef = storageRef(storage, storagePath);
    const uploadTask = uploadBytesResumable(fileRef, new Blob([bytes], { type: mimeType }), {
      contentType: mimeType,
    });
    await new Promise<void>((resolve, reject) => {
      uploadTask.on(
        'state_changed',
        undefined,
        (err) => reject(err),
        () => resolve()
      );
    });
    const downloadUrl = await getDownloadURL(fileRef);

    if (vaultMeta?.saveToMediaVault !== false) {
      const mediaId = generateId('media');
      const cleanTitle = (vaultMeta?.title || `Chat Image ${new Date().toLocaleDateString('en-IN')}`)
        .trim()
        .slice(0, 160);
      const cleanSummary = (vaultMeta?.summary || 'Auto-saved from chat to Firebase Media Vault')
        .trim()
        .slice(0, 1000);
      try {
        await setDoc(doc(db, 'users', uid, 'mediaItems', mediaId), {
          uid,
          title: cleanTitle || 'Chat Image',
          mediaType: 'image',
          summary: cleanSummary || 'Auto-saved from chat',
          storagePath: storagePath.slice(0, 500),
          downloadUrl: downloadUrl.slice(0, 2000),
          mimeType: mimeType.slice(0, 100),
          sizeBytes: bytes.byteLength,
          ...buildOptionalMediaMetaFields({
            sourceApp: vaultMeta?.sourceApp || 'AI Studio',
            vaultFolder: vaultMeta?.vaultFolder || 'Generated',
            tags: vaultMeta?.tags,
            mediaActionType: vaultMeta?.mediaActionType || 'image_generate',
            isEdited: vaultMeta?.isEdited ?? false,
          }),
          createdAt: serverTimestamp(),
        });
      } catch (vaultErr) {
        console.warn('Could not index chat image in Media Vault:', vaultErr);
      }
    }

    return downloadUrl;
  } catch (err) {
    console.warn('Could not upload generated chat image to storage:', err);
    return null;
  }
}

export async function deleteMediaItem(
  uid: string,
  item: MediaItem
): Promise<void> {
  if (item.storagePath) {
    try {
      await deleteObject(storageRef(storage, item.storagePath));
    } catch {
      // Proceed to delete metadata if object was already removed
    }
  }
  const path = `users/${uid}/mediaItems/${item.id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'mediaItems', item.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePayments(
  uid: string,
  onData: (payments: PaymentRecord[]) => void
): Unsubscribe {
  const path = `users/${uid}/payments`;
  const q = query(
    collection(db, 'users', uid, 'payments'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid),
            plan: (data.plan as PlanTier) || 'free',
            amountInr: Number(data.amountInr || 0),
            orderId: String(data.orderId || ''),
            paymentId: String(data.paymentId || ''),
            status: data.status === 'downgraded' ? 'downgraded' : 'verified',
            createdAt: toMillis(data.createdAt),
          };
        })
      );
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

// AI Call Secretary & Fraud Shield (AES-GCM Encrypted Call Transcripts & Summaries)
export function subscribeCallLogs(
  uid: string,
  onData: (logs: CallLogEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/callLogs`;
  const q = query(
    collection(db, 'users', uid, 'callLogs'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    async (snap) => {
      const items = await Promise.all(
        snap.docs.map(async (d) => {
          const data = d.data();
          const rawSummary = String(data.encryptedSummary || '');
          const rawTranscript = String(data.encryptedTranscript || '');
          const [summary, transcript] = await Promise.all([
            decryptVaultText(uid, rawSummary),
            decryptVaultText(uid, rawTranscript),
          ]);
          return {
            id: d.id,
            uid: String(data.uid),
            callerNumber: String(data.callerNumber || 'Unknown'),
            callerLabel: String(data.callerLabel || 'Unknown Caller'),
            riskLevel:
              data.riskLevel === 'scam' || data.riskLevel === 'suspicious'
                ? data.riskLevel
                : 'safe',
            fraudIndicators: Array.isArray(data.fraudIndicators)
              ? data.fraudIndicators.map((x) => String(x))
              : [],
            summary,
            transcript,
            dismissedAlert: Boolean(data.dismissedAlert),
            isEncrypted: isEncryptedPayload(rawSummary) || isEncryptedPayload(rawTranscript),
            createdAt: toMillis(data.createdAt),
          } satisfies CallLogEntry;
        })
      );
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function addCallLog(
  uid: string,
  entry: {
    callerNumber: string;
    callerLabel: string;
    riskLevel: 'safe' | 'suspicious' | 'scam';
    fraudIndicators: string[];
    summary: string;
    transcript: string;
  }
): Promise<string> {
  const callId = generateId('call');
  const path = `users/${uid}/callLogs/${callId}`;
  try {
    const [encryptedSummary, encryptedTranscript] = await Promise.all([
      encryptVaultText(uid, entry.summary),
      encryptVaultText(uid, entry.transcript),
    ]);

    await setDoc(doc(db, 'users', uid, 'callLogs', callId), {
      uid,
      callerNumber: (entry.callerNumber || 'Unknown').slice(0, 40),
      callerLabel: (entry.callerLabel || 'Unknown Caller').slice(0, 120),
      riskLevel: entry.riskLevel,
      fraudIndicators: entry.fraudIndicators.slice(0, 12).map((s) => String(s).slice(0, 80)),
      encryptedSummary: encryptedSummary.slice(0, 4000),
      encryptedTranscript: encryptedTranscript.slice(0, 25000),
      dismissedAlert: false,
      createdAt: serverTimestamp(),
    });
    return callId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function dismissCallAlert(uid: string, callId: string): Promise<void> {
  const path = `users/${uid}/callLogs/${callId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'callLogs', callId), {
      dismissedAlert: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCallLog(uid: string, callId: string): Promise<void> {
  const path = `users/${uid}/callLogs/${callId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'callLogs', callId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Proactive Voice & Smart Lock-Screen Alarms
export function subscribeAlarms(
  uid: string,
  onData: (alarms: VoiceAlarm[]) => void
): Unsubscribe {
  const path = `users/${uid}/alarms`;
  const q = query(
    collection(db, 'users', uid, 'alarms'),
    where('uid', '==', uid),
    orderBy('timeHHMM', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid: String(data.uid),
            title: String(data.title || 'Voice Reminder'),
            spokenMessage: String(data.spokenMessage || ''),
            timeHHMM: String(data.timeHHMM || '12:00'),
            repeatDaily: Boolean(data.repeatDaily),
            enabled: Boolean(data.enabled),
            lastTriggeredDate: data.lastTriggeredDate
              ? String(data.lastTriggeredDate)
              : undefined,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        })
      );
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function addVoiceAlarm(
  uid: string,
  alarm: {
    title: string;
    spokenMessage: string;
    timeHHMM: string;
    repeatDaily: boolean;
  }
): Promise<string> {
  const alarmId = generateId('alm');
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'alarms', alarmId), {
      uid,
      title: alarm.title.slice(0, 160),
      spokenMessage: alarm.spokenMessage.slice(0, 500),
      timeHHMM: alarm.timeHHMM,
      repeatDaily: alarm.repeatDaily,
      enabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return alarmId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleVoiceAlarm(
  uid: string,
  alarmId: string,
  enabled: boolean
): Promise<void> {
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alarms', alarmId), {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAlarmTriggered(
  uid: string,
  alarmId: string,
  dateKey: string,
  keepEnabled: boolean
): Promise<void> {
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alarms', alarmId), {
      lastTriggeredDate: dateKey.slice(0, 20),
      enabled: keepEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVoiceAlarm(uid: string, alarmId: string): Promise<void> {
  const path = `users/${uid}/alarms/${alarmId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'alarms', alarmId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Global Razorpay Payment Settings (config/paymentSettings) & Super Admin Management
export function subscribePaymentSettings(
  onData: (settings: PaymentSettingsConfig) => void
): Unsubscribe {
  const path = 'config/paymentSettings';
  return onSnapshot(
    doc(db, 'config', 'paymentSettings'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PAYMENT_SETTINGS);
        return;
      }
      const data = snap.data();
      onData({
        gateway: 'razorpay',
        gatewayMode: data.gatewayMode === 'live' ? 'live' : 'sandbox',
        merchantName: String(data.merchantName || DEFAULT_PAYMENT_SETTINGS.merchantName),
        // Permanent product pricing locked at ₹399 (Pro) and ₹599 (Ultra Pro)
        proPriceInr: PERMANENT_PLAN_PRICES_INR.pro,
        ultraPriceInr: PERMANENT_PLAN_PRICES_INR.ultra,
        paymentsEnabled:
          typeof data.paymentsEnabled === 'boolean' ? data.paymentsEnabled : true,
        updatedBy: String(data.updatedBy || DEFAULT_PAYMENT_SETTINGS.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_PAYMENT_SETTINGS);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function savePaymentSettings(
  adminEmail: string,
  next: Omit<PaymentSettingsConfig, 'updatedAt' | 'updatedBy'>
): Promise<void> {
  const path = 'config/paymentSettings';
  const payload: Record<string, unknown> = {
    gateway: 'razorpay',
    gatewayMode: next.gatewayMode === 'live' ? 'live' : 'sandbox',
    merchantName: next.merchantName.trim().slice(0, 120) || 'AI Memory Pass',
    proPriceInr: PERMANENT_PLAN_PRICES_INR.pro,
    ultraPriceInr: PERMANENT_PLAN_PRICES_INR.ultra,
    paymentsEnabled: Boolean(next.paymentsEnabled),
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'config', 'paymentSettings'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeAllUsersForAdmin(
  onData: (users: UserProfile[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'users';
  return onSnapshot(
    collection(db, 'users'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items: UserProfile[] = docs
        .map((d) => mapUserProfileDoc(d.id, (d.data() || {}) as Record<string, unknown>))
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Users (${msg}).`);
    }
  );
}

export async function adminUpdateUserPlan(
  targetUid: string,
  plan: PlanTier,
  options?: {
    adminEmail?: string;
    mode?: 'change' | 'renew';
    note?: string;
  }
): Promise<void> {
  const userPath = `users/${targetUid}`;
  try {
    if (options?.adminEmail) {
      const res = await fetchWithFirebaseAuth('/api/subscription/admin-update', {
        method: 'POST',
        body: JSON.stringify({
          adminEmail: options.adminEmail,
          targetUid,
          plan,
          mode: options.mode || 'change',
          note: options.note,
        }),
      });
      const parsed = await safeParseJsonResponse(res, '/api/subscription/admin-update');
      if (parsed.ok) {
        return;
      }
      if (res.status === 401 || res.status === 403 || res.status === 400) {
        throw new Error(parsed.errorMessage || 'Admin authorization failed.');
      }
    }

    // Direct Firestore fallback (admin rules enforce isAdmin())
    const snap = await getDoc(doc(db, 'users', targetUid));
    const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
    const prevPlan: PlanTier =
      existingData.activePlan === 'pro' || existingData.activePlan === 'ultra'
        ? existingData.activePlan
        : 'free';
    const existingExp = Number(existingData.subscriptionExpiresAt || 0);
    const now = Date.now();
    const isRenewal = options?.mode === 'renew' && plan !== 'free';
    const nextExpiresAt =
      plan === 'free'
        ? 0
        : isRenewal && existingExp > now
          ? existingExp + SUBSCRIPTION_BILLING_PERIOD_MS
          : now + SUBSCRIPTION_BILLING_PERIOD_MS;
    const cycleStart = plan === 'free' ? 0 : now;
    const cycleEnd = plan === 'free' ? 0 : now + SUBSCRIPTION_BILLING_PERIOD_MS;
    const monthlyKey = plan === 'free' ? undefined : `${plan}_cycle_${cycleStart}`;

    const userUpdate: Record<string, unknown> = {
      activePlan: plan,
      activeModel: PLAN_CATALOG[plan].modelId,
      subscriptionStatus: plan === 'free' ? 'free' : 'active',
      subscriptionStartedAt: plan === 'free' ? 0 : now,
      subscriptionExpiresAt: nextExpiresAt,
      billingCycleStart: cycleStart,
      billingCycleEnd: cycleEnd,
      lastSubscriptionPlan: prevPlan,
      updatedAt: serverTimestamp(),
    };
    if (plan !== 'free' && monthlyKey) {
      userUpdate.monthlyUsageKey = monthlyKey;
      userUpdate.monthlyMessagesUsed = 0;
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUid), userUpdate);

    const action: SubscriptionHistoryAction =
      plan === 'free'
        ? 'downgraded'
        : isRenewal
          ? 'renewed'
          : prevPlan === 'pro' && plan === 'ultra'
            ? 'upgraded'
            : 'activated';

    const histId = generateId('sub');
    batch.set(doc(db, 'users', targetUid, 'subscriptionHistory', histId), {
      uid: targetUid,
      plan,
      previousPlan: prevPlan,
      action,
      amountInr: PERMANENT_PLAN_PRICES_INR[plan],
      note:
        options?.note?.trim().slice(0, 300) ||
        `Admin updated subscription to ${PLAN_CATALOG[plan].name}.`,
      actorEmail: (options?.adminEmail || 'admin').slice(0, 160),
      expiresAt: nextExpiresAt,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function adminSetUserSuspended(
  targetUid: string,
  suspended: boolean,
  reason = 'Account suspended by Super Admin.'
): Promise<void> {
  const userPath = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      isSuspended: Boolean(suspended),
      suspendedReason: suspended ? reason.trim().slice(0, 300) : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}


export function subscribeUserSubscriptionHistory(
  uid: string,
  onData: (entries: SubscriptionHistoryEntry[]) => void
): Unsubscribe {
  const path = `users/${uid}/subscriptionHistory`;
  const q = query(
    collection(db, 'users', uid, 'subscriptionHistory'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      onData(
        docs.map((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          return {
            id: d.id,
            uid: String(data.uid || uid),
            plan: (data.plan as PlanTier) || 'free',
            previousPlan: data.previousPlan ? (data.previousPlan as PlanTier) : undefined,
            action: (data.action as SubscriptionHistoryAction) || 'activated',
            amountInr: Number(data.amountInr || 0),
            paymentRef: data.paymentRef ? String(data.paymentRef) : undefined,
            orderId: data.orderId ? String(data.orderId) : undefined,
            paymentId: data.paymentId ? String(data.paymentId) : undefined,
            note: data.note ? String(data.note) : undefined,
            actorEmail: data.actorEmail ? String(data.actorEmail) : undefined,
            expiresAt:
              typeof data.expiresAt === 'number' && data.expiresAt > 0
                ? data.expiresAt
                : undefined,
            createdAt: toMillis(data.createdAt),
          } satisfies SubscriptionHistoryEntry;
        })
      );
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore LIST error (${path}):`, msg);
    }
  );
}

export async function fetchServerSubscriptionStatus(): Promise<SubscriptionUsageSnapshot | null> {
  try {
    const res = await fetchWithFirebaseAuth('/api/subscription/status');
    const parsed = await safeParseJsonResponse<{ subscription?: SubscriptionUsageSnapshot }>(
      res,
      '/api/subscription/status'
    );
    if (!parsed.ok || !parsed.data?.subscription) return null;
    return parsed.data.subscription;
  } catch {
    return null;
  }
}

// Super Admin v2: Dynamic Pricing Settings (config/pricingSettings)
export function subscribePricingSettings(
  onData: (settings: PricingSettingsConfig) => void
): Unsubscribe {
  const path = 'config/pricingSettings';
  return onSnapshot(
    doc(db, 'config', 'pricingSettings'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PRICING_SETTINGS);
        return;
      }
      const data = snap.data();
      onData({
        // Permanent product plan pricing locked at ₹399 (Pro) and ₹599 (Ultra Pro)
        proPriceInr: PERMANENT_PLAN_PRICES_INR.pro,
        ultraPriceInr: PERMANENT_PLAN_PRICES_INR.ultra,
        proSubtitle: data.proSubtitle
          ? String(data.proSubtitle)
          : DEFAULT_PRICING_SETTINGS.proSubtitle,
        ultraSubtitle: data.ultraSubtitle
          ? String(data.ultraSubtitle)
          : DEFAULT_PRICING_SETTINGS.ultraSubtitle,
        updatedBy: String(data.updatedBy || DEFAULT_PRICING_SETTINGS.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_PRICING_SETTINGS);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function savePricingSettings(
  adminEmail: string,
  next: Omit<PricingSettingsConfig, 'updatedAt' | 'updatedBy'>
): Promise<void> {
  const path = 'config/pricingSettings';
  const payload: Record<string, unknown> = {
    proPriceInr: PERMANENT_PLAN_PRICES_INR.pro,
    ultraPriceInr: PERMANENT_PLAN_PRICES_INR.ultra,
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  if (next.proSubtitle && next.proSubtitle.trim()) {
    payload.proSubtitle = next.proSubtitle.trim().slice(0, 160);
  }
  if (next.ultraSubtitle && next.ultraSubtitle.trim()) {
    payload.ultraSubtitle = next.ultraSubtitle.trim().slice(0, 160);
  }
  try {
    await setDoc(doc(db, 'config', 'pricingSettings'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Super Admin v2: Usage Quota & Message Rate Limits (config/quotaSettings)
export function subscribeQuotaSettings(
  onData: (settings: QuotaSettingsConfig) => void
): Unsubscribe {
  const path = 'config/quotaSettings';
  return onSnapshot(
    doc(db, 'config', 'quotaSettings'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_QUOTA_SETTINGS);
        return;
      }
      const data = snap.data();
      const scope: QuotaLimitScope =
        data.limitScope === 'monthly' ||
        data.limitScope === 'hourly' ||
        data.limitScope === 'session'
          ? data.limitScope
          : 'daily';
      const freeDailyLimit = Math.max(
        1,
        Number(data.freeDailyLimit ?? data.freeLimit ?? DEFAULT_QUOTA_SETTINGS.freeDailyLimit)
      );
      const freeMonthlyLimit = Math.max(
        freeDailyLimit,
        Number(data.freeMonthlyLimit ?? DEFAULT_QUOTA_SETTINGS.freeMonthlyLimit ?? 100)
      );
      const proMonthlyLimit = Math.max(
        1,
        Number(data.proMonthlyLimit ?? data.proLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.pro)
      );
      const ultraMonthlyLimit = Math.max(
        1,
        Number(data.ultraMonthlyLimit ?? data.ultraLimit ?? PERMANENT_PAID_MONTHLY_QUOTAS.ultra)
      );
      onData({
        enforced: typeof data.enforced === 'boolean' ? data.enforced : true,
        limitScope: scope,
        freeLimit: freeDailyLimit,
        proLimit: proMonthlyLimit,
        ultraLimit: ultraMonthlyLimit,
        freeDailyLimit,
        freeMonthlyLimit,
        proMonthlyLimit,
        ultraMonthlyLimit,
        updatedBy: String(data.updatedBy || DEFAULT_QUOTA_SETTINGS.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_QUOTA_SETTINGS);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function saveQuotaSettings(
  adminEmail: string,
  next: Omit<QuotaSettingsConfig, 'updatedAt' | 'updatedBy'>
): Promise<void> {
  const path = 'config/quotaSettings';
  const freeDaily = Math.max(
    1,
    Math.min(10000, Math.round(Number(next.freeDailyLimit ?? next.freeLimit) || 10))
  );
  const freeMonthly = Math.max(
    freeDaily,
    Math.min(10000, Math.round(Number(next.freeMonthlyLimit ?? 100) || 100))
  );
  const proMonthly = Math.max(
    1,
    Math.min(
      10000,
      Math.round(
        Number(next.proMonthlyLimit ?? next.proLimit) || PERMANENT_PAID_MONTHLY_QUOTAS.pro
      )
    )
  );
  const ultraMonthly = Math.max(
    1,
    Math.min(
      10000,
      Math.round(
        Number(next.ultraMonthlyLimit ?? next.ultraLimit) ||
          PERMANENT_PAID_MONTHLY_QUOTAS.ultra
      )
    )
  );
  const payload = {
    enforced: Boolean(next.enforced),
    limitScope: next.limitScope,
    freeLimit: freeDaily,
    proLimit: proMonthly,
    ultraLimit: ultraMonthly,
    freeDailyLimit: freeDaily,
    freeMonthlyLimit: freeMonthly,
    proMonthlyLimit: proMonthly,
    ultraMonthlyLimit: ultraMonthly,
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'config', 'quotaSettings'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Super Admin v2: Global 58-App Master Switches (config/appMasterSwitches)
export function subscribeAppMasterSwitches(
  onData: (cfg: AppMasterSwitchesConfig) => void
): Unsubscribe {
  const path = 'config/appMasterSwitches';
  return onSnapshot(
    doc(db, 'config', 'appMasterSwitches'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_APP_MASTER_SWITCHES);
        return;
      }
      const data = (snap.data() || {}) as Record<string, unknown>;
      const rawApps =
        data.apps && typeof data.apps === 'object' && !Array.isArray(data.apps)
          ? (data.apps as Record<string, boolean>)
          : {};
      onData({
        apps: {
          ...buildDefaultEnabledApps(),
          ...rawApps,
        },
        updatedBy: String(data.updatedBy || DEFAULT_APP_MASTER_SWITCHES.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_APP_MASTER_SWITCHES);
      if (!auth.currentUser) return;
      console.error(`Firestore GET error (${path}):`, error);
    }
  );
}

export async function saveAppMasterSwitches(
  adminEmail: string,
  apps: Record<string, boolean>
): Promise<void> {
  const path = 'config/appMasterSwitches';
  const fullMap = buildDefaultEnabledApps();
  for (const key of Object.keys(fullMap)) {
    if (typeof apps[key] === 'boolean') {
      fullMap[key] = apps[key];
    }
  }
  try {
    await setDoc(doc(db, 'config', 'appMasterSwitches'), {
      apps: fullMap,
      updatedBy: adminEmail.trim().slice(0, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Super Admin v2: Global Broadcast Alert Banner (config/broadcastAlert)
function normalizeAnnouncementAudience(raw: unknown): AnnouncementAudience {
  return raw === 'free' || raw === 'paid' || raw === 'pro' || raw === 'ultra'
    ? raw
    : 'all';
}

export function subscribeBroadcastAlert(
  onData: (alert: BroadcastAlertConfig) => void
): Unsubscribe {
  const path = 'config/broadcastAlert';
  return onSnapshot(
    doc(db, 'config', 'broadcastAlert'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_BROADCAST_ALERT);
        return;
      }
      const data = snap.data();
      onData({
        active: Boolean(data.active),
        title: String(data.title || ''),
        message: String(data.message || ''),
        severity:
          data.severity === 'warning' || data.severity === 'promo'
            ? data.severity
            : 'info',
        audience: normalizeAnnouncementAudience(data.audience),
        startDate: data.startDate ? String(data.startDate) : '',
        endDate: data.endDate ? String(data.endDate) : '',
        updatedBy: String(data.updatedBy || DEFAULT_BROADCAST_ALERT.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_BROADCAST_ALERT);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function saveBroadcastAlert(
  adminEmail: string,
  alert: Omit<BroadcastAlertConfig, 'updatedAt' | 'updatedBy'>
): Promise<void> {
  const path = 'config/broadcastAlert';
  const payload: Record<string, unknown> = {
    active: Boolean(alert.active),
    title: alert.title.trim().slice(0, 120),
    message: alert.message.trim().slice(0, 500),
    severity: alert.severity,
    audience: normalizeAnnouncementAudience(alert.audience),
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  if (alert.startDate && alert.startDate.trim()) {
    payload.startDate = alert.startDate.trim().slice(0, 20);
  }
  if (alert.endDate && alert.endDate.trim()) {
    payload.endDate = alert.endDate.trim().slice(0, 20);
  }
  try {
    await setDoc(doc(db, 'config', 'broadcastAlert'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Super Admin v2: Promo Code Generator (/promoCodes/{CODE})
export function subscribeAllPromoCodesForAdmin(
  onData: (promos: PromoCodeEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'promoCodes';
  return onSnapshot(
    collection(db, 'promoCodes'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items: PromoCodeEntry[] = docs
        .map((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          const maxRedemptions = Number(data.maxRedemptions || 0);
          return {
            code: String(data.code || d.id),
            discountPercent: Number(data.discountPercent || 0),
            applicablePlans:
              data.applicablePlans === 'pro' || data.applicablePlans === 'ultra'
                ? data.applicablePlans
                : 'all',
            validUntil: String(data.validUntil || ''),
            maxRedemptions: maxRedemptions > 0 ? maxRedemptions : undefined,
            active: Boolean(data.active),
            createdBy: String(data.createdBy || ''),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          } satisfies PromoCodeEntry;
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Promo Codes (${msg}).`);
    }
  );
}

export async function createOrUpdatePromoCode(
  adminEmail: string,
  promo: {
    code: string;
    discountPercent: number;
    applicablePlans: 'all' | 'pro' | 'ultra';
    validUntil: string;
    maxRedemptions?: number;
    active: boolean;
  }
): Promise<string> {
  const cleanCode = promo.code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (cleanCode.length < 2) {
    throw new Error('Promo code must be at least 2 alphanumeric characters.');
  }

  const path = `promoCodes/${cleanCode}`;
  const ref = doc(db, 'promoCodes', cleanCode);
  const discountPercent = Math.max(1, Math.min(95, Math.round(promo.discountPercent)));
  const maxRedemptions =
    typeof promo.maxRedemptions === 'number' && promo.maxRedemptions > 0
      ? Math.min(1000000, Math.round(promo.maxRedemptions))
      : undefined;

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const patch: Record<string, unknown> = {
        discountPercent,
        applicablePlans: promo.applicablePlans,
        validUntil: promo.validUntil,
        active: Boolean(promo.active),
        updatedAt: serverTimestamp(),
      };
      if (maxRedemptions !== undefined) {
        patch.maxRedemptions = maxRedemptions;
      }
      await updateDoc(ref, patch);
    } else {
      const created: Record<string, unknown> = {
        code: cleanCode,
        discountPercent,
        applicablePlans: promo.applicablePlans,
        validUntil: promo.validUntil,
        active: Boolean(promo.active),
        createdBy: adminEmail.trim().slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (maxRedemptions !== undefined) {
        created.maxRedemptions = maxRedemptions;
      }
      await setDoc(ref, created);
    }
    return cleanCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function togglePromoCodeActive(
  code: string,
  active: boolean
): Promise<void> {
  const path = `promoCodes/${code}`;
  try {
    await updateDoc(doc(db, 'promoCodes', code), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePromoCode(code: string): Promise<void> {
  const path = `promoCodes/${code}`;
  try {
    await deleteDoc(doc(db, 'promoCodes', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function validatePromoCodeForUser(
  rawCode: string,
  targetPlan: 'pro' | 'ultra'
): Promise<{
  valid: boolean;
  promo?: PromoCodeEntry;
  reason?: string;
}> {
  const cleanCode = rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (cleanCode.length < 2) {
    return { valid: false, reason: 'Enter a valid promo code.' };
  }

  try {
    const snap = await getDoc(doc(db, 'promoCodes', cleanCode));
    if (!snap.exists()) {
      return { valid: false, reason: 'Promo code not found or inactive.' };
    }
    const data = snap.data();
    if (!data.active) {
      return { valid: false, reason: 'This promo code is currently paused.' };
    }
    const maxRedemptions =
      typeof data.maxRedemptions === 'number' ? data.maxRedemptions : 0;
    const redemptionsCount =
      typeof data.redemptionsCount === 'number' ? data.redemptionsCount : 0;
    if (maxRedemptions > 0 && redemptionsCount >= maxRedemptions) {
      return { valid: false, reason: 'This promo code has reached its maximum usage limit.' };
    }
    const validUntil = String(data.validUntil || '');
    const todayKey = new Date().toISOString().slice(0, 10);
    if (validUntil && validUntil < todayKey) {
      return { valid: false, reason: `Promo code expired on ${validUntil}.` };
    }
    const applicablePlans =
      data.applicablePlans === 'pro' || data.applicablePlans === 'ultra'
        ? data.applicablePlans
        : 'all';
    if (applicablePlans !== 'all' && applicablePlans !== targetPlan) {
      return {
        valid: false,
        reason: `This code applies only to the ${applicablePlans.toUpperCase()} plan.`,
      };
    }

    return {
      valid: true,
      promo: {
        code: String(data.code || cleanCode),
        discountPercent: Number(data.discountPercent || 0),
        applicablePlans,
        validUntil,
        maxRedemptions: maxRedemptions > 0 ? maxRedemptions : undefined,
        active: Boolean(data.active),
        createdBy: String(data.createdBy || ''),
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      },
    };
  } catch {
    return { valid: false, reason: 'Promo code is invalid or inactive.' };
  }
}

// Super Admin v2: Admin Audit Logs (/adminAuditLogs/{logId})
export async function appendAdminAuditLog(params: {
  category: AuditLogCategory;
  action: string;
  details: string;
  actorEmail: string;
  targetId?: string;
}): Promise<void> {
  const logId = generateId('alog');
  const path = `adminAuditLogs/${logId}`;
  const payload: Record<string, unknown> = {
    category: params.category,
    action: params.action.trim().slice(0, 120),
    details: params.details.trim().slice(0, 500),
    actorEmail: params.actorEmail.trim().slice(0, 160),
    createdAt: serverTimestamp(),
  };
  if (params.targetId && params.targetId.trim()) {
    payload.targetId = params.targetId.trim().slice(0, 160);
  }
  try {
    await setDoc(doc(db, 'adminAuditLogs', logId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAdminAuditLogsForAdmin(
  onData: (logs: AdminAuditLogEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'adminAuditLogs';
  return onSnapshot(
    collection(db, 'adminAuditLogs'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items: AdminAuditLogEntry[] = docs
        .map((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          return {
            id: d.id,
            category: (data.category as AuditLogCategory) || 'user',
            action: String(data.action || ''),
            details: String(data.details || ''),
            targetId: data.targetId ? String(data.targetId) : undefined,
            actorEmail: String(data.actorEmail || ''),
            createdAt: toMillis(data.createdAt),
          } satisfies AdminAuditLogEntry;
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Audit Logs (${msg}).`);
    }
  );
}

// Client-side synchronized usage window helper (reconciled with backend counter)
function buildQuotaWindowKey(
  uid: string,
  scope: QuotaLimitScope,
  chatId?: string | null
): string {
  const now = new Date();
  if (scope === 'session') {
    return `amp_quota_${uid}_session_${chatId || 'new'}`;
  }
  const dayKey = now.toISOString().slice(0, 10);
  if (scope === 'hourly') {
    return `amp_quota_${uid}_hour_${dayKey}_${String(now.getUTCHours()).padStart(2, '0')}`;
  }
  return `amp_quota_${uid}_day_${dayKey}`;
}

export function getScopedUsageCount(
  uid: string,
  scope: QuotaLimitScope,
  chatId?: string | null
): number {
  if (typeof window === 'undefined') return 0;
  try {
    const key = buildQuotaWindowKey(uid, scope, chatId);
    const raw = window.localStorage.getItem(key);
    return raw ? Math.max(0, Number(raw) || 0) : 0;
  } catch {
    return 0;
  }
}

export function incrementScopedUsageCount(
  uid: string,
  scope: QuotaLimitScope,
  chatId?: string | null,
  syncFloor?: number
): number {
  if (typeof window === 'undefined') return 1;
  try {
    const key = buildQuotaWindowKey(uid, scope, chatId);
    const current = getScopedUsageCount(uid, scope, chatId);
    const next = Math.max(current, syncFloor ?? current) + 1;
    window.localStorage.setItem(key, String(next));
    return next;
  } catch {
    return 1;
  }
}

// ============================================================================
// Enterprise Admin Features 1-10 Firestore Layer
// ============================================================================

export function getTodayIstDateKey(): string {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function getCurrentIstMonthKey(nowMs = Date.now()): string {
  return new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

// #1 AI Token Usage Accounting
export async function recordUserTokenUsage(
  uid: string,
  _currentProfile: UserProfile | null,
  usage: TokenUsageMetrics
): Promise<void> {
  if (!uid || !usage || !Number.isFinite(usage.totalTokens) || usage.totalTokens <= 0) {
    return;
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return;
  }
  const path = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  const addPrompt = Number.isFinite(usage.promptTokens)
    ? Math.max(0, Math.round(usage.promptTokens))
    : 0;
  const addCompletion = Number.isFinite(usage.candidatesTokens)
    ? Math.max(0, Math.round(usage.candidatesTokens))
    : 0;
  const addTotal = Number.isFinite(usage.totalTokens)
    ? Math.max(0, Math.round(usage.totalTokens))
    : addPrompt + addCompletion;
  const addCost = Number.isFinite(usage.estimatedCostInr)
    ? Math.max(0, Number(usage.estimatedCostInr))
    : 0;

  const attemptRecord = async () => {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return;
    const todayKey = getTodayIstDateKey();
    await runTransaction(db, async (tx) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      const snap = await tx.get(userRef);
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;

      const existingPrompt =
        typeof data.totalPromptTokens === 'number' && Number.isFinite(data.totalPromptTokens)
          ? Math.max(0, data.totalPromptTokens)
          : 0;
      const existingCompletion =
        typeof data.totalCompletionTokens === 'number' && Number.isFinite(data.totalCompletionTokens)
          ? Math.max(0, data.totalCompletionTokens)
          : 0;
      const existingTotal =
        typeof data.totalTokensUsed === 'number' && Number.isFinite(data.totalTokensUsed)
          ? Math.max(0, data.totalTokensUsed)
          : 0;
      const existingDailyUsed =
        data.dailyTokenDate === todayKey &&
        typeof data.dailyTokensUsed === 'number' &&
        Number.isFinite(data.dailyTokensUsed)
          ? Math.max(0, data.dailyTokensUsed)
          : 0;
      const existingCost =
        typeof data.estimatedTokenCostInr === 'number' && Number.isFinite(data.estimatedTokenCostInr)
          ? Math.max(0, data.estimatedTokenCostInr)
          : 0;

      const nextPrompt = Math.max(existingPrompt, existingPrompt + addPrompt);
      const nextCompletion = Math.max(existingCompletion, existingCompletion + addCompletion);
      const nextTotal = Math.max(existingTotal, existingTotal + addTotal);
      const nextDaily = Math.max(existingDailyUsed, existingDailyUsed + addTotal);
      const nextCost = Math.max(existingCost, Number((existingCost + addCost).toFixed(5)));

      tx.update(userRef, {
        totalPromptTokens: nextPrompt,
        totalCompletionTokens: nextCompletion,
        totalTokensUsed: nextTotal,
        dailyTokenDate: todayKey,
        dailyTokensUsed: nextDaily,
        estimatedTokenCostInr: nextCost,
        updatedAt: serverTimestamp(),
      });
    });
  };

  try {
    await attemptRecord();
  } catch (firstError) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return;
    if (isTransientFirestoreSyncError(firstError)) {
      try {
        await auth.currentUser.getIdToken(true);
      } catch {
        // Ignore token refresh failure before retry
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      try {
        await attemptRecord();
        return;
      } catch (retryError) {
        if (!auth.currentUser || auth.currentUser.uid !== uid) return;
        handleFirestoreError(retryError, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(firstError, OperationType.UPDATE, path);
  }
}

// #6 Consume 1 bonus wallet message credit when quota is exceeded
export async function consumeWalletMessageCredit(
  uid: string,
  _currentProfile?: UserProfile | null
): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    return;
  }
  const path = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  const attemptConsume = async () => {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return;
    await runTransaction(db, async (tx) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      const snap = await tx.get(userRef);
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      const credits =
        typeof data.walletMessageCredits === 'number' && Number.isFinite(data.walletMessageCredits)
          ? Math.max(0, data.walletMessageCredits)
          : 0;
      const consumed =
        typeof data.walletMessagesConsumed === 'number' && Number.isFinite(data.walletMessagesConsumed)
          ? Math.max(0, data.walletMessagesConsumed)
          : 0;
      if (consumed + 1 > credits) return;
      tx.update(userRef, {
        walletMessagesConsumed: consumed + 1,
        updatedAt: serverTimestamp(),
      });
    });
  };

  try {
    await attemptConsume();
  } catch (firstError) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return;
    if (isTransientFirestoreSyncError(firstError)) {
      try {
        await auth.currentUser.getIdToken(true);
      } catch {
        // Ignore token refresh failure before retry
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      try {
        await attemptConsume();
        return;
      } catch (retryError) {
        if (!auth.currentUser || auth.currentUser.uid !== uid) return;
        handleFirestoreError(retryError, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(firstError, OperationType.UPDATE, path);
  }
}

export async function adminAdjustUserWallet(params: {
  targetUid: string;
  targetEmail: string;
  type: 'credit' | 'debit';
  messageCreditsDelta: number;
  tokenBonusDelta: number;
  reason: string;
  actorEmail: string;
  currentCredits: number;
  currentConsumed: number;
  currentTokenBonus: number;
}): Promise<void> {
  const userPath = `users/${params.targetUid}`;
  const txId = generateId('wtx');
  const txPath = `walletTransactions/${txId}`;

  const msgDeltaAbs = Math.max(0, Math.round(Math.abs(params.messageCreditsDelta)));
  const tokenDeltaAbs = Math.max(0, Math.round(Math.abs(params.tokenBonusDelta)));
  const signedMsgDelta = params.type === 'credit' ? msgDeltaAbs : -msgDeltaAbs;
  const signedTokenDelta = params.type === 'credit' ? tokenDeltaAbs : -tokenDeltaAbs;

  const remaining = Math.max(0, params.currentCredits - params.currentConsumed);
  const nextRemaining = Math.max(0, remaining + signedMsgDelta);
  const nextTotalCredits = Math.max(0, params.currentConsumed + nextRemaining);
  const nextTokenBonus = Math.max(0, params.currentTokenBonus + signedTokenDelta);

  try {
    await updateDoc(doc(db, 'users', params.targetUid), {
      walletMessageCredits: nextTotalCredits,
      walletTokenBonus: nextTokenBonus,
      updatedAt: serverTimestamp(),
    });

    try {
      await setDoc(doc(db, 'walletTransactions', txId), {
        targetUid: params.targetUid,
        targetEmail: (params.targetEmail || params.targetUid).slice(0, 160),
        type: params.type,
        messageCreditsDelta: signedMsgDelta,
        tokenBonusDelta: signedTokenDelta,
        reason: params.reason.trim().slice(0, 300) || 'Manual wallet adjustment',
        actorEmail: params.actorEmail.trim().slice(0, 160),
        createdAt: serverTimestamp(),
      });
    } catch (txErr) {
      handleFirestoreError(txErr, OperationType.CREATE, txPath);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export function subscribeWalletTransactionsForAdmin(
  onData: (txs: WalletTransactionEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'walletTransactions';
  return onSnapshot(
    collection(db, 'walletTransactions'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items: WalletTransactionEntry[] = docs
        .map((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          return {
            id: d.id,
            targetUid: String(data.targetUid || ''),
            targetEmail: String(data.targetEmail || ''),
            type: data.type === 'debit' ? 'debit' : 'credit',
            messageCreditsDelta: Number(data.messageCreditsDelta || 0),
            tokenBonusDelta: Number(data.tokenBonusDelta || 0),
            reason: String(data.reason || ''),
            actorEmail: String(data.actorEmail || ''),
            createdAt: toMillis(data.createdAt),
          } satisfies WalletTransactionEntry;
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Wallet Transactions (${msg}).`);
    }
  );
}

// #2 Remote App Feature Kill-Switch (config/featureKillSwitch)
export function subscribeFeatureKillSwitch(
  onData: (cfg: FeatureKillSwitchConfig) => void
): Unsubscribe {
  const path = 'config/featureKillSwitch';
  return onSnapshot(
    doc(db, 'config', 'featureKillSwitch'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_FEATURE_KILL_SWITCH);
        return;
      }
      const data = snap.data();
      onData({
        liveVoiceMode: data.liveVoiceMode !== false,
        appAutomation58: data.appAutomation58 !== false,
        callSecretary: data.callSecretary !== false,
        voiceAlarms: data.voiceAlarms !== false,
        codeVault: data.codeVault !== false,
        mediaVault: data.mediaVault !== false,
        autoHisab: data.autoHisab !== false,
        lastActionReason: data.lastActionReason ? String(data.lastActionReason) : '',
        updatedBy: String(data.updatedBy || DEFAULT_FEATURE_KILL_SWITCH.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_FEATURE_KILL_SWITCH);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function saveFeatureKillSwitch(
  adminEmail: string,
  next: Omit<FeatureKillSwitchConfig, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const path = 'config/featureKillSwitch';
  const payload: Record<string, unknown> = {
    liveVoiceMode: Boolean(next.liveVoiceMode),
    appAutomation58: Boolean(next.appAutomation58),
    callSecretary: Boolean(next.callSecretary),
    voiceAlarms: Boolean(next.voiceAlarms),
    codeVault: Boolean(next.codeVault),
    mediaVault: Boolean(next.mediaVault),
    autoHisab: Boolean(next.autoHisab),
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  if (next.lastActionReason && next.lastActionReason.trim()) {
    payload.lastActionReason = next.lastActionReason.trim().slice(0, 300);
  }
  try {
    await setDoc(doc(db, 'config', 'featureKillSwitch'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// #2B Founder-Only Global Emergency App Kill-Switch (config/appKillSwitch)
export function subscribeGlobalKillSwitch(
  onData: (cfg: GlobalKillSwitchConfig) => void
): Unsubscribe {
  const path = 'config/appKillSwitch';
  return onSnapshot(
    doc(db, 'config', 'appKillSwitch'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_GLOBAL_KILL_SWITCH);
        return;
      }
      const data = snap.data();
      onData({
        appShutdown: Boolean(data.appShutdown),
        shutdownTitle:
          String(data.shutdownTitle || DEFAULT_GLOBAL_KILL_SWITCH.shutdownTitle),
        shutdownMessage:
          String(data.shutdownMessage || DEFAULT_GLOBAL_KILL_SWITCH.shutdownMessage),
        updatedBy: String(data.updatedBy || DEFAULT_GLOBAL_KILL_SWITCH.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_GLOBAL_KILL_SWITCH);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function saveGlobalKillSwitch(
  adminEmail: string,
  next: Omit<GlobalKillSwitchConfig, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const path = 'config/appKillSwitch';
  try {
    await setDoc(doc(db, 'config', 'appKillSwitch'), {
      appShutdown: Boolean(next.appShutdown),
      shutdownTitle:
        (next.shutdownTitle || DEFAULT_GLOBAL_KILL_SWITCH.shutdownTitle)
          .trim()
          .slice(0, 140) || DEFAULT_GLOBAL_KILL_SWITCH.shutdownTitle,
      shutdownMessage:
        (next.shutdownMessage || DEFAULT_GLOBAL_KILL_SWITCH.shutdownMessage)
          .trim()
          .slice(0, 500) || DEFAULT_GLOBAL_KILL_SWITCH.shutdownMessage,
      updatedBy: adminEmail.trim().slice(0, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// #4 AI Response Behavior & Tone Override (config/aiBehaviorSettings)
export function subscribeAiBehaviorSettings(
  onData: (cfg: AiBehaviorSettingsConfig) => void
): Unsubscribe {
  const path = 'config/aiBehaviorSettings';
  return onSnapshot(
    doc(db, 'config', 'aiBehaviorSettings'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_AI_BEHAVIOR_SETTINGS);
        return;
      }
      const data = snap.data();
      const tone = data.tonePreset;
      const len = data.responseLength;
      const lang = data.enforceLanguage;
      onData({
        tonePreset:
          tone === 'hinglish_friendly' ||
          tone === 'executive_concise' ||
          tone === 'technical_expert' ||
          tone === 'formal_polite'
            ? tone
            : 'balanced',
        systemPromptOverride: String(data.systemPromptOverride || ''),
        responseLength:
          len === 'concise' || len === 'detailed' ? len : 'balanced',
        enforceLanguage:
          lang === 'en-IN' || lang === 'hi-IN' || lang === 'hinglish'
            ? lang
            : 'auto',
        hindiVoiceEnabled: data.hindiVoiceEnabled !== false,
        statusAnnouncementsEnabled: data.statusAnnouncementsEnabled !== false,
        customErrorMessage: data.customErrorMessage ? String(data.customErrorMessage) : '',
        updatedBy: String(data.updatedBy || DEFAULT_AI_BEHAVIOR_SETTINGS.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_AI_BEHAVIOR_SETTINGS);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function saveAiBehaviorSettings(
  adminEmail: string,
  next: Omit<AiBehaviorSettingsConfig, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const path = 'config/aiBehaviorSettings';
  const payload: Record<string, unknown> = {
    tonePreset: next.tonePreset,
    systemPromptOverride: next.systemPromptOverride.trim().slice(0, 2000),
    responseLength: next.responseLength,
    enforceLanguage: next.enforceLanguage,
    hindiVoiceEnabled: next.hindiVoiceEnabled !== false,
    statusAnnouncementsEnabled: next.statusAnnouncementsEnabled !== false,
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  if (next.customErrorMessage && next.customErrorMessage.trim()) {
    payload.customErrorMessage = next.customErrorMessage.trim().slice(0, 400);
  }
  try {
    await setDoc(doc(db, 'config', 'aiBehaviorSettings'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// #9 Custom Announcement Pop-up Banner Creator (config/popupBanner)
export function subscribePopupBanner(
  onData: (banner: PopupBannerConfig) => void
): Unsubscribe {
  const path = 'config/popupBanner';
  return onSnapshot(
    doc(db, 'config', 'popupBanner'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_POPUP_BANNER);
        return;
      }
      const data = snap.data();
      onData({
        active: Boolean(data.active),
        title: String(data.title || ''),
        message: String(data.message || ''),
        imageUrl: data.imageUrl ? String(data.imageUrl) : '',
        imageStoragePath: data.imageStoragePath ? String(data.imageStoragePath) : '',
        ctaLabel: data.ctaLabel ? String(data.ctaLabel) : '',
        ctaUrl: data.ctaUrl ? String(data.ctaUrl) : '',
        audience: normalizeAnnouncementAudience(data.audience),
        startDate: data.startDate ? String(data.startDate) : '',
        endDate: data.endDate ? String(data.endDate) : '',
        updatedBy: String(data.updatedBy || DEFAULT_POPUP_BANNER.updatedBy),
        updatedAt: toMillis(data.updatedAt),
      });
    },
    (error) => {
      onData(DEFAULT_POPUP_BANNER);
      if (!auth.currentUser) return;
      console.error(`Firestore listener GET error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

export async function savePopupBanner(
  adminEmail: string,
  next: Omit<PopupBannerConfig, 'updatedBy' | 'updatedAt'>
): Promise<void> {
  const path = 'config/popupBanner';
  const payload: Record<string, unknown> = {
    active: Boolean(next.active),
    title: next.title.trim().slice(0, 140),
    message: next.message.trim().slice(0, 600),
    audience: normalizeAnnouncementAudience(next.audience),
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  if (next.imageUrl && next.imageUrl.trim()) {
    payload.imageUrl = next.imageUrl.trim().slice(0, 2000);
  }
  if (next.imageStoragePath && next.imageStoragePath.trim()) {
    payload.imageStoragePath = next.imageStoragePath.trim().slice(0, 500);
  }
  if (next.ctaLabel && next.ctaLabel.trim()) {
    payload.ctaLabel = next.ctaLabel.trim().slice(0, 60);
  }
  if (next.ctaUrl && next.ctaUrl.trim()) {
    const cleanCtaUrl = next.ctaUrl.trim().slice(0, 500);
    if (!/^https?:\/\//i.test(cleanCtaUrl)) {
      throw new Error('CTA link must start with https:// or http://.');
    }
    payload.ctaUrl = cleanCtaUrl;
  }
  if (next.startDate && next.startDate.trim()) {
    payload.startDate = next.startDate.trim().slice(0, 20);
  }
  if (next.endDate && next.endDate.trim()) {
    payload.endDate = next.endDate.trim().slice(0, 20);
  }
  try {
    await setDoc(doc(db, 'config', 'popupBanner'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function uploadAdminPopupBannerImage(
  adminUid: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ downloadUrl: string; storagePath: string }> {
  const imgId = generateId('banner');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `users/${adminUid}/admin_banners/${imgId}_${safeName}`;
  const fileRef = storageRef(storage, storagePath);

  const uploadTask = uploadBytesResumable(fileRef, file, {
    contentType: file.type || 'image/png',
  });

  await new Promise<void>((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (err) => reject(err),
      () => resolve()
    );
  });

  const downloadUrl = await getDownloadURL(fileRef);
  return { downloadUrl, storagePath };
}

// #3 Live User Session & Device Inspector (/userSessions/{uid})
const localSessionStartedAt = new Map<string, number>();

export async function upsertUserSessionHeartbeat(params: {
  uid: string;
  email?: string;
  userName: string;
  deviceType: 'Android APK' | 'Mobile Web' | 'Desktop Web';
  platform: string;
  ipAddress: string;
  currentAction: string;
  activePlan: PlanTier;
  status?: 'active' | 'idle';
}): Promise<void> {
  if (!params.uid || !auth.currentUser || auth.currentUser.uid !== params.uid) return;
  const path = `userSessions/${params.uid}`;
  let startedAt = localSessionStartedAt.get(params.uid);
  if (!startedAt) {
    startedAt = Date.now();
    localSessionStartedAt.set(params.uid, startedAt);
  }
  const payload: Record<string, unknown> = {
    uid: params.uid,
    userName: (params.userName || 'User').slice(0, 120),
    deviceType: params.deviceType,
    platform: (params.platform || 'Web Browser').slice(0, 120),
    ipAddress: (params.ipAddress || 'Unavailable').slice(0, 64),
    currentAction: (params.currentAction || 'Active in Chat').slice(0, 160),
    activePlan: params.activePlan,
    startedAt,
    status: params.status === 'idle' ? 'idle' : 'active',
    lastActiveAt: serverTimestamp(),
  };
  if (params.email) {
    payload.email = params.email.slice(0, 160);
  }
  try {
    await setDoc(doc(db, 'userSessions', params.uid), payload);
  } catch {
    // Non-fatal session telemetry
  }
}

export function subscribeOwnSessionStatus(
  uid: string,
  onTerminated: (meta: { terminatedAt: number; terminatedBy: string }) => void
): Unsubscribe {
  if (!uid) return () => {};
  return onSnapshot(
    doc(db, 'userSessions', uid),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      if (data.status === 'terminated') {
        onTerminated({
          terminatedAt: Number(data.terminatedAt || 0),
          terminatedBy: String(data.terminatedBy || 'Admin'),
        });
      }
    },
    () => {
      // Ignore transient listener errors
    }
  );
}

export async function adminTerminateUserSession(
  targetUid: string,
  actorEmail: string
): Promise<void> {
  const path = `userSessions/${targetUid}`;
  try {
    const resp = await fetchWithFirebaseAuth('/api/admin/sessions/terminate', {
      method: 'POST',
      body: JSON.stringify({
        adminEmail: actorEmail,
        targetUid,
        reason: `Terminated by ${actorEmail}`,
      }),
    });
    const parsed = await safeParseJsonResponse<{ error?: string }>(
      resp,
      '/api/admin/sessions/terminate'
    );
    if (!parsed.ok) {
      throw new Error(parsed.errorMessage || `HTTP ${resp.status}`);
    }
    const existingSnap = await getDoc(doc(db, 'userSessions', targetUid)).catch(() => null);
    if (existingSnap?.exists()) {
      await updateDoc(doc(db, 'userSessions', targetUid), {
        status: 'terminated',
        terminatedAt: Date.now(),
        terminatedBy: actorEmail.trim().slice(0, 160),
      });
    }
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Firebase')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeAllSessionsForAdmin(
  onData: (sessions: UserSessionEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'userSessions';
  return onSnapshot(
    collection(db, 'userSessions'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items: UserSessionEntry[] = docs
        .map((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          const dev = data.deviceType;
          const rawStatus = data.status;
          const status: UserSessionEntry['status'] =
            rawStatus === 'terminated' || rawStatus === 'idle' || rawStatus === 'active'
              ? rawStatus
              : undefined;
          return {
            uid: d.id,
            email: data.email ? String(data.email) : undefined,
            userName: String(data.userName || 'User'),
            deviceType:
              dev === 'Android APK' || dev === 'Mobile Web' ? dev : 'Desktop Web',
            platform: String(data.platform || 'Web'),
            ipAddress: String(data.ipAddress || '—'),
            currentAction: String(data.currentAction || 'Idle'),
            activePlan: (data.activePlan as PlanTier) || 'free',
            startedAt: Number(data.startedAt || 0) || undefined,
            status,
            terminatedAt: Number(data.terminatedAt || 0) || undefined,
            terminatedBy: data.terminatedBy ? String(data.terminatedBy) : undefined,
            lastActiveAt: toMillis(data.lastActiveAt),
          } satisfies UserSessionEntry;
        })
        .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Live Sessions (${msg}).`);
    }
  );
}

// #5 Automated Fraud & Scam Shield Logs (/scamReports/{reportId})
export async function logScamReport(params: {
  uid: string;
  userEmail?: string;
  callerNumber: string;
  callerLabel: string;
  riskLevel: 'suspicious' | 'scam';
  fraudIndicators: string[];
  summary: string;
}): Promise<void> {
  const reportId = generateId('scam');
  const path = `scamReports/${reportId}`;
  const payload: Record<string, unknown> = {
    uid: params.uid,
    callerNumber: (params.callerNumber || 'Unknown').slice(0, 40),
    callerLabel: (params.callerLabel || 'Flagged Caller').slice(0, 120),
    riskLevel: params.riskLevel === 'scam' ? 'scam' : 'suspicious',
    fraudIndicators: params.fraudIndicators.slice(0, 12).map((s) => String(s).slice(0, 80)),
    summary: (params.summary || 'Suspicious call detected by Call Shield').slice(0, 1000),
    createdAt: serverTimestamp(),
  };
  if (params.userEmail) {
    payload.userEmail = params.userEmail.slice(0, 160);
  }
  try {
    await setDoc(doc(db, 'scamReports', reportId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAllScamReportsForAdmin(
  onData: (reports: ScamReportEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'scamReports';
  return onSnapshot(
    collection(db, 'scamReports'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items: ScamReportEntry[] = docs
        .map((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          return {
            id: d.id,
            uid: String(data.uid || ''),
            userEmail: data.userEmail ? String(data.userEmail) : undefined,
            callerNumber: String(data.callerNumber || 'Unknown'),
            callerLabel: String(data.callerLabel || 'Flagged Caller'),
            riskLevel: data.riskLevel === 'scam' ? 'scam' : 'suspicious',
            fraudIndicators: Array.isArray(data.fraudIndicators)
              ? data.fraudIndicators.map((x) => String(x))
              : [],
            summary: String(data.summary || ''),
            createdAt: toMillis(data.createdAt),
          } satisfies ScamReportEntry;
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Scam Shield logs (${msg}).`);
    }
  );
}

export async function deleteScamReport(reportId: string): Promise<void> {
  const path = `scamReports/${reportId}`;
  try {
    await deleteDoc(doc(db, 'scamReports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// #7 Multi-Admin Role & Permission Hierarchy (/adminRoles/{lowercaseEmail})
function normalizeAdminRoleType(raw: unknown): AdminRoleType | null {
  if (
    raw === 'super_admin' ||
    raw === 'admin' ||
    raw === 'support_admin' ||
    raw === 'finance_admin' ||
    raw === 'readonly_admin'
  ) {
    return raw;
  }
  return null;
}

export async function resolveUserAdminRole(
  email?: string | null,
  emailVerified?: boolean
): Promise<AdminRoleType | null> {
  if (!email || !emailVerified) return null;
  const cleanEmail = email.trim().toLowerCase();
  if (isSuperAdminUser(cleanEmail, emailVerified)) {
    return 'super_admin';
  }
  try {
    const snap = await getDoc(doc(db, 'adminRoles', cleanEmail));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data.active) return null;
    return normalizeAdminRoleType(data.role);
  } catch {
    return null;
  }
}

export function subscribeAdminRolesForAdmin(
  onData: (roles: AdminRoleEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'adminRoles';
  return onSnapshot(
    collection(db, 'adminRoles'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items: AdminRoleEntry[] = docs
        .map((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          const role = normalizeAdminRoleType(data.role) || 'support_admin';
          return {
            id: d.id,
            email: String(data.email || d.id),
            role,
            label: data.label ? String(data.label) : '',
            active: Boolean(data.active),
            addedBy: String(data.addedBy || ''),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          } satisfies AdminRoleEntry;
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Admin Roles (${msg}).`);
    }
  );
}

export async function upsertAdminRole(
  actorEmail: string,
  params: {
    email: string;
    role: AdminRoleType;
    label?: string;
    active: boolean;
  }
): Promise<string> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanEmail)) {
    throw new Error('Enter a valid verified Gmail/email address.');
  }
  const path = `adminRoles/${cleanEmail}`;
  const ref = doc(db, 'adminRoles', cleanEmail);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        role: params.role,
        label: (params.label || '').trim().slice(0, 100),
        active: Boolean(params.active),
        addedBy: actorEmail.trim().slice(0, 160),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: cleanEmail,
        role: params.role,
        label: (params.label || '').trim().slice(0, 100),
        active: Boolean(params.active),
        addedBy: actorEmail.trim().slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return cleanEmail;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAdminRole(emailKey: string): Promise<void> {
  const cleanEmail = emailKey.trim().toLowerCase();
  const path = `adminRoles/${cleanEmail}`;
  try {
    await deleteDoc(doc(db, 'adminRoles', cleanEmail));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Founder-only Encrypted Gemini Key Vault Backups (adminVault/geminiKeys & adminVault/clientVault)
// Stores AES-256-GCM ciphertext bundles only — NEVER plaintext API keys.
export async function getEncryptedKeyVaultBackup(
  vaultDocId: 'geminiKeys' | 'clientVault' = 'geminiKeys'
): Promise<EncryptedKeyVaultBackup | null> {
  try {
    const snap = await getDoc(doc(db, 'adminVault', vaultDocId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const encryptedPayload = String(data.encryptedPayload || '');
    if (encryptedPayload.length < 10) return null;
    return {
      encryptedPayload,
      slotCount: Math.max(0, Number(data.slotCount || 0)),
      activeSlotId: data.activeSlotId ? String(data.activeSlotId) : undefined,
      updatedBy: String(data.updatedBy || ''),
      updatedAt: toMillis(data.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function saveEncryptedKeyVaultBackup(
  adminEmail: string,
  backup: {
    encryptedPayload: string;
    slotCount: number;
    activeSlotId?: string;
  },
  vaultDocId: 'geminiKeys' | 'clientVault' = 'geminiKeys'
): Promise<void> {
  const cleanPayload = backup.encryptedPayload.trim();
  if (cleanPayload.length < 10 || cleanPayload.length > 400000) {
    throw new Error('Encrypted key vault backup payload exceeds supported size.');
  }
  const path = `adminVault/${vaultDocId}`;
  const payload: Record<string, unknown> = {
    encryptedPayload: cleanPayload,
    slotCount: Math.max(0, Math.min(500, Math.round(Number(backup.slotCount) || 0))),
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  if (backup.activeSlotId && backup.activeSlotId.trim()) {
    payload.activeSlotId = backup.activeSlotId.trim().slice(0, 120);
  }
  try {
    await setDoc(doc(db, 'adminVault', vaultDocId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getEncryptedClientKeyVaultBackup(): Promise<EncryptedKeyVaultBackup | null> {
  return getEncryptedKeyVaultBackup('clientVault');
}

export async function saveEncryptedClientKeyVaultBackup(
  adminEmail: string,
  backup: {
    encryptedPayload: string;
    slotCount: number;
    activeSlotId?: string;
  }
): Promise<void> {
  return saveEncryptedKeyVaultBackup(adminEmail, backup, 'clientVault');
}

// ============================================================================
// Phase 1: Unified Activity, Travel & Payment History Ledger
// ============================================================================

const VALID_ACTIVITY_CATEGORIES: ReadonlySet<ActivityHistoryCategory> = new Set([
  'travel_flight',
  'travel_train',
  'travel_cab',
  'booking',
  'payment',
  'app_action',
  'other',
]);

const VALID_ACTIVITY_STATUSES: ReadonlySet<ActivityHistoryStatus> = new Set([
  'completed',
  'scheduled',
  'pending_approval',
  'cancelled',
]);

const VALID_ACTIVITY_PAYMENT_METHODS: ReadonlySet<ActivityPaymentMethod> = new Set([
  'UPI',
  'Card',
  'Wallet',
  'Cash',
  'N/A',
]);

function normalizeActivityCategory(val: unknown): ActivityHistoryCategory {
  if (typeof val === 'string' && VALID_ACTIVITY_CATEGORIES.has(val as ActivityHistoryCategory)) {
    return val as ActivityHistoryCategory;
  }
  return 'other';
}

function normalizeActivityStatus(val: unknown): ActivityHistoryStatus {
  if (typeof val === 'string' && VALID_ACTIVITY_STATUSES.has(val as ActivityHistoryStatus)) {
    return val as ActivityHistoryStatus;
  }
  return 'completed';
}

function normalizeActivityPaymentMethod(val: unknown): ActivityPaymentMethod | undefined {
  if (typeof val === 'string' && VALID_ACTIVITY_PAYMENT_METHODS.has(val as ActivityPaymentMethod)) {
    return val as ActivityPaymentMethod;
  }
  return undefined;
}

async function withFirestoreTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 4000,
  timeoutMessage = 'Cloud Firestore request timed out. Please retry.'
): Promise<T> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

export function subscribeActivityHistory(
  uid: string,
  onData: (entries: ActivityHistoryEntry[]) => void,
  onError?: (message: string) => void,
  onReady?: () => void
): Unsubscribe {
  const path = `users/${uid}/activityHistory`;
  let settled = false;
  const loadGuardTimer = setTimeout(() => {
    if (!settled) {
      settled = true;
      onReady?.();
      onError?.('History sync took longer than expected. Tap Retry if records look incomplete.');
    }
  }, 4200);

  const q = query(
    collection(db, 'users', uid, 'activityHistory'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(120)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!settled) {
        settled = true;
        clearTimeout(loadGuardTimer);
        onReady?.();
      }
      const items: ActivityHistoryEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          uid: String(data.uid || uid),
          title: String(data.title || 'Activity'),
          category: normalizeActivityCategory(data.category),
          appName: String(data.appName || 'System'),
          destinationOrRoute: data.destinationOrRoute
            ? String(data.destinationOrRoute)
            : undefined,
          status: normalizeActivityStatus(data.status),
          amountInr: Math.max(0, Number(data.amountInr || 0)),
          paymentMethod: normalizeActivityPaymentMethod(data.paymentMethod),
          notes: data.notes ? String(data.notes) : undefined,
          metaSummary: data.metaSummary ? String(data.metaSummary) : undefined,
          hisabEntryId: data.hisabEntryId ? String(data.hisabEntryId) : undefined,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(loadGuardTimer);
        onReady?.();
      }
      if (!auth.currentUser) {
        onData([]);
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore listener LIST error (${path}):`, msg);
      onError?.('Unable to load activity history right now.');
    }
  );

  return () => {
    clearTimeout(loadGuardTimer);
    unsub();
  };
}

function mapActivityCategoryToHisabLabel(category: ActivityHistoryCategory): string {
  switch (category) {
    case 'travel_flight':
      return 'Flight & Travel';
    case 'travel_train':
      return 'Train & Travel';
    case 'travel_cab':
      return 'Cab & Commute';
    case 'booking':
      return 'Bookings';
    case 'payment':
      return 'Payments & Bills';
    case 'app_action':
      return 'App Automation';
    default:
      return 'Daily Spend';
  }
}

export async function addActivityHistoryEntry(
  uid: string,
  input: ActivityHistoryInput,
  options?: { syncToHisab?: boolean }
): Promise<string> {
  const activityId = generateId('act');
  const path = `users/${uid}/activityHistory/${activityId}`;
  const cleanTitle = (input.title || 'Activity').trim().slice(0, 160) || 'Activity';
  const cleanCategory = normalizeActivityCategory(input.category);
  const cleanAppName = (input.appName || 'System').trim().slice(0, 64) || 'System';
  const cleanStatus = normalizeActivityStatus(input.status || 'completed');
  const rawAmount = Number(input.amountInr ?? 0);
  const cleanAmount = Number.isFinite(rawAmount)
    ? Math.min(100_000_000, Math.max(0, Math.round(rawAmount * 100) / 100))
    : 0;
  const cleanRoute = (input.destinationOrRoute || '').trim().slice(0, 160);
  const cleanNotes = (input.notes || '').trim().slice(0, 600);
  const cleanMeta = (input.metaSummary || '').trim().slice(0, 300);
  const cleanMethod = normalizeActivityPaymentMethod(input.paymentMethod);

  const shouldSyncHisab = Boolean(options?.syncToHisab) && cleanAmount > 0;
  const hisabId = shouldSyncHisab ? generateId('hsb') : undefined;

  const payload: Record<string, unknown> = {
    uid,
    title: cleanTitle,
    category: cleanCategory,
    appName: cleanAppName,
    status: cleanStatus,
    amountInr: cleanAmount,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (cleanRoute) payload.destinationOrRoute = cleanRoute;
  if (cleanMethod) payload.paymentMethod = cleanMethod;
  if (cleanNotes) payload.notes = cleanNotes;
  if (cleanMeta) payload.metaSummary = cleanMeta;
  if (hisabId) payload.hisabEntryId = hisabId;

  try {
    if (hisabId) {
      const batch = writeBatch(db);
      const hisabTitle = cleanRoute
        ? `${cleanTitle} (${cleanRoute})`.slice(0, 160)
        : `${cleanAppName}: ${cleanTitle}`.slice(0, 160);
      batch.set(doc(db, 'users', uid, 'hisab', hisabId), {
        uid,
        title: hisabTitle,
        amount: cleanAmount,
        type: 'expense',
        category: mapActivityCategoryToHisabLabel(cleanCategory).slice(0, 64),
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', uid, 'activityHistory', activityId), payload);
      await withFirestoreTimeout(
        batch.commit(),
        4500,
        'Saving activity and Hisab entry timed out. Please retry.'
      );
    } else {
      await withFirestoreTimeout(
        setDoc(doc(db, 'users', uid, 'activityHistory', activityId), payload),
        4000,
        'Saving activity entry timed out. Please retry.'
      );
    }
    return activityId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function logActivityHistorySilently(
  uid: string,
  input: ActivityHistoryInput,
  options?: { syncToHisab?: boolean }
): Promise<string | null> {
  if (!uid || auth.currentUser?.uid !== uid) return null;
  try {
    return await addActivityHistoryEntry(uid, input, options);
  } catch (err) {
    console.warn('[ActivityHistory] Non-blocking auto-log skipped:', err);
    return null;
  }
}

export async function updateActivityHistoryEntry(
  uid: string,
  activityId: string,
  updates: Partial<ActivityHistoryInput & { status: ActivityHistoryStatus }>
): Promise<void> {
  const path = `users/${uid}/activityHistory/${activityId}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.title !== undefined) {
    const t = updates.title.trim().slice(0, 160);
    if (t) patch.title = t;
  }
  if (updates.category !== undefined) {
    patch.category = normalizeActivityCategory(updates.category);
  }
  if (updates.appName !== undefined) {
    const a = updates.appName.trim().slice(0, 64);
    if (a) patch.appName = a;
  }
  if (updates.destinationOrRoute !== undefined) {
    patch.destinationOrRoute = updates.destinationOrRoute.trim().slice(0, 160);
  }
  if (updates.status !== undefined) {
    patch.status = normalizeActivityStatus(updates.status);
  }
  if (updates.amountInr !== undefined) {
    const raw = Number(updates.amountInr);
    patch.amountInr = Number.isFinite(raw)
      ? Math.min(100_000_000, Math.max(0, Math.round(raw * 100) / 100))
      : 0;
  }
  if (updates.paymentMethod !== undefined) {
    const m = normalizeActivityPaymentMethod(updates.paymentMethod);
    if (m) patch.paymentMethod = m;
  }
  if (updates.notes !== undefined) {
    patch.notes = updates.notes.trim().slice(0, 600);
  }
  if (updates.metaSummary !== undefined) {
    patch.metaSummary = updates.metaSummary.trim().slice(0, 300);
  }

  try {
    await withFirestoreTimeout(
      updateDoc(doc(db, 'users', uid, 'activityHistory', activityId), patch),
      4000,
      'Updating activity entry timed out. Please retry.'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteActivityHistoryEntry(
  uid: string,
  activityId: string
): Promise<void> {
  const path = `users/${uid}/activityHistory/${activityId}`;
  try {
    await withFirestoreTimeout(
      deleteDoc(doc(db, 'users', uid, 'activityHistory', activityId)),
      4000,
      'Deleting activity entry timed out. Please retry.'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Phase 2: 58-App Smart Booking & Scheduled Tasks Queue ----------

function normalizeScheduledTaskType(raw: unknown): ScheduledTaskType {
  if (
    raw === 'flight' ||
    raw === 'train' ||
    raw === 'cab' ||
    raw === 'hotel' ||
    raw === 'food' ||
    raw === 'other_booking' ||
    raw === 'general_action'
  ) {
    return raw;
  }
  return 'general_action';
}

function normalizeScheduledExecutionMode(raw: unknown): ScheduledTaskExecutionMode {
  return raw === 'scheduled' ? 'scheduled' : 'immediate';
}

function normalizeScheduledTaskStatus(raw: unknown): ScheduledTaskStatus {
  if (
    raw === 'scheduled' ||
    raw === 'ready_for_approval' ||
    raw === 'approved_executing' ||
    raw === 'executed' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return 'scheduled';
}

function mapTaskTypeToActivityCategory(taskType: ScheduledTaskType): ActivityHistoryCategory {
  switch (taskType) {
    case 'flight':
      return 'travel_flight';
    case 'train':
      return 'travel_train';
    case 'cab':
      return 'travel_cab';
    case 'hotel':
    case 'food':
    case 'other_booking':
      return 'booking';
    default:
      return 'app_action';
  }
}

function mapTaskStatusToActivityStatus(status: ScheduledTaskStatus): ActivityHistoryStatus {
  switch (status) {
    case 'executed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'ready_for_approval':
    case 'approved_executing':
      return 'pending_approval';
    default:
      return 'scheduled';
  }
}

export function subscribeScheduledTasks(
  uid: string,
  onData: (tasks: ScheduledTask[]) => void,
  onError?: (message: string) => void,
  onReady?: () => void
): Unsubscribe {
  const path = `users/${uid}/scheduledTasks`;
  let settled = false;
  const loadGuardTimer = setTimeout(() => {
    if (!settled) {
      settled = true;
      onReady?.();
      onError?.('Scheduled queue sync took longer than expected. Tap Retry if needed.');
    }
  }, 4200);

  const q = query(
    collection(db, 'users', uid, 'scheduledTasks'),
    where('uid', '==', uid),
    orderBy('scheduledAt', 'asc'),
    limit(80)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!settled) {
        settled = true;
        clearTimeout(loadGuardTimer);
        onReady?.();
      }
      const items: ScheduledTask[] = snap.docs.map((d) => {
        const data = d.data();
        const rawApp = String(data.targetApp || 'Chrome');
        const safeApp = (ALL_TARGET_APPS.includes(rawApp as TargetApp) ? rawApp : 'Chrome') as TargetApp;
        return {
          id: d.id,
          uid: String(data.uid || uid),
          planGroupId: String(data.planGroupId || d.id),
          originalCommand: String(data.originalCommand || data.title || ''),
          taskType: normalizeScheduledTaskType(data.taskType),
          targetApp: safeApp,
          title: String(data.title || 'Scheduled Action'),
          origin: typeof data.origin === 'string' && data.origin.trim() ? data.origin.trim() : undefined,
          destination:
            typeof data.destination === 'string' && data.destination.trim()
              ? data.destination.trim()
              : undefined,
          routeOrTour:
            typeof data.routeOrTour === 'string' && data.routeOrTour.trim()
              ? data.routeOrTour.trim()
              : undefined,
          scheduledAt: Math.max(0, Number(data.scheduledAt || 0)),
          scheduleLabel: String(data.scheduleLabel || 'Scheduled'),
          executionMode: normalizeScheduledExecutionMode(data.executionMode),
          status: normalizeScheduledTaskStatus(data.status),
          estimatedAmountInr: Math.max(0, Number(data.estimatedAmountInr || 0)),
          automationSummary:
            typeof data.automationSummary === 'string' && data.automationSummary.trim()
              ? data.automationSummary.trim()
              : undefined,
          activityHistoryId:
            typeof data.activityHistoryId === 'string' && data.activityHistoryId.trim()
              ? data.activityHistoryId.trim()
              : undefined,
          hisabEntryId:
            typeof data.hisabEntryId === 'string' && data.hisabEntryId.trim()
              ? data.hisabEntryId.trim()
              : undefined,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      onData(items);
    },
    (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(loadGuardTimer);
        onReady?.();
      }
      if (!auth.currentUser) {
        onData([]);
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore listener LIST error (${path}):`, msg);
      onError?.('Unable to load scheduled bookings right now.');
    }
  );

  return () => {
    clearTimeout(loadGuardTimer);
    unsub();
  };
}

export async function createScheduledTasksBatch(
  uid: string,
  planGroupId: string,
  originalCommand: string,
  tasks: ScheduledTaskInput[]
): Promise<Array<{ taskId: string; activityHistoryId: string }>> {
  if (!tasks.length) return [];
  const cleanGroupId = (planGroupId || generateId('plan')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const cleanOriginal = (originalCommand || 'Smart Booking Task').trim().slice(0, 400) || 'Smart Booking Task';
  const batch = writeBatch(db);
  const createdRefs: Array<{ taskId: string; activityHistoryId: string }> = [];

  for (const input of tasks.slice(0, 10)) {
    const taskId = generateId('stask');
    const activityId = generateId('act');
    const cleanTaskType = normalizeScheduledTaskType(input.taskType);
    const cleanMode = normalizeScheduledExecutionMode(input.executionMode);
    const initialStatus: ScheduledTaskStatus =
      cleanMode === 'immediate' || input.status === 'ready_for_approval'
        ? 'ready_for_approval'
        : 'scheduled';
    const cleanApp = String(input.targetApp || 'Chrome').trim().slice(0, 64) || 'Chrome';
    const cleanTitle = (input.title || `${cleanApp} Booking`).trim().slice(0, 160) || `${cleanApp} Booking`;
    const cleanOrigin = (input.origin || '').trim().slice(0, 120);
    const cleanDest = (input.destination || '').trim().slice(0, 160);
    const cleanTour = (input.routeOrTour || '').trim().slice(0, 160);
    const cleanSchedLabel = (input.scheduleLabel || 'Scheduled').trim().slice(0, 120) || 'Scheduled';
    const rawEst = Number(input.estimatedAmountInr ?? 0);
    const cleanEst = Number.isFinite(rawEst)
      ? Math.min(100_000_000, Math.max(0, Math.round(rawEst * 100) / 100))
      : 0;
    const cleanSummary = (input.automationSummary || '').trim().slice(0, 500);
    const safeSchedAt = Number.isFinite(Number(input.scheduledAt))
      ? Math.max(0, Math.round(Number(input.scheduledAt)))
      : Date.now();

    const routeSummary =
      cleanOrigin && cleanDest
        ? `${cleanOrigin} -> ${cleanDest}`
        : cleanDest || cleanTour || '';

    const taskDoc: Record<string, unknown> = {
      uid,
      planGroupId: cleanGroupId,
      originalCommand: cleanOriginal,
      taskType: cleanTaskType,
      targetApp: cleanApp,
      title: cleanTitle,
      scheduledAt: safeSchedAt,
      scheduleLabel: cleanSchedLabel,
      executionMode: cleanMode,
      status: initialStatus,
      estimatedAmountInr: cleanEst,
      activityHistoryId: activityId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanOrigin) taskDoc.origin = cleanOrigin;
    if (cleanDest) taskDoc.destination = cleanDest;
    if (cleanTour) taskDoc.routeOrTour = cleanTour;
    if (cleanSummary) taskDoc.automationSummary = cleanSummary;

    const actDoc: Record<string, unknown> = {
      uid,
      title: cleanTitle,
      category: mapTaskTypeToActivityCategory(cleanTaskType),
      appName: cleanApp,
      status: mapTaskStatusToActivityStatus(initialStatus),
      amountInr: cleanEst,
      paymentMethod: 'N/A',
      notes: cleanSummary || cleanOriginal,
      metaSummary: `Schedule: ${cleanSchedLabel}`.slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (routeSummary) {
      actDoc.destinationOrRoute = routeSummary.slice(0, 160);
    }

    batch.set(doc(db, 'users', uid, 'scheduledTasks', taskId), taskDoc);
    batch.set(doc(db, 'users', uid, 'activityHistory', activityId), actDoc);
    createdRefs.push({ taskId, activityHistoryId: activityId });
  }

  const path = `users/${uid}/scheduledTasks`;
  try {
    await withFirestoreTimeout(
      batch.commit(),
      4500,
      'Queuing scheduled tasks timed out. Please retry.'
    );
    return createdRefs;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateScheduledTask(
  uid: string,
  taskId: string,
  updates: Partial<{
    taskType: ScheduledTaskType;
    targetApp: TargetApp;
    title: string;
    origin: string;
    destination: string;
    routeOrTour: string;
    scheduledAt: number;
    scheduleLabel: string;
    executionMode: ScheduledTaskExecutionMode;
    status: ScheduledTaskStatus;
    estimatedAmountInr: number;
    automationSummary: string;
    activityHistoryId: string;
  }>,
  linkedActivityHistoryId?: string
): Promise<void> {
  const path = `users/${uid}/scheduledTasks/${taskId}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.taskType !== undefined) patch.taskType = normalizeScheduledTaskType(updates.taskType);
  if (updates.targetApp !== undefined) {
    const a = String(updates.targetApp).trim().slice(0, 64);
    if (a) patch.targetApp = a;
  }
  if (updates.title !== undefined) {
    const t = updates.title.trim().slice(0, 160);
    if (t) patch.title = t;
  }
  if (updates.origin !== undefined) patch.origin = updates.origin.trim().slice(0, 120);
  if (updates.destination !== undefined) patch.destination = updates.destination.trim().slice(0, 160);
  if (updates.routeOrTour !== undefined) patch.routeOrTour = updates.routeOrTour.trim().slice(0, 160);
  if (updates.scheduledAt !== undefined) {
    const n = Number(updates.scheduledAt);
    if (Number.isFinite(n) && n >= 0) patch.scheduledAt = Math.round(n);
  }
  if (updates.scheduleLabel !== undefined) {
    const s = updates.scheduleLabel.trim().slice(0, 120);
    if (s) patch.scheduleLabel = s;
  }
  if (updates.executionMode !== undefined) {
    patch.executionMode = normalizeScheduledExecutionMode(updates.executionMode);
  }
  if (updates.status !== undefined) {
    patch.status = normalizeScheduledTaskStatus(updates.status);
  }
  if (updates.estimatedAmountInr !== undefined) {
    const raw = Number(updates.estimatedAmountInr);
    patch.estimatedAmountInr = Number.isFinite(raw)
      ? Math.min(100_000_000, Math.max(0, Math.round(raw * 100) / 100))
      : 0;
  }
  if (updates.automationSummary !== undefined) {
    patch.automationSummary = updates.automationSummary.trim().slice(0, 500);
  }

  try {
    const activityId = updates.activityHistoryId || linkedActivityHistoryId;
    if (activityId) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', uid, 'scheduledTasks', taskId), patch);

      const actPatch: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (updates.title !== undefined && updates.title.trim()) {
        actPatch.title = updates.title.trim().slice(0, 160);
      }
      if (updates.targetApp !== undefined && String(updates.targetApp).trim()) {
        actPatch.appName = String(updates.targetApp).trim().slice(0, 64);
      }
      if (updates.taskType !== undefined) {
        actPatch.category = mapTaskTypeToActivityCategory(updates.taskType);
      }
      if (updates.status !== undefined) {
        actPatch.status = mapTaskStatusToActivityStatus(updates.status);
      }
      if (updates.estimatedAmountInr !== undefined) {
        actPatch.amountInr = patch.estimatedAmountInr;
      }
      if (updates.scheduleLabel !== undefined) {
        actPatch.metaSummary = `Schedule: ${updates.scheduleLabel.trim()}`.slice(0, 300);
      }
      if (updates.origin !== undefined || updates.destination !== undefined) {
        const routeStr = [updates.origin?.trim(), updates.destination?.trim()]
          .filter(Boolean)
          .join(' -> ')
          .slice(0, 160);
        if (routeStr) actPatch.destinationOrRoute = routeStr;
      }

      batch.update(doc(db, 'users', uid, 'activityHistory', activityId), actPatch);
      await withFirestoreTimeout(
        batch.commit(),
        4500,
        'Updating scheduled task timed out. Please retry.'
      );
    } else {
      await withFirestoreTimeout(
        updateDoc(doc(db, 'users', uid, 'scheduledTasks', taskId), patch),
        4000,
        'Updating scheduled task timed out. Please retry.'
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markScheduledTaskExecutedWithSync(
  uid: string,
  task: ScheduledTask,
  options?: {
    finalAmountInr?: number;
    paymentMethod?: ActivityPaymentMethod;
    syncToHisab?: boolean;
  }
): Promise<void> {
  const path = `users/${uid}/scheduledTasks/${task.id}`;
  const rawAmt = Number(options?.finalAmountInr ?? task.estimatedAmountInr ?? 0);
  const cleanAmount = Number.isFinite(rawAmt)
    ? Math.min(100_000_000, Math.max(0, Math.round(rawAmt * 100) / 100))
    : 0;
  const cleanMethod = normalizeActivityPaymentMethod(options?.paymentMethod) || 'UPI';

  // Strict duplicate guard: only create Auto-Hisab entry if task does not already have one
  const shouldCreateHisab =
    Boolean(options?.syncToHisab) && cleanAmount > 0 && !task.hisabEntryId;
  const hisabId = shouldCreateHisab ? generateId('hsb') : task.hisabEntryId;

  const routeStr =
    task.origin && task.destination
      ? `${task.origin} -> ${task.destination}`
      : task.destination || task.routeOrTour || '';

  const batch = writeBatch(db);
  const taskPatch: Record<string, unknown> = {
    status: 'executed',
    estimatedAmountInr: cleanAmount,
    updatedAt: serverTimestamp(),
  };
  if (hisabId) taskPatch.hisabEntryId = hisabId;
  batch.update(doc(db, 'users', uid, 'scheduledTasks', task.id), taskPatch);

  if (task.activityHistoryId) {
    const actPatch: Record<string, unknown> = {
      status: 'completed',
      amountInr: cleanAmount,
      paymentMethod: cleanAmount > 0 ? cleanMethod : 'N/A',
      metaSummary: `Approved & launched ${task.targetApp} (${task.scheduleLabel})`.slice(0, 300),
      updatedAt: serverTimestamp(),
    };
    if (hisabId) actPatch.hisabEntryId = hisabId;
    batch.update(doc(db, 'users', uid, 'activityHistory', task.activityHistoryId), actPatch);
  } else {
    const newActId = generateId('act');
    const actDoc: Record<string, unknown> = {
      uid,
      title: task.title.slice(0, 160),
      category: mapTaskTypeToActivityCategory(task.taskType),
      appName: task.targetApp.slice(0, 64),
      status: 'completed',
      amountInr: cleanAmount,
      paymentMethod: cleanAmount > 0 ? cleanMethod : 'N/A',
      notes: task.automationSummary || task.originalCommand,
      metaSummary: `Approved & launched ${task.targetApp}`.slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (routeStr) actDoc.destinationOrRoute = routeStr.slice(0, 160);
    if (hisabId) actDoc.hisabEntryId = hisabId;
    batch.set(doc(db, 'users', uid, 'activityHistory', newActId), actDoc);
    taskPatch.activityHistoryId = newActId;
    batch.update(doc(db, 'users', uid, 'scheduledTasks', task.id), {
      activityHistoryId: newActId,
      updatedAt: serverTimestamp(),
    });
  }

  if (shouldCreateHisab && hisabId) {
    const hisabTitle = routeStr
      ? `${task.title} (${routeStr})`.slice(0, 160)
      : `${task.targetApp}: ${task.title}`.slice(0, 160);
    batch.set(doc(db, 'users', uid, 'hisab', hisabId), {
      uid,
      title: hisabTitle,
      amount: cleanAmount,
      type: 'expense',
      category: mapActivityCategoryToHisabLabel(
        mapTaskTypeToActivityCategory(task.taskType)
      ).slice(0, 64),
      createdAt: serverTimestamp(),
    });
  }

  try {
    await withFirestoreTimeout(
      batch.commit(),
      4500,
      'Saving execution confirmation timed out. Please retry.'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteScheduledTask(uid: string, taskId: string): Promise<void> {
  const path = `users/${uid}/scheduledTasks/${taskId}`;
  try {
    await withFirestoreTimeout(
      deleteDoc(doc(db, 'users', uid, 'scheduledTasks', taskId)),
      4000,
      'Deleting scheduled task timed out. Please retry.'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================== PHASE 5: AUTONOMOUS APP BUILDER PIPELINES ====================

function normalizeBuilderPlatform(val: unknown): AppBuilderPlatform {
  if (val === 'Lovable' || val === 'Replit' || val === 'Bolt' || val === 'Custom') {
    return val;
  }
  return 'Lovable';
}

function normalizeTargetPlatform(
  val: unknown
): AppBuildPipeline['targetPlatform'] {
  if (val === 'Web App' || val === 'Android APK' || val === 'Web + Android APK') {
    return val;
  }
  return 'Web + Android APK';
}

function normalizeBuilderStage(val: unknown): AppBuilderStage {
  if (
    val === 'spec_approval' ||
    val === 'building_in_platform' ||
    val === 'ready_for_github_push' ||
    val === 'pushing_to_github' ||
    val === 'ready_for_apk_build' ||
    val === 'building_apk' ||
    val === 'completed' ||
    val === 'cancelled'
  ) {
    return val;
  }
  return 'spec_approval';
}

export function subscribeAppBuildPipelines(
  uid: string,
  onData: (pipelines: AppBuildPipeline[]) => void,
  onError?: (message: string) => void,
  onReady?: () => void
): Unsubscribe {
  const path = `users/${uid}/appBuildPipelines`;
  let settled = false;
  const loadGuardTimer = setTimeout(() => {
    if (!settled) {
      settled = true;
      onReady?.();
    }
  }, 4200);

  const q = query(
    collection(db, 'users', uid, 'appBuildPipelines'),
    where('uid', '==', uid),
    limit(50)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!settled) {
        settled = true;
        clearTimeout(loadGuardTimer);
        onReady?.();
      }
      const items: AppBuildPipeline[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          uid: String(data.uid || uid),
          projectName: String(data.projectName || 'Custom App'),
          builderPlatform: normalizeBuilderPlatform(data.builderPlatform),
          targetPlatform: normalizeTargetPlatform(data.targetPlatform),
          appPromptSpec: String(data.appPromptSpec || ''),
          repoFullName: String(data.repoFullName || ''),
          branchName: String(data.branchName || 'main'),
          commitMessage: String(data.commitMessage || ''),
          workflowName: String(data.workflowName || 'build-android-apk.yml'),
          stage: normalizeBuilderStage(data.stage),
          specApprovedAt:
            typeof data.specApprovedAt === 'number' ? data.specApprovedAt : undefined,
          githubPushApprovedAt:
            typeof data.githubPushApprovedAt === 'number'
              ? data.githubPushApprovedAt
              : undefined,
          apkBuildApprovedAt:
            typeof data.apkBuildApprovedAt === 'number'
              ? data.apkBuildApprovedAt
              : undefined,
          commitSha:
            typeof data.commitSha === 'string' && data.commitSha ? data.commitSha : undefined,
          commitUrl:
            typeof data.commitUrl === 'string' && data.commitUrl ? data.commitUrl : undefined,
          workflowRunId:
            typeof data.workflowRunId === 'number' ? data.workflowRunId : undefined,
          workflowRunUrl:
            typeof data.workflowRunUrl === 'string' && data.workflowRunUrl
              ? data.workflowRunUrl
              : undefined,
          workflowRunStatus:
            typeof data.workflowRunStatus === 'string' && data.workflowRunStatus
              ? data.workflowRunStatus
              : undefined,
          workflowConclusion:
            typeof data.workflowConclusion === 'string' && data.workflowConclusion
              ? data.workflowConclusion
              : undefined,
          apkArtifactUrl:
            typeof data.apkArtifactUrl === 'string' && data.apkArtifactUrl
              ? data.apkArtifactUrl
              : undefined,
          liveOnlineUrl:
            typeof data.liveOnlineUrl === 'string' && data.liveOnlineUrl
              ? data.liveOnlineUrl
              : undefined,
          lastError:
            typeof data.lastError === 'string' && data.lastError ? data.lastError : undefined,
          activityHistoryId:
            typeof data.activityHistoryId === 'string' && data.activityHistoryId
              ? data.activityHistoryId
              : undefined,
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      });
      items.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
      onData(items);
    },
    (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(loadGuardTimer);
        onReady?.();
      }
      if (!auth.currentUser) {
        onData([]);
        return;
      }
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore listener LIST error (${path}):`, msg);
      onError?.('App Builder pipelines लोड करने में समस्या आई।');
    }
  );

  return () => {
    clearTimeout(loadGuardTimer);
    unsub();
  };
}

export async function createAppBuildPipeline(
  uid: string,
  input: AppBuildPipelineInput
): Promise<{ pipelineId: string; activityHistoryId: string }> {
  const pipelineId = generateId('apppipe');
  const activityHistoryId = generateId('act');

  const cleanProject =
    (input.projectName || 'Smart Custom App').trim().slice(0, 120) || 'Smart Custom App';
  const cleanBuilder = normalizeBuilderPlatform(input.builderPlatform);
  const cleanTarget = normalizeTargetPlatform(input.targetPlatform);
  const cleanPrompt =
    (input.appPromptSpec || `Build ${cleanProject}`).trim().slice(0, 4000) ||
    `Build ${cleanProject}`;
  const cleanRepo =
    (input.repoFullName || 'owner/my-app-repo').trim().slice(0, 160) || 'owner/my-app-repo';
  const cleanBranch = (input.branchName || 'main').trim().slice(0, 80) || 'main';
  const cleanCommitMsg =
    (input.commitMessage || `feat: initial ${cleanProject} spec`).trim().slice(0, 200) ||
    `feat: initial ${cleanProject} spec`;
  const cleanWorkflow =
    (input.workflowName || 'build-android-apk.yml').trim().slice(0, 120) ||
    'build-android-apk.yml';

  const pipelineDoc: Record<string, unknown> = {
    uid,
    projectName: cleanProject,
    builderPlatform: cleanBuilder,
    targetPlatform: cleanTarget,
    appPromptSpec: cleanPrompt,
    repoFullName: cleanRepo,
    branchName: cleanBranch,
    commitMessage: cleanCommitMsg,
    workflowName: cleanWorkflow,
    stage: 'spec_approval' as AppBuilderStage,
    activityHistoryId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.liveOnlineUrl && input.liveOnlineUrl.trim()) {
    pipelineDoc.liveOnlineUrl = input.liveOnlineUrl.trim().slice(0, 500);
  }

  const activityDoc: Record<string, unknown> = {
    uid,
    title: `App Builder: ${cleanProject}`.slice(0, 160),
    category: 'app_action',
    appName: cleanBuilder.slice(0, 64),
    destinationOrRoute: cleanRepo.slice(0, 160),
    status: 'pending_approval',
    amountInr: 0,
    paymentMethod: 'N/A',
    notes: cleanPrompt.slice(0, 580),
    metaSummary: `Stage 1 Spec Approval · ${cleanTarget}`.slice(0, 300),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid, 'appBuildPipelines', pipelineId), pipelineDoc);
  batch.set(doc(db, 'users', uid, 'activityHistory', activityHistoryId), activityDoc);

  const path = `users/${uid}/appBuildPipelines/${pipelineId}`;
  try {
    await withFirestoreTimeout(
      batch.commit(),
      4200,
      'Creating App Builder pipeline timed out. Please retry.'
    );
    return { pipelineId, activityHistoryId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAppBuildPipeline(
  uid: string,
  pipelineId: string,
  updates: Partial<{
    projectName: string;
    builderPlatform: AppBuilderPlatform;
    targetPlatform: AppBuildPipeline['targetPlatform'];
    appPromptSpec: string;
    repoFullName: string;
    branchName: string;
    commitMessage: string;
    workflowName: string;
    stage: AppBuilderStage;
    specApprovedAt: number;
    githubPushApprovedAt: number;
    apkBuildApprovedAt: number;
    commitSha: string;
    commitUrl: string;
    workflowRunId: number;
    workflowRunUrl: string;
    workflowRunStatus: string;
    workflowConclusion: string;
    apkArtifactUrl: string;
    liveOnlineUrl: string;
    lastError: string;
    activityHistoryId: string;
  }>,
  activitySync?: {
    activityHistoryId?: string;
    status?: 'completed' | 'scheduled' | 'pending_approval' | 'cancelled';
    metaSummary?: string;
    destinationOrRoute?: string;
  }
): Promise<void> {
  const path = `users/${uid}/appBuildPipelines/${pipelineId}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (typeof updates.projectName === 'string' && updates.projectName.trim()) {
    patch.projectName = updates.projectName.trim().slice(0, 120);
  }
  if (updates.builderPlatform !== undefined) {
    patch.builderPlatform = normalizeBuilderPlatform(updates.builderPlatform);
  }
  if (updates.targetPlatform !== undefined) {
    patch.targetPlatform = normalizeTargetPlatform(updates.targetPlatform);
  }
  if (typeof updates.appPromptSpec === 'string' && updates.appPromptSpec.trim()) {
    patch.appPromptSpec = updates.appPromptSpec.trim().slice(0, 4000);
  }
  if (typeof updates.repoFullName === 'string' && updates.repoFullName.trim()) {
    patch.repoFullName = updates.repoFullName.trim().slice(0, 160);
  }
  if (typeof updates.branchName === 'string' && updates.branchName.trim()) {
    patch.branchName = updates.branchName.trim().slice(0, 80);
  }
  if (typeof updates.commitMessage === 'string' && updates.commitMessage.trim()) {
    patch.commitMessage = updates.commitMessage.trim().slice(0, 200);
  }
  if (typeof updates.workflowName === 'string' && updates.workflowName.trim()) {
    patch.workflowName = updates.workflowName.trim().slice(0, 120);
  }
  if (updates.stage !== undefined) {
    patch.stage = normalizeBuilderStage(updates.stage);
  }
  if (typeof updates.specApprovedAt === 'number' && updates.specApprovedAt >= 0) {
    patch.specApprovedAt = Math.round(updates.specApprovedAt);
  }
  if (
    typeof updates.githubPushApprovedAt === 'number' &&
    updates.githubPushApprovedAt >= 0
  ) {
    patch.githubPushApprovedAt = Math.round(updates.githubPushApprovedAt);
  }
  if (
    typeof updates.apkBuildApprovedAt === 'number' &&
    updates.apkBuildApprovedAt >= 0
  ) {
    patch.apkBuildApprovedAt = Math.round(updates.apkBuildApprovedAt);
  }
  if (typeof updates.commitSha === 'string') {
    patch.commitSha = updates.commitSha.trim().slice(0, 80);
  }
  if (typeof updates.commitUrl === 'string') {
    patch.commitUrl = updates.commitUrl.trim().slice(0, 500);
  }
  if (typeof updates.workflowRunId === 'number' && updates.workflowRunId >= 0) {
    patch.workflowRunId = Math.round(updates.workflowRunId);
  }
  if (typeof updates.workflowRunUrl === 'string') {
    patch.workflowRunUrl = updates.workflowRunUrl.trim().slice(0, 500);
  }
  if (typeof updates.workflowRunStatus === 'string') {
    patch.workflowRunStatus = updates.workflowRunStatus.trim().slice(0, 40);
  }
  if (typeof updates.workflowConclusion === 'string') {
    patch.workflowConclusion = updates.workflowConclusion.trim().slice(0, 40);
  }
  if (typeof updates.apkArtifactUrl === 'string') {
    patch.apkArtifactUrl = updates.apkArtifactUrl.trim().slice(0, 500);
  }
  if (typeof updates.liveOnlineUrl === 'string') {
    patch.liveOnlineUrl = updates.liveOnlineUrl.trim().slice(0, 500);
  }
  if (typeof updates.lastError === 'string') {
    patch.lastError = updates.lastError.trim().slice(0, 400);
  }
  if (typeof updates.activityHistoryId === 'string' && updates.activityHistoryId.trim()) {
    patch.activityHistoryId = updates.activityHistoryId.trim().slice(0, 128);
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid, 'appBuildPipelines', pipelineId), patch);

  if (activitySync?.activityHistoryId) {
    const actPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (activitySync.status) actPatch.status = activitySync.status;
    if (activitySync.metaSummary) {
      actPatch.metaSummary = activitySync.metaSummary.trim().slice(0, 300);
    }
    if (activitySync.destinationOrRoute) {
      actPatch.destinationOrRoute = activitySync.destinationOrRoute.trim().slice(0, 160);
    }
    batch.update(
      doc(db, 'users', uid, 'activityHistory', activitySync.activityHistoryId),
      actPatch
    );
  }

  try {
    await withFirestoreTimeout(
      batch.commit(),
      4200,
      'Updating App Builder pipeline timed out. Please retry.'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAppBuildPipeline(
  uid: string,
  pipelineId: string
): Promise<void> {
  const path = `users/${uid}/appBuildPipelines/${pipelineId}`;
  try {
    await withFirestoreTimeout(
      deleteDoc(doc(db, 'users', uid, 'appBuildPipelines', pipelineId)),
      4000,
      'Deleting App Builder pipeline timed out. Please retry.'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}





