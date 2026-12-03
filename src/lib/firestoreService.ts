import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import type { User as FirebaseUser } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebase';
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
  type AdminAuditLogEntry,
  type AdminRoleEntry,
  type AdminRoleType,
  type AgentAction,
  type AgentSettings,
  type AiBehaviorSettingsConfig,
  type AnnouncementAudience,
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
  type MediaItem,
  type MemorySaveRecord,
  type NoteEntry,
  type PaymentRecord,
  type PaymentSettingsConfig,
  type PaymentVerificationRequest,
  type PlanTier,
  type PopupBannerConfig,
  type PricingSettingsConfig,
  type PromoCodeEntry,
  type QuotaLimitScope,
  type QuotaSettingsConfig,
  type ScamReportEntry,
  type SubscriptionHistoryAction,
  type SubscriptionHistoryEntry,
  type SubscriptionStatus,
  type SubscriptionUsageSnapshot,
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

export async function ensureUserProfile(
  fbUser: FirebaseUser,
  authProvider: 'google' | 'phone' | 'email'
): Promise<UserProfile> {
  const path = `users/${fbUser.uid}`;
  const userDocRef = doc(db, 'users', fbUser.uid);

  const attemptSync = async (): Promise<UserProfile> => {
    const snap = await getDoc(userDocRef);
    const fallback = buildFallbackUserProfile(fbUser, authProvider);
    if (snap.exists()) {
      return mapUserProfileDoc(
        fbUser.uid,
        snap.data() as Record<string, unknown>,
        fallback.name,
        authProvider
      );
    }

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
      voiceLanguage: DEFAULT_AGENT_SETTINGS.voiceLanguage,
      preferredVoice: DEFAULT_AGENT_SETTINGS.preferredVoice || DEFAULT_VOICE_ID,
      securityShieldAlwaysOn: DEFAULT_AGENT_SETTINGS.securityShieldAlwaysOn,
      callSecretaryEnabled: DEFAULT_AGENT_SETTINGS.callSecretaryEnabled,
      enabledApps: DEFAULT_AGENT_SETTINGS.enabledApps,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (fallback.email) payload.email = fallback.email.slice(0, 160);
    if (fbUser.phoneNumber) payload.phone = fbUser.phoneNumber.slice(0, 32);

    await setDoc(userDocRef, payload);
    return fallback;
  };

  try {
    return await attemptSync();
  } catch (firstError) {
    if (isTransientFirestoreSyncError(firstError)) {
      try {
        await fbUser.getIdToken(true);
      } catch {
        // Ignore token refresh failure before retry
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        return await attemptSync();
      } catch (retryError) {
        handleFirestoreError(retryError, OperationType.WRITE, path);
      }
    }
    handleFirestoreError(firstError, OperationType.WRITE, path);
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
  const path = `users/${uid}`;
  const validLang =
    settings.voiceLanguage === 'en-IN' ||
    settings.voiceLanguage === 'hi-IN' ||
    settings.voiceLanguage === 'hinglish'
      ? settings.voiceLanguage
      : 'hinglish';
  try {
    await updateDoc(doc(db, 'users', uid), {
      voiceLanguage: validLang,
      preferredVoice: (settings.preferredVoice || DEFAULT_VOICE_ID).slice(0, 64),
      securityShieldAlwaysOn: Boolean(settings.securityShieldAlwaysOn),
      callSecretaryEnabled: Boolean(settings.callSecretaryEnabled),
      enabledApps: sanitizeEnabledApps(settings.enabledApps),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserPlanInCloud(
  uid: string,
  plan: PlanTier,
  orderId: string,
  paymentId: string,
  status: 'verified' | 'downgraded'
): Promise<void> {
  const userPath = `users/${uid}`;
  if (plan !== 'free' || status !== 'downgraded') {
    throw new Error(
      'Paid subscriptions must be verified and activated via UTR or Admin approval.'
    );
  }
  const freeSpec = PLAN_CATALOG.free;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const prevPlan: PlanTier =
      snap.exists() && (snap.data().activePlan === 'pro' || snap.data().activePlan === 'ultra')
        ? snap.data().activePlan
        : 'free';

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      activePlan: 'free',
      activeModel: freeSpec.modelId,
      subscriptionStatus: 'cancelled',
      subscriptionExpiresAt: 0,
      billingCycleStart: 0,
      billingCycleEnd: 0,
      lastSubscriptionPlan: prevPlan,
      updatedAt: serverTimestamp(),
    });

    const payId = generateId('pay');
    batch.set(doc(db, 'users', uid, 'payments', payId), {
      uid,
      plan: 'free',
      amountInr: 0,
      orderId: orderId.slice(0, 128),
      paymentId: paymentId.slice(0, 128),
      status: 'downgraded',
      createdAt: serverTimestamp(),
    });

    const histId = generateId('sub');
    batch.set(doc(db, 'users', uid, 'subscriptionHistory', histId), {
      uid,
      plan: 'free',
      previousPlan: prevPlan,
      action: 'downgraded',
      amountInr: 0,
      paymentRef: orderId.slice(0, 128),
      note: 'Returned to permanently Free Plan (₹0).',
      expiresAt: 0,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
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
      const decryptedNotes = await Promise.all(
        snap.docs.map(async (d) => {
          const data = d.data();
          const rawContent = String(data.content || '');
          const plainContent = await decryptVaultText(uid, rawContent);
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

export async function uploadMediaFileToVault(
  uid: string,
  file: File,
  title: string,
  summary: string,
  onProgress?: (percent: number) => void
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
      createdAt: serverTimestamp(),
    });
    return mediaId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function uploadGeneratedChatImage(
  uid: string,
  dataUrl: string,
  vaultMeta?: {
    title?: string;
    summary?: string;
    saveToMediaVault?: boolean;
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

// Global Payment Settings (config/paymentSettings) & Super Admin Management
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
        upiVpa: String(data.upiVpa || DEFAULT_PAYMENT_SETTINGS.upiVpa),
        merchantName: String(data.merchantName || DEFAULT_PAYMENT_SETTINGS.merchantName),
        // Permanent product pricing locked at ₹399 (Pro) and ₹599 (Ultra Pro)
        proPriceInr: PERMANENT_PLAN_PRICES_INR.pro,
        ultraPriceInr: PERMANENT_PLAN_PRICES_INR.ultra,
        paymentsEnabled:
          typeof data.paymentsEnabled === 'boolean' ? data.paymentsEnabled : true,
        qrMode: data.qrMode === 'custom' ? 'custom' : 'dynamic',
        customQrUrl: data.customQrUrl ? String(data.customQrUrl) : '',
        customQrStoragePath: data.customQrStoragePath
          ? String(data.customQrStoragePath)
          : '',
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
    upiVpa: next.upiVpa.trim().slice(0, 120),
    merchantName: next.merchantName.trim().slice(0, 120),
    proPriceInr: PERMANENT_PLAN_PRICES_INR.pro,
    ultraPriceInr: PERMANENT_PLAN_PRICES_INR.ultra,
    paymentsEnabled: Boolean(next.paymentsEnabled),
    qrMode: next.qrMode === 'custom' ? 'custom' : 'dynamic',
    updatedBy: adminEmail.trim().slice(0, 160),
    updatedAt: serverTimestamp(),
  };
  if (next.customQrUrl && next.customQrUrl.trim()) {
    payload.customQrUrl = next.customQrUrl.trim().slice(0, 2000);
  }
  if (next.customQrStoragePath && next.customQrStoragePath.trim()) {
    payload.customQrStoragePath = next.customQrStoragePath.trim().slice(0, 500);
  }

  try {
    await setDoc(doc(db, 'config', 'paymentSettings'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function uploadAdminCustomQr(
  adminUid: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ downloadUrl: string; storagePath: string }> {
  const qrId = generateId('qr');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `users/${adminUid}/admin_qr/${qrId}_${safeName}`;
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

export async function uploadUserPaymentScreenshot(
  uid: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ downloadUrl: string; storagePath: string }> {
  const proofId = generateId('proof');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `users/${uid}/payment_proofs/${proofId}_${safeName}`;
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

export async function submitPaymentVerificationRequest(params: {
  uid: string;
  userEmail: string;
  userName: string;
  currentPlan: PlanTier;
  requestedPlan: Exclude<PlanTier, 'free'>;
  amountInr: number;
  transactionRef: string;
  utrNumber: string;
  screenshotUrl?: string;
  screenshotStoragePath?: string;
  promoCode?: string;
  discountPercent?: number;
}): Promise<string> {
  const reqId = generateId('preq');
  const path = `paymentRequests/${reqId}`;
  const normalizedUtr =
    params.utrNumber?.trim().slice(0, 64) ||
    (params.screenshotUrl?.trim() ? 'SCREENSHOT_ATTACHED' : 'UPI_INTENT_PENDING');
  const payload: Record<string, unknown> = {
    uid: params.uid,
    userEmail: (params.userEmail || 'No email').slice(0, 160),
    userName: (params.userName || 'User').slice(0, 120),
    currentPlan: params.currentPlan,
    requestedPlan: params.requestedPlan,
    amountInr: Math.max(1, Math.min(100000, Math.round(params.amountInr))),
    transactionRef: params.transactionRef.slice(0, 128),
    utrNumber: normalizedUtr,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.screenshotUrl && params.screenshotUrl.trim()) {
    payload.screenshotUrl = params.screenshotUrl.trim().slice(0, 2000);
  }
  if (params.screenshotStoragePath && params.screenshotStoragePath.trim()) {
    payload.screenshotStoragePath = params.screenshotStoragePath.trim().slice(0, 500);
  }
  if (params.promoCode && params.promoCode.trim()) {
    payload.promoCode = params.promoCode.trim().toUpperCase().slice(0, 32);
  }
  if (typeof params.discountPercent === 'number' && params.discountPercent > 0) {
    payload.discountPercent = Math.max(0, Math.min(95, Math.round(params.discountPercent)));
  }

  try {
    await setDoc(doc(db, 'paymentRequests', reqId), payload);
    try {
      const histId = generateId('sub');
      const isDirectUpiNoUtr = normalizedUtr === 'UPI_INTENT_PENDING';
      await setDoc(doc(db, 'users', params.uid, 'subscriptionHistory', histId), {
        uid: params.uid,
        plan: params.requestedPlan,
        previousPlan: params.currentPlan,
        action: 'payment_submitted',
        amountInr: Math.max(1, Math.min(100000, Math.round(params.amountInr))),
        paymentRef: params.transactionRef.slice(0, 128),
        utrNumber: normalizedUtr,
        note: isDirectUpiNoUtr
          ? `Direct UPI upgrade request submitted for ${PLAN_CATALOG[params.requestedPlan].name} verification.`
          : `Submitted UPI payment proof (${normalizedUtr}) for ${PLAN_CATALOG[params.requestedPlan].name} verification.`,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if history append is delayed
    }
    return reqId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserPaymentRequests(
  uid: string,
  onData: (requests: PaymentVerificationRequest[]) => void
): Unsubscribe {
  const path = 'paymentRequests';
  const q = query(collection(db, 'paymentRequests'), where('uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapPaymentVerificationRequest(d.id, d.data()))
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      console.error(`Firestore listener LIST error (${path}):`, error instanceof Error ? error.message : String(error));
    }
  );
}

function mapPaymentVerificationRequest(
  id: string,
  data: Record<string, unknown>
): PaymentVerificationRequest {
  return {
    id,
    uid: String(data.uid || ''),
    userEmail: String(data.userEmail || ''),
    userName: String(data.userName || 'User'),
    currentPlan: (data.currentPlan as PlanTier) || 'free',
    requestedPlan: data.requestedPlan === 'ultra' ? 'ultra' : 'pro',
    amountInr: Number(data.amountInr || 0),
    transactionRef: String(data.transactionRef || ''),
    utrNumber: String(data.utrNumber || ''),
    screenshotUrl: data.screenshotUrl ? String(data.screenshotUrl) : undefined,
    screenshotStoragePath: data.screenshotStoragePath
      ? String(data.screenshotStoragePath)
      : undefined,
    promoCode: data.promoCode ? String(data.promoCode) : undefined,
    discountPercent:
      typeof data.discountPercent === 'number' ? data.discountPercent : undefined,
    status:
      data.status === 'approved' || data.status === 'rejected'
        ? data.status
        : 'pending',
    adminNote: data.adminNote ? String(data.adminNote) : undefined,
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };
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

export function subscribeAllPaymentRequestsForAdmin(
  onData: (requests: PaymentVerificationRequest[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const path = 'paymentRequests';
  return onSnapshot(
    collection(db, 'paymentRequests'),
    (snap) => {
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      const items = docs
        .map((d) => mapPaymentVerificationRequest(d.id, (d.data() || {}) as Record<string, unknown>))
        .sort((a, b) => b.createdAt - a.createdAt);
      onData(items);
    },
    (error) => {
      onData([]);
      if (!auth.currentUser) return;
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`Firestore admin LIST error (${path}):`, msg);
      onError?.(`Unable to load Transactions / UTR queue (${msg}).`);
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

export async function adminApprovePaymentRequest(
  request: PaymentVerificationRequest,
  targetPlan: Exclude<PlanTier, 'free'>,
  adminNote = 'Verified & approved by Super Admin',
  actorEmail = 'admin'
): Promise<void> {
  const reqPath = `paymentRequests/${request.id}`;
  const planSpec = PLAN_CATALOG[targetPlan];
  try {
    const reqSnap = await getDoc(doc(db, 'paymentRequests', request.id));
    if (reqSnap.exists() && reqSnap.data()?.status === 'approved') {
      throw new Error('This payment request has already been verified and approved.');
    }

    const userSnap = await getDoc(doc(db, 'users', request.uid));
    const userData = userSnap.exists() ? (userSnap.data() as Record<string, unknown>) : {};
    const prevPlan: PlanTier =
      userData.activePlan === 'pro' || userData.activePlan === 'ultra'
        ? userData.activePlan
        : request.currentPlan || 'free';
    const existingExp = Number(userData.subscriptionExpiresAt || 0);
    const now = Date.now();
    const isRenewal = prevPlan === targetPlan && existingExp > now;
    const nextExpiresAt = isRenewal
      ? existingExp + SUBSCRIPTION_BILLING_PERIOD_MS
      : now + SUBSCRIPTION_BILLING_PERIOD_MS;
    const cycleStart = now;
    const cycleEnd = now + SUBSCRIPTION_BILLING_PERIOD_MS;
    const action: SubscriptionHistoryAction = isRenewal
      ? 'renewed'
      : prevPlan === 'pro' && targetPlan === 'ultra'
        ? 'upgraded'
        : 'activated';

    const batch = writeBatch(db);
    batch.update(doc(db, 'paymentRequests', request.id), {
      status: 'approved',
      adminNote: adminNote.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', request.uid), {
      activePlan: targetPlan,
      activeModel: planSpec.modelId,
      subscriptionStatus: 'active',
      subscriptionStartedAt: now,
      subscriptionExpiresAt: nextExpiresAt,
      billingCycleStart: cycleStart,
      billingCycleEnd: cycleEnd,
      lastSubscriptionPlan: prevPlan,
      monthlyUsageKey: `${targetPlan}_cycle_${cycleStart}`,
      monthlyMessagesUsed: 0,
      updatedAt: serverTimestamp(),
    });
    const payId = generateId('pay');
    batch.set(doc(db, 'users', request.uid, 'payments', payId), {
      uid: request.uid,
      plan: targetPlan,
      amountInr: Math.max(0, Math.round(request.amountInr)),
      orderId: (request.transactionRef || request.id).slice(0, 128),
      paymentId: (request.utrNumber || 'UTR_VERIFIED').slice(0, 128),
      status: 'verified',
      createdAt: serverTimestamp(),
    });
    const histId = generateId('sub');
    batch.set(doc(db, 'users', request.uid, 'subscriptionHistory', histId), {
      uid: request.uid,
      plan: targetPlan,
      previousPlan: prevPlan,
      action,
      amountInr: Math.max(0, Math.round(request.amountInr)),
      paymentRef: request.transactionRef.slice(0, 128),
      utrNumber: request.utrNumber.slice(0, 64),
      note: adminNote.slice(0, 300),
      actorEmail: actorEmail.slice(0, 160),
      expiresAt: nextExpiresAt,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    // Sync server quota ledger cleanly (non-blocking if Firestore commit succeeded)
    try {
      const res = await fetchWithFirebaseAuth('/api/payments/admin-verify', {
        method: 'POST',
        body: JSON.stringify({
          adminEmail: actorEmail,
          targetUid: request.uid,
          decision: 'approve',
          plan: targetPlan,
          utrNumber: request.utrNumber,
        }),
      });
      await safeParseJsonResponse(res, '/api/payments/admin-verify');
    } catch {
      // Non-fatal; server also reads Firestore users/{uid} authoritatively
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, reqPath);
  }
}

export async function adminRejectPaymentRequest(
  request: PaymentVerificationRequest,
  downgradeToFree = true,
  adminNote = 'UTR rejected / reverted by Super Admin',
  actorEmail = 'admin'
): Promise<void> {
  const reqPath = `paymentRequests/${request.id}`;
  const freeSpec = PLAN_CATALOG.free;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'paymentRequests', request.id), {
      status: 'rejected',
      adminNote: adminNote.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    if (downgradeToFree) {
      batch.update(doc(db, 'users', request.uid), {
        activePlan: 'free',
        activeModel: freeSpec.modelId,
        subscriptionStatus: 'free',
        subscriptionExpiresAt: 0,
        billingCycleStart: 0,
        billingCycleEnd: 0,
        lastSubscriptionPlan: request.currentPlan || 'free',
        updatedAt: serverTimestamp(),
      });
    }
    const histId = generateId('sub');
    batch.set(doc(db, 'users', request.uid, 'subscriptionHistory', histId), {
      uid: request.uid,
      plan: downgradeToFree ? 'free' : request.requestedPlan,
      previousPlan: request.currentPlan,
      action: 'payment_rejected',
      amountInr: Math.max(0, Math.round(request.amountInr)),
      paymentRef: request.transactionRef.slice(0, 128),
      utrNumber: request.utrNumber.slice(0, 64),
      note: adminNote.slice(0, 300),
      actorEmail: actorEmail.slice(0, 160),
      expiresAt: 0,
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    try {
      const res = await fetchWithFirebaseAuth('/api/payments/admin-verify', {
        method: 'POST',
        body: JSON.stringify({
          adminEmail: actorEmail,
          targetUid: request.uid,
          decision: 'reject',
          utrNumber: request.utrNumber,
        }),
      });
      await safeParseJsonResponse(res, '/api/payments/admin-verify');
    } catch {
      // Non-fatal
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, reqPath);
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
            utrNumber: data.utrNumber ? String(data.utrNumber) : undefined,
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

  try {
    const todayKey = getTodayIstDateKey();
    await runTransaction(db, async (tx) => {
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

      const nextPrompt = existingPrompt + addPrompt;
      const nextCompletion = existingCompletion + addCompletion;
      const nextTotal = Math.max(existingTotal + addTotal, nextPrompt + nextCompletion > 0 ? existingTotal : 0);
      const nextDaily = existingDailyUsed + addTotal;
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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
  try {
    await runTransaction(db, async (tx) => {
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
      if (consumed >= credits) return;
      tx.update(userRef, {
        walletMessagesConsumed: consumed + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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



