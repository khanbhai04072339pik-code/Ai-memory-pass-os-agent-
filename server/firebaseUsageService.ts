import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_FIREBASE_USAGE_STORE_FILE = path.resolve(
  __dirname,
  '..',
  '.firebase-usage-store.json'
);

export interface FirebaseUsageStoreData {
  pacificDateKey: string;
  istDateKey: string;
  monthKey: string;
  serverReadsToday: number;
  serverWritesToday: number;
  serverDeletesToday: number;
  serverReadsMonth: number;
  serverWritesMonth: number;
  serverDeletesMonth: number;
  serverApproxBytesMonth: number;
  authVerificationsToday: number;
  authAdminOpsToday: number;
  byRouteCollection: Record<string, { reads: number; writes: number; deletes: number }>;
  lastUpdatedAt: number;
}

export function getPacificDateKeyServer(nowMs = Date.now()): string {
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

export function getIstDateKeyServer(nowMs = Date.now()): string {
  return new Date(nowMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function getPacificMonthKeyServer(nowMs = Date.now()): string {
  return getPacificDateKeyServer(nowMs).slice(0, 7);
}

export function getNextPacificMidnightIsoServer(nowMs = Date.now()): string {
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
    return new Date(nowMs + Math.max(60, 86_400 - elapsedSec) * 1000).toISOString();
  } catch {
    return new Date(nowMs + 12 * 3600 * 1000).toISOString();
  }
}

export function getNextMonthStartIsoServer(nowMs = Date.now()): string {
  const now = new Date(nowMs);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 8, 0, 0)).toISOString();
}

function createFreshStore(nowMs = Date.now()): FirebaseUsageStoreData {
  return {
    pacificDateKey: getPacificDateKeyServer(nowMs),
    istDateKey: getIstDateKeyServer(nowMs),
    monthKey: getPacificMonthKeyServer(nowMs),
    serverReadsToday: 0,
    serverWritesToday: 0,
    serverDeletesToday: 0,
    serverReadsMonth: 0,
    serverWritesMonth: 0,
    serverDeletesMonth: 0,
    serverApproxBytesMonth: 0,
    authVerificationsToday: 0,
    authAdminOpsToday: 0,
    byRouteCollection: {},
    lastUpdatedAt: nowMs,
  };
}

function reconcileStoreWindow(store: FirebaseUsageStoreData, nowMs = Date.now()): FirebaseUsageStoreData {
  const pacificNow = getPacificDateKeyServer(nowMs);
  const istNow = getIstDateKeyServer(nowMs);
  const monthNow = getPacificMonthKeyServer(nowMs);

  if (store.monthKey !== monthNow) {
    return createFreshStore(nowMs);
  }
  if (store.pacificDateKey !== pacificNow) {
    return {
      ...store,
      pacificDateKey: pacificNow,
      istDateKey: istNow,
      serverReadsToday: 0,
      serverWritesToday: 0,
      serverDeletesToday: 0,
      authVerificationsToday: 0,
      authAdminOpsToday: 0,
      byRouteCollection: {},
      lastUpdatedAt: nowMs,
    };
  }
  store.istDateKey = istNow;
  return store;
}

function loadStoreFromDisk(): FirebaseUsageStoreData {
  try {
    if (!fs.existsSync(DEFAULT_FIREBASE_USAGE_STORE_FILE)) {
      return createFreshStore();
    }
    const raw = fs.readFileSync(DEFAULT_FIREBASE_USAGE_STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseUsageStoreData>;
    const base = createFreshStore();
    const merged: FirebaseUsageStoreData = {
      ...base,
      ...parsed,
      byRouteCollection:
        parsed.byRouteCollection && typeof parsed.byRouteCollection === 'object'
          ? parsed.byRouteCollection
          : {},
    };
    return reconcileStoreWindow(merged);
  } catch {
    return createFreshStore();
  }
}

let usageStore: FirebaseUsageStoreData = loadStoreFromDisk();
let flushTimer: NodeJS.Timeout | null = null;

function scheduleFlushToDisk() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      const tmp = `${DEFAULT_FIREBASE_USAGE_STORE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(usageStore, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, DEFAULT_FIREBASE_USAGE_STORE_FILE);
    } catch {
      // Ignore disk write failure on ephemeral containers
    }
  }, 500);
}

export function trackServerFirebaseRestOp(
  kind: 'read' | 'write' | 'delete',
  collectionTag: string,
  count = 1,
  approxBytes = 750
): void {
  const now = Date.now();
  usageStore = reconcileStoreWindow(usageStore, now);
  const safeCount = Math.max(1, Math.round(count));
  const tag = String(collectionTag || 'other').slice(0, 64);
  if (!usageStore.byRouteCollection[tag]) {
    usageStore.byRouteCollection[tag] = { reads: 0, writes: 0, deletes: 0 };
  }

  if (kind === 'read') {
    usageStore.serverReadsToday += safeCount;
    usageStore.serverReadsMonth += safeCount;
    usageStore.byRouteCollection[tag].reads += safeCount;
    usageStore.serverApproxBytesMonth += Math.max(0, approxBytes) * safeCount;
  } else if (kind === 'write') {
    usageStore.serverWritesToday += safeCount;
    usageStore.serverWritesMonth += safeCount;
    usageStore.byRouteCollection[tag].writes += safeCount;
    usageStore.serverApproxBytesMonth += Math.max(0, approxBytes) * safeCount;
  } else {
    usageStore.serverDeletesToday += safeCount;
    usageStore.serverDeletesMonth += safeCount;
    usageStore.byRouteCollection[tag].deletes += safeCount;
  }

  usageStore.lastUpdatedAt = now;
  scheduleFlushToDisk();
}

export function trackServerFirebaseAuthOp(kind: 'verify_token' | 'admin_lookup'): void {
  const now = Date.now();
  usageStore = reconcileStoreWindow(usageStore, now);
  if (kind === 'verify_token') {
    usageStore.authVerificationsToday += 1;
  } else {
    usageStore.authAdminOpsToday += 1;
  }
  usageStore.lastUpdatedAt = now;
  scheduleFlushToDisk();
}

export function getServerFirebaseUsageSnapshot(): FirebaseUsageStoreData {
  usageStore = reconcileStoreWindow(usageStore);
  return {
    ...usageStore,
    byRouteCollection: { ...usageStore.byRouteCollection },
  };
}

export function resetServerFirebaseUsageSnapshot(): FirebaseUsageStoreData {
  usageStore = createFreshStore();
  scheduleFlushToDisk();
  return getServerFirebaseUsageSnapshot();
}
