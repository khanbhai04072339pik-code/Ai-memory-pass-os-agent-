import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sliders,
  Users,
  Wifi,
} from 'lucide-react';
import {
  formatBytesCompact,
  getNextPacificMidnightResetInfo,
  SPARK_FREE_TIER_LIMITS,
} from '../../lib/firebaseUsageTracker';
import type {
  AdminAuditLogEntry,
  AdminRoleEntry,
  FirebaseClientUsageSnapshot,
  FirebaseCollectionKey,
  PromoCodeEntry,
  RazorpayOrderRecord,
  RazorpayWebhookEventRecord,
  ScamReportEntry,
  ServerFirebaseUsageReport,
  UserProfile,
  UserSessionEntry,
  WalletTransactionEntry,
} from '../../types';

interface FirebaseFreeTierPageProps {
  clientUsage: FirebaseClientUsageSnapshot;
  serverUsage: ServerFirebaseUsageReport | null;
  loadingServer: boolean;
  serverError: string | null;
  users: UserProfile[];
  sessions: UserSessionEntry[];
  orders: RazorpayOrderRecord[];
  webhooks: RazorpayWebhookEventRecord[];
  auditLogs: AdminAuditLogEntry[];
  promos: PromoCodeEntry[];
  scamReports: ScamReportEntry[];
  walletTxs: WalletTransactionEntry[];
  adminRoles: AdminRoleEntry[];
  todayIstKey: string;
  isReadOnly?: boolean;
  onRefresh: () => Promise<void>;
  onResetCounters: () => Promise<void>;
}

const COLLECTION_META: Record<
  FirebaseCollectionKey,
  { label: string; mvpRole: string; category: 'mvp' | 'admin' | 'retired' }
> = {
  users: { label: 'users/{uid}', mvpRole: 'Profiles, plans & token ledger', category: 'mvp' },
  userSessions: { label: 'userSessions/{uid}', mvpRole: 'Live device & session heartbeat', category: 'mvp' },
  chats: { label: 'users/{uid}/chats', mvpRole: 'Conversation threads', category: 'mvp' },
  messages: { label: 'chats/{id}/messages', mvpRole: 'Chat messages & AI replies', category: 'mvp' },
  hisab: { label: 'users/{uid}/hisab', mvpRole: 'Auto-Hisab expense & income ledger', category: 'mvp' },
  notes: { label: 'users/{uid}/notes', mvpRole: 'Personal Notes Vault', category: 'mvp' },
  codeSnippets: { label: 'users/{uid}/codeSnippets', mvpRole: 'Code Snippets Vault', category: 'mvp' },
  alarms: { label: 'users/{uid}/alarms', mvpRole: 'Voice Alarms & reminders', category: 'mvp' },
  activityHistory: { label: 'users/{uid}/activityHistory', mvpRole: 'Action history log', category: 'mvp' },
  scheduledTasks: { label: 'users/{uid}/scheduledTasks', mvpRole: 'Smart planner queue', category: 'mvp' },
  appBuildPipelines: { label: 'users/{uid}/appBuildPipelines', mvpRole: 'Archived builder pipelines', category: 'retired' },
  config: { label: 'config/*', mvpRole: 'Global quotas, pricing, kill-switches', category: 'admin' },
  paymentOrders: { label: 'paymentOrders & payments', mvpRole: 'Razorpay orders & history', category: 'admin' },
  adminAuditLogs: { label: 'adminAuditLogs', mvpRole: 'Admin action audit trail', category: 'admin' },
  promoCodes: { label: 'promoCodes', mvpRole: 'Discount & promo coupons', category: 'admin' },
  scamReports: { label: 'scamReports', mvpRole: 'Security & archived logs', category: 'admin' },
  walletTransactions: { label: 'walletTransactions', mvpRole: 'Wallet bonus credit ledger', category: 'admin' },
  adminRoles: { label: 'adminRoles', mvpRole: 'RBAC admin delegation', category: 'admin' },
  adminVault: { label: 'adminVault', mvpRole: 'Encrypted Gemini Key Vault backup', category: 'admin' },
  other: { label: 'other / test', mvpRole: 'Health connection probe', category: 'admin' },
};

function getMeterStatus(pct: number): {
  label: string;
  barClass: string;
  textClass: string;
} {
  if (pct >= 85) {
    return {
      label: 'Critical',
      barClass: 'bg-rose-500',
      textClass: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (pct >= 60) {
    return {
      label: 'Watch',
      barClass: 'bg-amber-500',
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  return {
    label: 'Safe',
    barClass: 'bg-emerald-500',
    textClass: 'text-emerald-600 dark:text-emerald-400',
  };
}

export const FirebaseFreeTierPage: React.FC<FirebaseFreeTierPageProps> = ({
  clientUsage,
  serverUsage,
  loadingServer,
  serverError,
  users,
  sessions,
  orders,
  webhooks,
  auditLogs,
  promos,
  scamReports,
  walletTxs,
  adminRoles,
  todayIstKey,
  isReadOnly = false,
  onRefresh,
  onResetCounters,
}) => {
  const [collectionSearch, setCollectionSearch] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<'all' | 'active' | 'mvp'>('all');
  const [confirmReset, setConfirmReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Interactive Spark Capacity Simulator state
  const [simDau, setSimDau] = useState(120);
  const [simMsgsPerUser, setSimMsgsPerUser] = useState(8);
  const [simHeartbeatsPerUser, setSimHeartbeatsPerUser] = useState(4);

  const safeUsers = Array.isArray(users) ? users : [];
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  const safeOrders = Array.isArray(orders) ? orders : [];
  const safeWebhooks = Array.isArray(webhooks) ? webhooks : [];
  const safeAuditLogs = Array.isArray(auditLogs) ? auditLogs : [];
  const safePromos = Array.isArray(promos) ? promos : [];
  const safeScamReports = Array.isArray(scamReports) ? scamReports : [];
  const safeWalletTxs = Array.isArray(walletTxs) ? walletTxs : [];
  const safeAdminRoles = Array.isArray(adminRoles) ? adminRoles : [];

  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const resetInfo = useMemo(() => getNextPacificMidnightResetInfo(nowTick), [nowTick]);

  const summary = useMemo(() => {
    const trackedReadsToday = clientUsage.readsToday + (serverUsage?.serverReadsToday ?? 0);
    const trackedWritesToday = clientUsage.writesToday + (serverUsage?.serverWritesToday ?? 0);
    const trackedDeletesToday = clientUsage.deletesToday + (serverUsage?.serverDeletesToday ?? 0);

    // Estimate fleet-wide daily Firestore activity from live user message & session counters
    const todayMessagesFleet = safeUsers.reduce(
      (sum, u) => sum + (u?.dailyUsageDate === todayIstKey ? Number(u?.dailyMessagesUsed || 0) : 0),
      0
    );
    const activeUsersToday = safeUsers.filter(
      (u) => u?.dailyUsageDate === todayIstKey && Number(u?.dailyMessagesUsed || 0) > 0
    ).length;

    // Each user message typically triggers ~2-3 reads (cached profile/config + server quota check) and ~3 writes (user msg + ai msg + usage counter)
    const estimatedFleetReads =
      Math.max(trackedReadsToday, activeUsersToday * 8 + todayMessagesFleet * 2);
    const estimatedFleetWrites =
      Math.max(trackedWritesToday, activeUsersToday * 3 + todayMessagesFleet * 3);

    const readPct = Math.min(
      100,
      Number(((trackedReadsToday / SPARK_FREE_TIER_LIMITS.firestoreReadsPerDay) * 100).toFixed(2))
    );
    const writePct = Math.min(
      100,
      Number(((trackedWritesToday / SPARK_FREE_TIER_LIMITS.firestoreWritesPerDay) * 100).toFixed(2))
    );
    const deletePct = Math.min(
      100,
      Number(((trackedDeletesToday / SPARK_FREE_TIER_LIMITS.firestoreDeletesPerDay) * 100).toFixed(2))
    );

    const fleetReadPct = Math.min(
      100,
      Number(((estimatedFleetReads / SPARK_FREE_TIER_LIMITS.firestoreReadsPerDay) * 100).toFixed(2))
    );
    const fleetWritePct = Math.min(
      100,
      Number(((estimatedFleetWrites / SPARK_FREE_TIER_LIMITS.firestoreWritesPerDay) * 100).toFixed(2))
    );

    // Estimate stored Firestore bytes honestly from loaded documents + cumulative message volume
    const totalCumulativeMsgs = safeUsers.reduce(
      (sum, u) => sum + Math.max(Number(u?.dailyMessagesUsed || 0), Number(u?.monthlyMessagesUsed || 0)),
      0
    );
    const topLevelDocCount =
      safeUsers.length +
      safeSessions.length +
      safeOrders.length +
      safeWebhooks.length +
      safeAuditLogs.length +
      safePromos.length +
      safeScamReports.length +
      safeWalletTxs.length +
      safeAdminRoles.length +
      8; // config docs

    const estimatedDocBytes =
      safeUsers.length * 1650 +
      safeSessions.length * 620 +
      safeOrders.length * 1150 +
      safeWebhooks.length * 780 +
      safeAuditLogs.length * 520 +
      safePromos.length * 420 +
      safeScamReports.length * 850 +
      safeWalletTxs.length * 480 +
      safeAdminRoles.length * 380 +
      8 * 700 +
      totalCumulativeMsgs * 1400; // estimated chat + assistant message + hisab subcollection footprint

    const storagePct = Math.min(
      100,
      Number(((estimatedDocBytes / SPARK_FREE_TIER_LIMITS.firestoreStoredBytes) * 100).toFixed(3))
    );

    const monthlyEgressBytes =
      clientUsage.approxBytesTransferredMonth + (serverUsage?.serverApproxBytesMonth ?? 0);
    const egressPct = Math.min(
      100,
      Number(((monthlyEgressBytes / SPARK_FREE_TIER_LIMITS.firestoreEgressBytesPerMonth) * 100).toFixed(3))
    );

    // Auth count (prefer Firebase Admin listUsers if permitted, else Firestore registered users)
    const authUsersCount =
      typeof serverUsage?.authUsersCount === 'number'
        ? serverUsage.authUsersCount
        : safeUsers.length;
    const authMauPct = Math.min(
      100,
      Number(((authUsersCount / SPARK_FREE_TIER_LIMITS.authMauPerMonth) * 100).toFixed(3))
    );

    const providerCounts = serverUsage?.authProvidersBreakdown || {
      google: safeUsers.filter((u) => u?.authProvider === 'google').length,
      phone: safeUsers.filter((u) => u?.authProvider === 'phone').length,
      email: safeUsers.filter((u) => u?.authProvider === 'email').length,
      other: 0,
    };

    const cloudStoragePct = Math.min(
      100,
      Number(((clientUsage.storageBytesUploadedMonth / SPARK_FREE_TIER_LIMITS.storageStoredBytes) * 100).toFixed(3))
    );

    return {
      trackedReadsToday,
      trackedWritesToday,
      trackedDeletesToday,
      estimatedFleetReads,
      estimatedFleetWrites,
      todayMessagesFleet,
      activeUsersToday,
      readPct,
      writePct,
      deletePct,
      fleetReadPct,
      fleetWritePct,
      topLevelDocCount,
      estimatedDocBytes,
      storagePct,
      monthlyEgressBytes,
      egressPct,
      authUsersCount,
      authMauPct,
      providerCounts,
      cloudStoragePct,
    };
  }, [
    clientUsage,
    serverUsage,
    safeUsers,
    safeSessions,
    safeOrders,
    safeWebhooks,
    safeAuditLogs,
    safePromos,
    safeScamReports,
    safeWalletTxs,
    safeAdminRoles,
    todayIstKey,
  ]);

  const collectionRows = useMemo(() => {
    const serverByCol = serverUsage?.byRouteCollection || {};
    const loadedDocCounts: Partial<Record<FirebaseCollectionKey, number>> = {
      users: safeUsers.length,
      userSessions: safeSessions.length,
      paymentOrders: safeOrders.length,
      adminAuditLogs: safeAuditLogs.length,
      promoCodes: safePromos.length,
      scamReports: safeScamReports.length,
      walletTransactions: safeWalletTxs.length,
      adminRoles: safeAdminRoles.length,
      config: 8,
    };

    const allKeys = Object.keys(COLLECTION_META) as FirebaseCollectionKey[];
    const rows = allKeys.map((key) => {
      const clientCol = clientUsage.byCollection[key] || {
        collection: key,
        reads: 0,
        writes: 0,
        deletes: 0,
        snapshots: 0,
        approxBytes: 0,
      };
      const srv = serverByCol[key] || { reads: 0, writes: 0, deletes: 0 };
      const reads = clientCol.reads + srv.reads;
      const writes = clientCol.writes + srv.writes;
      const deletes = clientCol.deletes + srv.deletes;
      const totalOps = reads + writes + deletes;
      return {
        key,
        meta: COLLECTION_META[key],
        loadedDocs: loadedDocCounts[key] ?? null,
        reads,
        writes,
        deletes,
        snapshots: clientCol.snapshots,
        approxBytes: clientCol.approxBytes,
        totalOps,
      };
    });

    const q = collectionSearch.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (collectionFilter === 'active' && r.totalOps === 0 && !r.loadedDocs) return false;
        if (collectionFilter === 'mvp' && r.meta.category !== 'mvp') return false;
        if (!q) return true;
        return (
          r.key.toLowerCase().includes(q) ||
          r.meta.label.toLowerCase().includes(q) ||
          r.meta.mvpRole.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.totalOps - a.totalOps || (b.loadedDocs || 0) - (a.loadedDocs || 0));
  }, [
    clientUsage,
    serverUsage,
    safeUsers.length,
    safeSessions.length,
    safeOrders.length,
    safeAuditLogs.length,
    safePromos.length,
    safeScamReports.length,
    safeWalletTxs.length,
    safeAdminRoles.length,
    collectionSearch,
    collectionFilter,
  ]);

  const maxRowOps = useMemo(
    () => Math.max(1, ...collectionRows.map((r) => r.totalOps)),
    [collectionRows]
  );

  // Interactive Spark Capacity Simulator calculations
  const simulation = useMemo(() => {
    // Per DAU with IndexedDB cache ON:
    // Reads/user/day: ~3 boot/profile/config reads + 2 * msgs (server quota check + chat sync)
    const readsPerUser = 4 + simMsgsPerUser * 2;
    // Writes/user/day: ~1 profile/token batch + 2.2 * msgs (user msg + ai msg + usage counter) + heartbeats
    const writesPerUser = 1 + Math.round(simMsgsPerUser * 2.2) + simHeartbeatsPerUser;
    const estDailyReads = simDau * readsPerUser;
    const estDailyWrites = simDau * writesPerUser;
    const readPct = Math.round((estDailyReads / SPARK_FREE_TIER_LIMITS.firestoreReadsPerDay) * 100);
    const writePct = Math.round((estDailyWrites / SPARK_FREE_TIER_LIMITS.firestoreWritesPerDay) * 100);
    const maxSafeDauByReads = Math.floor((SPARK_FREE_TIER_LIMITS.firestoreReadsPerDay * 0.85) / readsPerUser);
    const maxSafeDauByWrites = Math.floor((SPARK_FREE_TIER_LIMITS.firestoreWritesPerDay * 0.85) / writesPerUser);
    const maxSafeDau = Math.min(maxSafeDauByReads, maxSafeDauByWrites);
    const bottleneck = maxSafeDauByWrites <= maxSafeDauByReads ? 'Writes (20K/day)' : 'Reads (50K/day)';
    const approxMonthlyMau = Math.round(simDau * 3.5);
    return {
      readsPerUser,
      writesPerUser,
      estDailyReads,
      estDailyWrites,
      readPct,
      writePct,
      maxSafeDau,
      bottleneck,
      approxMonthlyMau,
    };
  }, [simDau, simMsgsPerUser, simHeartbeatsPerUser]);

  const handleExportSnapshotCsv = () => {
    const headers = [
      'Collection',
      'MVP Role',
      'Loaded Docs',
      'Reads Today',
      'Writes Today',
      'Deletes Today',
      'Snapshot Deliveries',
      'Approx Bytes',
    ];
    const lines = [
      headers.join(','),
      ...collectionRows.map((r) =>
        [
          `"${r.meta.label}"`,
          `"${r.meta.mvpRole.replace(/"/g, '""')}"`,
          r.loadedDocs !== null ? r.loadedDocs : '—',
          r.reads,
          r.writes,
          r.deletes,
          r.snapshots,
          r.approxBytes,
        ].join(',')
      ),
      '',
      `"SUMMARY_TOTALS","Pacific ${clientUsage.pacificDateKey} / IST ${todayIstKey}",${summary.topLevelDocCount},${summary.trackedReadsToday},${summary.trackedWritesToday},${summary.trackedDeletesToday},${clientUsage.snapshotDeliveriesToday},${summary.monthlyEgressBytes}`,
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `firebase-spark-hisab-${todayIstKey}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleConfirmReset = async () => {
    setIsResetting(true);
    try {
      await onResetCounters();
      setConfirmReset(false);
    } finally {
      setIsResetting(false);
    }
  };

  const readStatus = getMeterStatus(summary.readPct);
  const writeStatus = getMeterStatus(summary.writePct);
  const deleteStatus = getMeterStatus(summary.deletePct);
  const storageStatus = getMeterStatus(summary.storagePct);

  return (
    <div className="space-y-6">
      {/* Header Zone */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-[#F4F5F7] flex items-center gap-2">
            <Database className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
            <span>Firebase Free Tier (Spark Plan) Hisab</span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-1">
            <span>Project {serverUsage?.projectId || 'practical-starlight-s7cdj'}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>Daily Quota Reset in {resetInfo.hoursRemaining}h {resetInfo.minutesRemaining}m ({resetInfo.istLabel})</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span className="font-mono tabular-nums">Pacific {clientUsage.pacificDateKey}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingServer}
            onClick={() => void onRefresh()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:border-blue-500/40 dark:hover:border-sky-400/40 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {loadingServer ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
            )}
            <span>Refresh Usage</span>
          </button>

          <button
            type="button"
            onClick={handleExportSnapshotCsv}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:border-blue-500/40 dark:hover:border-sky-400/40 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Export CSV</span>
          </button>

          {!isReadOnly && (
            confirmReset ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => void handleConfirmReset()}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isResetting ? 'Resetting…' : 'Confirm Reset'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:border-rose-500/40 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>Reset Session Counters</span>
              </button>
            )
          )}
        </div>
      </div>

      {serverError && (
        <div className="rounded-xl px-4 py-3 text-xs bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Backend telemetry warning: {serverError}. Showing client session + Firestore estimates.</span>
        </div>
      )}

      {/* Primary 4 Spark Daily & Storage Quota Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Reads */}
        <div className="cosmic-card cosmic-card-glow rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Firestore Reads / Day
            </span>
            <span className={`font-mono text-[11px] font-semibold ${readStatus.textClass}`}>
              {readStatus.label} · {summary.readPct}%
            </span>
          </div>

          <div>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              {summary.trackedReadsToday.toLocaleString('en-IN')}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                / {SPARK_FREE_TIER_LIMITS.firestoreReadsPerDay.toLocaleString('en-IN')}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
              Client {clientUsage.readsToday.toLocaleString('en-IN')} · Server {(serverUsage?.serverReadsToday ?? 0).toLocaleString('en-IN')}
            </p>
          </div>

          <div className="h-2 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${readStatus.barClass}`}
              style={{ width: `${summary.trackedReadsToday > 0 ? Math.max(2, summary.readPct) : 0}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#9CA3AF] font-mono tabular-nums">
            <span>
              Remaining {Math.max(0, SPARK_FREE_TIER_LIMITS.firestoreReadsPerDay - summary.trackedReadsToday).toLocaleString('en-IN')}
            </span>
            <span>Fleet est: {summary.estimatedFleetReads.toLocaleString('en-IN')}</span>
          </div>
        </div>

        {/* 2. Writes */}
        <div className="cosmic-card cosmic-card-glow rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Firestore Writes / Day
            </span>
            <span className={`font-mono text-[11px] font-semibold ${writeStatus.textClass}`}>
              {writeStatus.label} · {summary.writePct}%
            </span>
          </div>

          <div>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              {summary.trackedWritesToday.toLocaleString('en-IN')}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                / {SPARK_FREE_TIER_LIMITS.firestoreWritesPerDay.toLocaleString('en-IN')}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
              Client {clientUsage.writesToday.toLocaleString('en-IN')} · Server {(serverUsage?.serverWritesToday ?? 0).toLocaleString('en-IN')}
            </p>
          </div>

          <div className="h-2 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${writeStatus.barClass}`}
              style={{ width: `${summary.trackedWritesToday > 0 ? Math.max(2, summary.writePct) : 0}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#9CA3AF] font-mono tabular-nums">
            <span>
              Remaining {Math.max(0, SPARK_FREE_TIER_LIMITS.firestoreWritesPerDay - summary.trackedWritesToday).toLocaleString('en-IN')}
            </span>
            <span>Fleet est: {summary.estimatedFleetWrites.toLocaleString('en-IN')}</span>
          </div>
        </div>

        {/* 3. Deletes */}
        <div className="cosmic-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Firestore Deletes / Day
            </span>
            <span className={`font-mono text-[11px] font-semibold ${deleteStatus.textClass}`}>
              {deleteStatus.label} · {summary.deletePct}%
            </span>
          </div>

          <div>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              {summary.trackedDeletesToday.toLocaleString('en-IN')}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                / {SPARK_FREE_TIER_LIMITS.firestoreDeletesPerDay.toLocaleString('en-IN')}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
              Client {clientUsage.deletesToday.toLocaleString('en-IN')} · Server {(serverUsage?.serverDeletesToday ?? 0).toLocaleString('en-IN')}
            </p>
          </div>

          <div className="h-2 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${deleteStatus.barClass}`}
              style={{ width: `${summary.trackedDeletesToday > 0 ? Math.max(2, summary.deletePct) : 0}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#9CA3AF] font-mono tabular-nums">
            <span>
              Remaining {Math.max(0, SPARK_FREE_TIER_LIMITS.firestoreDeletesPerDay - summary.trackedDeletesToday).toLocaleString('en-IN')}
            </span>
            <span>Month del: {(serverUsage?.serverDeletesMonth ?? 0).toLocaleString('en-IN')}</span>
          </div>
        </div>

        {/* 4. Stored Data */}
        <div className="cosmic-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Firestore Data Size
            </span>
            <span className={`font-mono text-[11px] font-semibold ${storageStatus.textClass}`}>
              {storageStatus.label} · {summary.storagePct}%
            </span>
          </div>

          <div>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              {formatBytesCompact(summary.estimatedDocBytes)}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                / 1 GiB
              </span>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
              {summary.topLevelDocCount.toLocaleString('en-IN')} top docs · est. subcollections
            </p>
          </div>

          <div className="h-2 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${storageStatus.barClass}`}
              style={{ width: `${summary.estimatedDocBytes > 0 ? Math.max(2, Math.min(100, summary.storagePct)) : 0}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#9CA3AF] font-mono tabular-nums">
            <span>1 GiB Spark Free Cap</span>
            <span>IndexedDB Cache ON</span>
          </div>
        </div>
      </div>

      {/* Honest Tracking Notice */}
      <div className="rounded-xl bg-blue-500/8 dark:bg-sky-500/10 border border-blue-500/20 dark:border-sky-400/25 px-4 py-3 text-xs text-slate-700 dark:text-slate-200 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong>Zero-Write Accounting:</strong> Client reads/writes/deletes aur Backend REST ops bina kisi extra Firestore write ke locally track hote hain (taaki Spark quota waste na ho). <span className="font-mono tabular-nums">Fleet est</span> aapke registered users aur aaj ke <span className="font-mono tabular-nums">{summary.todayMessagesFleet}</span> AI messages ke hisaab se pure app ka projected daily load dikhata hai. Project-wide official billing graph hamesha Firebase Console Usage tab me verify hota hai.
        </p>
      </div>

      {/* Other Firebase Free Tier Services ("Baki Sari Chij") */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Auth MAU & Phone OTP */}
        <div className="cosmic-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-blue-600 dark:text-sky-400" />
              <span>Firebase Authentication</span>
            </span>
            <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
              50K MAU Free
            </span>
          </div>
          <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {summary.authUsersCount.toLocaleString('en-IN')}{' '}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              users ({summary.authMauPct}%)
            </span>
          </p>
          <div className="space-y-1 text-[11px] text-slate-600 dark:text-[#9CA3AF] font-mono tabular-nums">
            <div className="flex justify-between">
              <span>Google Sign-In / Email</span>
              <span>{summary.providerCounts.google + summary.providerCounts.email}</span>
            </div>
            <div className="flex justify-between">
              <span>Phone OTP (10 SMS/day Spark)</span>
              <span>{summary.providerCounts.phone}</span>
            </div>
            <div className="flex justify-between">
              <span>Token Verifications Today</span>
              <span>{(serverUsage?.authVerificationsToday ?? 0).toLocaleString('en-IN')}</span>
            </div>
          </div>
        </div>

        {/* Network Egress */}
        <div className="cosmic-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Wifi className="w-4 h-4 text-blue-600 dark:text-sky-400" />
              <span>Network Egress (Month)</span>
            </span>
            <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
              10 GiB/mo Free
            </span>
          </div>
          <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {formatBytesCompact(summary.monthlyEgressBytes)}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
              ({summary.egressPct}%)
            </span>
          </p>
          <div className="space-y-1 text-[11px] text-slate-600 dark:text-[#9CA3AF] font-mono tabular-nums">
            <div className="flex justify-between">
              <span>Client Sync Egress (Today)</span>
              <span>{formatBytesCompact(clientUsage.approxBytesTransferredToday)}</span>
            </div>
            <div className="flex justify-between">
              <span>Server REST Egress (Month)</span>
              <span>{formatBytesCompact(serverUsage?.serverApproxBytesMonth ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>Hosting Transfer Cap</span>
              <span>360 MB/day (10 GB)</span>
            </div>
          </div>
        </div>

        {/* Cloud Storage */}
        <div className="cosmic-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-blue-600 dark:text-sky-400" />
              <span>Firebase Storage</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
              5 GB / 1 GB day
            </span>
          </div>
          <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {formatBytesCompact(clientUsage.storageBytesUploadedMonth)}
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
              ({summary.cloudStoragePct}%)
            </span>
          </p>
          <div className="space-y-1 text-[11px] text-slate-600 dark:text-[#9CA3AF]">
            <div className="flex justify-between font-mono tabular-nums">
              <span>Uploads / Deletes Today</span>
              <span>{clientUsage.storageUploadsToday} / {clientUsage.storageDeletesToday}</span>
            </div>
            <p className="text-[11px] leading-relaxed pt-0.5">
              Heavy Media Vault retired in MVP — Storage only used for optional Admin Popup banners.
            </p>
          </div>
        </div>

        {/* Active Real-Time Listeners & Local Cache */}
        <div className="cosmic-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-500" />
              <span>Live Listeners &amp; Cache</span>
            </span>
            <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
              Cache ON
            </span>
          </div>
          <p className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {clientUsage.activeListenersCount} active
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
              · {clientUsage.snapshotDeliveriesToday} pushes
            </span>
          </p>
          <div className="space-y-1 text-[11px] text-slate-600 dark:text-[#9CA3AF]">
            <p className="font-mono truncate">
              Streams: {clientUsage.activeListenerCollections.slice(0, 4).join(', ') || 'None'}
            </p>
            <p className="text-[11px] leading-relaxed">
              IndexedDB Multi-Tab Persistence skips billing on unchanged local cache hits.
            </p>
          </div>
        </div>
      </div>

      {/* Collection-Wise Read / Write / Delete Breakdown */}
      <div className="cosmic-card rounded-2xl overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Collection-Wise Read / Write / Delete Ledger ({collectionRows.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#9CA3AF] mt-0.5">
              Har Firestore collection ka live read, write, delete aur document count breakdown (Client + Server REST combined).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'mvp', label: 'MVP Core' },
                  { id: 'active', label: 'Active Only' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCollectionFilter(tab.id)}
                  className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    collectionFilter === tab.id
                      ? 'bg-blue-600 text-white dark:bg-sky-500 dark:text-slate-950'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={collectionSearch}
                onChange={(e) => setCollectionSearch(e.target.value)}
                placeholder="Filter collection…"
                className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-sky-400"
              />
            </div>
          </div>
        </div>

        {collectionRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-[#9CA3AF]">
            No collections matched "{collectionSearch}". Clear the search or switch back to All.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                  <th className="py-3 px-4">Collection</th>
                  <th className="py-3 px-4">Purpose</th>
                  <th className="py-3 px-4 text-right">Loaded Docs</th>
                  <th className="py-3 px-4 text-right">Reads</th>
                  <th className="py-3 px-4 text-right">Writes</th>
                  <th className="py-3 px-4 text-right">Deletes</th>
                  <th className="py-3 px-4 min-w-[140px]">Activity Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06] text-xs">
                {collectionRows.map((row) => {
                  const sharePct = Math.round((row.totalOps / maxRowOps) * 100);
                  return (
                    <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/35">
                      <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {row.meta.label}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        <span>{row.meta.mvpRole}</span>
                        {row.meta.category === 'retired' && (
                          <span className="ml-2 text-[11px] text-amber-600 dark:text-amber-400">
                            · Archived
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {row.loadedDocs !== null ? row.loadedDocs.toLocaleString('en-IN') : 'Subcollection'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700 dark:text-sky-300">
                        {row.reads.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-300">
                        {row.writes.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.deletes.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-blue-600 dark:bg-sky-400"
                              style={{ width: `${row.totalOps > 0 ? Math.max(4, sharePct) : 0}%` }}
                            />
                          </div>
                          <span className="w-10 text-right font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {row.totalOps}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Interactive Spark Capacity Simulator & MVP Cost-Guard Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Capacity Simulator */}
        <div className="cosmic-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-600 dark:text-sky-400" />
                <span>Spark Free-Tier Capacity Simulator</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#9CA3AF] mt-0.5">
                Check karein ki aapka MVP kitne Daily Active Users tak 100% Free Tier me chalega.
              </p>
            </div>
            <span className="font-mono tabular-nums text-xs font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
              Safe ≤ {simulation.maxSafeDau.toLocaleString('en-IN')} DAU
            </span>
          </div>

          <div className="space-y-3 pt-1">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-700 dark:text-slate-200 font-medium">
                  Daily Active Users (DAU)
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {simDau.toLocaleString('en-IN')} users/day
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={2000}
                step={10}
                value={simDau}
                onChange={(e) => setSimDau(Number(e.target.value))}
                className="w-full accent-blue-600 dark:accent-sky-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-700 dark:text-slate-200 font-medium">
                  Avg Messages / User / Day
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {simMsgsPerUser} msgs
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={30}
                step={1}
                value={simMsgsPerUser}
                onChange={(e) => setSimMsgsPerUser(Number(e.target.value))}
                className="w-full accent-blue-600 dark:accent-sky-400 cursor-pointer"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-700 dark:text-slate-200 font-medium">
                  Session Heartbeat Writes / User / Day
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {simHeartbeatsPerUser} writes
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={15}
                step={1}
                value={simHeartbeatsPerUser}
                onChange={(e) => setSimHeartbeatsPerUser(Number(e.target.value))}
                className="w-full accent-blue-600 dark:accent-sky-400 cursor-pointer"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-white/[0.08] grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <p className="text-slate-500 dark:text-[#9CA3AF]">Projected Reads/Day</p>
              <p className={`font-mono tabular-nums font-bold mt-0.5 ${simulation.readPct >= 90 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
                {simulation.estDailyReads.toLocaleString('en-IN')} ({simulation.readPct}%)
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#9CA3AF]">Projected Writes/Day</p>
              <p className={`font-mono tabular-nums font-bold mt-0.5 ${simulation.writePct >= 90 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
                {simulation.estDailyWrites.toLocaleString('en-IN')} ({simulation.writePct}%)
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#9CA3AF]">Bottleneck</p>
              <p className="font-mono font-semibold text-amber-700 dark:text-amber-300 mt-0.5">
                {simulation.bottleneck}
              </p>
            </div>
          </div>
        </div>

        {/* MVP Free-Tier Guardrails & Active Architecture */}
        <div className="cosmic-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>MVP Free-Tier Optimization Audit</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#9CA3AF] mt-0.5">
                Active guardrails keeping Firebase Spark cost at ₹0/month.
              </p>
            </div>
            <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              ₹0 / mo Spark
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-white/[0.06] text-xs">
            {[
              {
                icon: Database,
                title: 'IndexedDB Persistent Multi-Tab Cache',
                detail: 'Repeat profile, config, and chat loads serve from browser cache (0 Firestore reads billed).',
                state: 'Active',
              },
              {
                icon: Server,
                title: 'Server Quota & Ledger Disk Cache',
                detail: 'Backend subscription & Razorpay ledgers avoid extra Firestore polling per request.',
                state: 'Active',
              },
              {
                icon: CheckCircle2,
                title: 'Heavy Non-MVP Modules Retired',
                detail: '58-App Hub, Call Secretary & Media Vault uploads removed — cuts storage & write load.',
                state: 'Optimized',
              },
              {
                icon: KeyRound,
                title: 'Google Sign-In Priority Over SMS OTP',
                detail: 'Google Auth includes 50,000 MAU free; Phone SMS OTP is strictly capped at 10/day on Spark.',
                state: 'Advisory',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{item.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-0.5 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                    {item.state}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
