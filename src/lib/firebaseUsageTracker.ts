import type {
  FirebaseClientUsageSnapshot,
  FirebaseCollectionKey,
  FirebaseCollectionUsageEntry,
} from '../types';

export const SPARK_FREE_TIER_LIMITS = {
  firestoreReadsPerDay: 50_000,
  firestoreWritesPerDay: 20_000,
  firestoreDeletesPerDay: 20_000,
  firestoreStoredGiB: 1,
  firestoreStoredBytes: 1024 * 1024 * 1024, // 1 GiB
  firestoreEgressGiBPerMonth: 10,
  firestoreEgressBytesPerMonth: 10 * 1024 * 1024 * 1024, // 10 GiB/month
  authMauPerMonth: 50_000,
  phoneAuthSmsPerDaySpark: 10,
  storageStoredGB: 5,
  storageStoredBytes: 5 * 1000 * 1000 * 1000,
  storageDownloadGBPerDay: 1,
  storageDownloadBytesPerDay: 1 * 1000 * 1000 * 1000,
  hostingStoredGB: 10,
  hostingTransferMBPerDay: 360,
} as const;

const STORAGE_KEY_PREFIX = 'amp_firebase_usage_v1';

const ALL_COLLECTION_KEYS: FirebaseCollectionKey[] = [
  'users',
  'userSessions',
  'chats',
  'messages',
  'hisab',
  'notes',
  'codeSnippets',
  'alarms',
  'activityHistory',
  'scheduledTasks',
  'appBuildPipelines',
  'config',
  'paymentOrders',
  'adminAuditLogs',
  'promoCodes',
  'scamReports',
  'walletTransactions',
  'adminRoles',
  'adminVault',
  'other',
];

export function getPacificDateKey(nowMs = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(nowMs));
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below
  }
  return new Date(nowMs - 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function getIstDateKey(nowMs = Date.now()): string {
  return new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function getPacificMonthKey(nowMs = Date.now()): string {
  return getPacificDateKey(nowMs).slice(0, 7);
}

export function getNextPacificMidnightResetInfo(nowMs = Date.now()): {
  hoursRemaining: number;
  minutesRemaining: number;
  istLabel: string;
} {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = fmt.formatToParts(new Date(nowMs));
    const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
    const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const ss = Number(parts.find((p) => p.type === 'second')?.value ?? 0);
    const elapsedSec = hh * 3600 + mm * 60 + ss;
    const remainingSec = Math.max(0, 86_400 - elapsedSec);
    const resetMs = nowMs + remainingSec * 1000;
    const istLabel = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(resetMs));
    return {
      hoursRemaining: Math.floor(remainingSec / 3600),
      minutesRemaining: Math.floor((remainingSec % 3600) / 60),
      istLabel: `${istLabel} IST`,
    };
  } catch {
    return {
      hoursRemaining: 0,
      minutesRemaining: 0,
      istLabel: '1:30 PM IST',
    };
  }
}

function createEmptyByCollection(): Record<FirebaseCollectionKey, FirebaseCollectionUsageEntry> {
  const out = {} as Record<FirebaseCollectionKey, FirebaseCollectionUsageEntry>;
  for (const key of ALL_COLLECTION_KEYS) {
    out[key] = {
      collection: key,
      reads: 0,
      writes: 0,
      deletes: 0,
      snapshots: 0,
      approxBytes: 0,
    };
  }
  return out;
}

export function normalizeCollectionKey(pathOrName: string): FirebaseCollectionKey {
  const p = String(pathOrName || '').toLowerCase();
  if (p.includes('/messages') || p === 'messages') return 'messages';
  if (p.includes('/chats') || p === 'chats') return 'chats';
  if (p.includes('/hisab') || p === 'hisab') return 'hisab';
  if (p.includes('/notes') || p === 'notes') return 'notes';
  if (p.includes('/codesnippets') || p === 'codesnippets') return 'codeSnippets';
  if (p.includes('/alarms') || p === 'alarms') return 'alarms';
  if (p.includes('/activityhistory') || p === 'activityhistory') return 'activityHistory';
  if (p.includes('/scheduledtasks') || p === 'scheduledtasks') return 'scheduledTasks';
  if (p.includes('/appbuildpipelines') || p === 'appbuildpipelines') return 'appBuildPipelines';
  if (p.includes('usersessions')) return 'userSessions';
  if (p.includes('paymentorders') || p.includes('/payments')) return 'paymentOrders';
  if (p.includes('adminauditlogs')) return 'adminAuditLogs';
  if (p.includes('promocodes')) return 'promoCodes';
  if (p.includes('scamreports')) return 'scamReports';
  if (p.includes('wallettransactions')) return 'walletTransactions';
  if (p.includes('adminroles')) return 'adminRoles';
  if (p.includes('adminvault')) return 'adminVault';
  if (p.startsWith('config') || p.includes('/config/')) return 'config';
  if (p.startsWith('users') || p.includes('/users/')) return 'users';
  return 'other';
}

const activeListenersMap = new Map<string, string>();
const subscriberCallbacks = new Set<() => void>();

function loadOrCreateState(): FirebaseClientUsageSnapshot {
  const pacificDateKey = getPacificDateKey();
  const istDateKey = getIstDateKey();
  const monthKey = getPacificMonthKey();

  const blank: FirebaseClientUsageSnapshot = {
    pacificDateKey,
    istDateKey,
    monthKey,
    readsToday: 0,
    writesToday: 0,
    deletesToday: 0,
    snapshotDeliveriesToday: 0,
    approxBytesTransferredToday: 0,
    approxBytesTransferredMonth: 0,
    storageBytesUploadedMonth: 0,
    storageUploadsToday: 0,
    storageDeletesToday: 0,
    activeListenersCount: activeListenersMap.size,
    activeListenerCollections: Array.from(activeListenersMap.values()),
    byCollection: createEmptyByCollection(),
    lastUpdatedAt: Date.now(),
  };

  if (typeof window === 'undefined') return blank;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PREFIX);
    if (!raw) return blank;
    const parsed = JSON.parse(raw) as Partial<FirebaseClientUsageSnapshot>;
    const samePacificDay = parsed.pacificDateKey === pacificDateKey;
    const sameMonth = parsed.monthKey === monthKey;

    const byCollection = createEmptyByCollection();
    if (samePacificDay && parsed.byCollection && typeof parsed.byCollection === 'object') {
      for (const k of ALL_COLLECTION_KEYS) {
        const entry = (parsed.byCollection as Record<string, Partial<FirebaseCollectionUsageEntry>>)[k];
        if (entry) {
          byCollection[k] = {
            collection: k,
            reads: Number(entry.reads || 0),
            writes: Number(entry.writes || 0),
            deletes: Number(entry.deletes || 0),
            snapshots: Number(entry.snapshots || 0),
            approxBytes: Number(entry.approxBytes || 0),
          };
        }
      }
    }

    return {
      pacificDateKey,
      istDateKey,
      monthKey,
      readsToday: samePacificDay ? Number(parsed.readsToday || 0) : 0,
      writesToday: samePacificDay ? Number(parsed.writesToday || 0) : 0,
      deletesToday: samePacificDay ? Number(parsed.deletesToday || 0) : 0,
      snapshotDeliveriesToday: samePacificDay ? Number(parsed.snapshotDeliveriesToday || 0) : 0,
      approxBytesTransferredToday: samePacificDay ? Number(parsed.approxBytesTransferredToday || 0) : 0,
      approxBytesTransferredMonth: sameMonth ? Number(parsed.approxBytesTransferredMonth || 0) : 0,
      storageBytesUploadedMonth: sameMonth ? Number(parsed.storageBytesUploadedMonth || 0) : 0,
      storageUploadsToday: samePacificDay ? Number(parsed.storageUploadsToday || 0) : 0,
      storageDeletesToday: samePacificDay ? Number(parsed.storageDeletesToday || 0) : 0,
      activeListenersCount: activeListenersMap.size,
      activeListenerCollections: Array.from(activeListenersMap.values()),
      byCollection,
      lastUpdatedAt: Number(parsed.lastUpdatedAt || Date.now()),
    };
  } catch {
    return blank;
  }
}

let cachedState: FirebaseClientUsageSnapshot = loadOrCreateState();
let persistTimer: number | null = null;

function schedulePersist() {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      window.localStorage.setItem(STORAGE_KEY_PREFIX, JSON.stringify(cachedState));
    } catch {
      // Ignore storage quota errors
    }
    subscriberCallbacks.forEach((cb) => {
      try {
        cb();
      } catch {
        // Ignore subscriber errors
      }
    });
  }, 150);
}

function ensureFreshWindow() {
  const pacificNow = getPacificDateKey();
  const monthNow = getPacificMonthKey();
  if (cachedState.pacificDateKey !== pacificNow || cachedState.monthKey !== monthNow) {
    cachedState = loadOrCreateState();
  }
}

export function trackClientFirestoreOp(
  kind: 'read' | 'write' | 'delete' | 'snapshot',
  pathOrCollection: string,
  docCount = 1,
  approxBytes = 650
): void {
  ensureFreshWindow();
  const safeCount = Math.max(0, Math.round(docCount));
  const col = normalizeCollectionKey(pathOrCollection);
  const bucket = cachedState.byCollection[col] || cachedState.byCollection.other;
  const totalBytes = Math.max(0, Math.round(approxBytes)) * Math.max(1, safeCount);

  if (kind === 'read') {
    cachedState.readsToday += safeCount;
    bucket.reads += safeCount;
    cachedState.approxBytesTransferredToday += totalBytes;
    cachedState.approxBytesTransferredMonth += totalBytes;
    bucket.approxBytes += totalBytes;
  } else if (kind === 'snapshot') {
    const effectiveReads = Math.max(1, safeCount);
    cachedState.readsToday += effectiveReads;
    cachedState.snapshotDeliveriesToday += 1;
    bucket.reads += effectiveReads;
    bucket.snapshots += 1;
    cachedState.approxBytesTransferredToday += totalBytes;
    cachedState.approxBytesTransferredMonth += totalBytes;
    bucket.approxBytes += totalBytes;
  } else if (kind === 'write') {
    const writes = Math.max(1, safeCount);
    cachedState.writesToday += writes;
    bucket.writes += writes;
    cachedState.approxBytesTransferredToday += totalBytes;
    cachedState.approxBytesTransferredMonth += totalBytes;
    bucket.approxBytes += totalBytes;
  } else if (kind === 'delete') {
    const deletes = Math.max(1, safeCount);
    cachedState.deletesToday += deletes;
    bucket.deletes += deletes;
  }

  cachedState.istDateKey = getIstDateKey();
  cachedState.lastUpdatedAt = Date.now();
  schedulePersist();
}

export function trackClientStorageOp(
  kind: 'upload' | 'delete',
  bytes = 0
): void {
  ensureFreshWindow();
  if (kind === 'upload') {
    cachedState.storageUploadsToday += 1;
    cachedState.storageBytesUploadedMonth += Math.max(0, Math.round(bytes));
  } else {
    cachedState.storageDeletesToday += 1;
  }
  cachedState.lastUpdatedAt = Date.now();
  schedulePersist();
}

export function registerActiveFirestoreListener(
  collectionLabel: string
): () => void {
  const id = `${collectionLabel}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  activeListenersMap.set(id, collectionLabel);
  cachedState.activeListenersCount = activeListenersMap.size;
  cachedState.activeListenerCollections = Array.from(activeListenersMap.values());
  schedulePersist();
  return () => {
    activeListenersMap.delete(id);
    cachedState.activeListenersCount = activeListenersMap.size;
    cachedState.activeListenerCollections = Array.from(activeListenersMap.values());
    schedulePersist();
  };
}

export function getClientFirebaseUsageSnapshot(): FirebaseClientUsageSnapshot {
  ensureFreshWindow();
  return {
    ...cachedState,
    activeListenersCount: activeListenersMap.size,
    activeListenerCollections: Array.from(activeListenersMap.values()),
    byCollection: { ...cachedState.byCollection },
  };
}

export function subscribeClientFirebaseUsage(listener: () => void): () => void {
  subscriberCallbacks.add(listener);
  return () => {
    subscriberCallbacks.delete(listener);
  };
}

export function resetClientFirebaseUsageSnapshot(): void {
  if (persistTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY_PREFIX);
    } catch {
      // Ignore
    }
  }
  cachedState = loadOrCreateState();
  subscriberCallbacks.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore
    }
  });
}

export function formatBytesCompact(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(3)} GiB`;
}
