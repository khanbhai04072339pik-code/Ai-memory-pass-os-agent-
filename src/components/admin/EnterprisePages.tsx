import React from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Coins,
  Cpu,
  Download,
  Loader2,
  Lock,
  MonitorSmartphone,
  Power,
  Radio,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { getTodayIstDateKey } from '../../lib/firestoreService';
import type {
  AdminRoleEntry,
  AdminRoleType,
  AiBehaviorSettingsConfig,
  AiTonePreset,
  FeatureKillSwitchConfig,
  GlobalKillSwitchConfig,
  RazorpayOrderRecord,
  ScamReportEntry,
  SystemHealthReport,
  UserProfile,
  UserSessionEntry,
  WalletTransactionEntry,
} from '../../types';

function formatDateTime(ms: number): string {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

/* ============================================================================
 * 1. AI USAGE & COST ANALYTICS (TOKEN LEADERBOARD) PAGE
 * ========================================================================== */
interface TokenLeaderboardPageProps {
  users: UserProfile[];
  totalTokens: number;
  totalCostInr: number;
  healthReport?: SystemHealthReport | null;
  onExportCsv: () => void;
  onSelectForWallet: (uid: string) => void;
}

export const TokenLeaderboardPage: React.FC<TokenLeaderboardPageProps> = ({
  users = [],
  totalTokens = 0,
  totalCostInr = 0,
  healthReport,
  onExportCsv,
  onSelectForWallet,
}) => {
  const safeUsers = Array.isArray(users) ? users : [];
  const todayIst = getTodayIstDateKey();
  const getUserTodayTokens = (u: UserProfile) =>
    u?.dailyTokenDate === todayIst ? Number(u.dailyTokensUsed ?? 0) : 0;

  const totalTodayTokens = safeUsers.reduce((s, u) => s + getUserTodayTokens(u), 0);
  const activeTodaySorted = [...safeUsers]
    .filter((u) => getUserTodayTokens(u) > 0)
    .sort((a, b) => getUserTodayTokens(b) - getUserTodayTokens(a));
  const todayTop = activeTodaySorted[0] || null;
  const todayLowestActive =
    activeTodaySorted.length > 0
      ? activeTodaySorted[activeTodaySorted.length - 1]
      : null;

  const kv = healthReport?.keyVaultSummary;
  const kvSlots = Array.isArray(kv?.slots) ? kv.slots : [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Total Platform Tokens</span>
            <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {totalTokens.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            All-time prompt + completion usage
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Today IST ({todayIst})</span>
            <Activity className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-sky-700 dark:text-sky-400">
            {totalTodayTokens.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 truncate">
            {todayTop
              ? `Max: ${todayTop.email || todayTop.name} (${getUserTodayTokens(todayTop).toLocaleString('en-IN')})`
              : 'No token spend recorded today'}
          </p>
          {todayLowestActive && todayLowestActive.uid !== todayTop?.uid && (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Min active: {todayLowestActive.email || todayLowestActive.name} (
              {getUserTodayTokens(todayLowestActive).toLocaleString('en-IN')})
            </p>
          )}
        </div>

        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Estimated AI Spend (INR)</span>
            <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
            ₹{totalCostInr.toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Weighted by user plan model routing
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none flex flex-col justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              All-Time Top Consumer
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white truncate">
              {safeUsers[0] ? safeUsers[0].email || safeUsers[0].phone || safeUsers[0].name : 'No usage yet'}
            </p>
          </div>
          <button
            type="button"
            onClick={onExportCsv}
            className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Download Usage CSV</span>
          </button>
        </div>
      </div>

      {/* Real Backend API Requests & Error Summary + Model Routing */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>Gemini Key Runtime Counters</span>
            </h3>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {kv ? `${kv.healthy ?? 0}/${kv.totalSlots ?? 0} Healthy Slots` : 'Syncing server metrics…'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3 pt-1">
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">API Requests</p>
              <p className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-white">
                {kv ? Number(kv.totalRequests ?? 0).toLocaleString('en-IN') : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">API Errors</p>
              <p className="font-mono tabular-nums text-lg font-bold text-rose-700 dark:text-rose-400">
                {kv ? Number(kv.totalErrors ?? 0).toLocaleString('en-IN') : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Active Key</p>
              <p className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 truncate mt-1">
                {kvSlots.find((s) => s?.isActive)?.label || 'Env / Unset'}
              </p>
            </div>
          </div>
        </div>

        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Plan-Based Model Routing Distribution
          </h3>
          <div className="grid grid-cols-3 gap-3 pt-1 text-xs">
            <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Free Tier</p>
              <p className="font-mono font-semibold text-slate-900 dark:text-white">
                {safeUsers.filter((u) => u?.activePlan === 'free').length} users
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Flash Lite</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-2.5">
              <p className="text-[11px] text-amber-700 dark:text-amber-300">Pro Tier</p>
              <p className="font-mono font-semibold text-slate-900 dark:text-white">
                {safeUsers.filter((u) => u?.activePlan === 'pro').length} users
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Gemini Flash</p>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-2.5">
              <p className="text-[11px] text-amber-600 dark:text-amber-400">Ultra Pro</p>
              <p className="font-mono font-semibold text-slate-900 dark:text-white">
                {safeUsers.filter((u) => u?.activePlan === 'ultra').length} users
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">XHigh / Pro</p>
            </div>
          </div>
        </div>
      </div>

      <div className="cosmic-card rounded-2xl overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80">
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
            AI Usage &amp; Cost Leaderboard (Highest to Lowest)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Ranked descending by total Gemini API tokens consumed per user account, with Today (IST) breakdown.
          </p>
        </div>

        {safeUsers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No registered users yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                  <th className="py-3 px-4">Rank</th>
                  <th className="py-3 px-4">User Email / Name</th>
                  <th className="py-3 px-4">Tier</th>
                  <th className="py-3 px-4">Today (IST)</th>
                  <th className="py-3 px-4">Prompt / Output</th>
                  <th className="py-3 px-4">Total Tokens</th>
                  <th className="py-3 px-4">Est. Cost</th>
                  <th className="py-3 px-4 text-right">Wallet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                {safeUsers.map((u, idx) => (
                  <tr
                    key={u.uid}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-middle"
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-700 dark:text-slate-200">
                      #{idx + 1}
                    </td>
                    <td className="py-3.5 px-4 min-w-[200px]">
                      <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[240px]">
                        {u.email || u.phone || u.uid}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[240px]">
                        {u.name}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 uppercase font-semibold text-amber-700 dark:text-amber-400">
                      {u.activePlan}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400 whitespace-nowrap">
                      {getUserTodayTokens(u).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {(u.totalPromptTokens ?? 0).toLocaleString('en-IN')} /{' '}
                      {(u.totalCompletionTokens ?? 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {(u.totalTokensUsed ?? 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      ₹{Number(u.estimatedTokenCostInr ?? 0).toFixed(2)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectForWallet(u.uid)}
                        className="min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-900 dark:text-white cursor-pointer"
                      >
                        Manage Wallet
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. QUOTA & CREDITS MANAGEMENT (WALLET) PAGE
 * ========================================================================== */
interface WalletCreditsPageProps {
  users: UserProfile[];
  walletTxs: WalletTransactionEntry[];
  targetUid: string;
  setTargetUid: (uid: string) => void;
  txType: 'credit' | 'debit';
  setTxType: (t: 'credit' | 'debit') => void;
  msgDelta: string;
  setMsgDelta: (v: string) => void;
  tokenDelta: string;
  setTokenDelta: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
  isSaving: boolean;
  isReadOnly?: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

export const WalletCreditsPage: React.FC<WalletCreditsPageProps> = ({
  users = [],
  walletTxs = [],
  targetUid,
  setTargetUid,
  txType,
  setTxType,
  msgDelta,
  setMsgDelta,
  tokenDelta,
  setTokenDelta,
  reason,
  setReason,
  isSaving,
  isReadOnly = false,
  onSubmit,
}) => {
  const safeUsers = Array.isArray(users) ? users : [];
  const safeWalletTxs = Array.isArray(walletTxs) ? walletTxs : [];
  const selectedUser = safeUsers.find((u) => u.uid === targetUid);
  const remainingBonus = selectedUser
    ? Math.max(
        0,
        (selectedUser.walletMessageCredits ?? 0) - (selectedUser.walletMessagesConsumed ?? 0)
      )
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 cosmic-card rounded-2xl p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-700/80 pb-4">
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <span>Direct User Wallet Credit / Debit</span>
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Award or deduct bonus message credits and token allowances. Bonus message credits automatically bypass rate-limit caps.
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Select Registered User
            <select
              value={targetUid}
              onChange={(e) => setTargetUid(e.target.value)}
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            >
              <option value="">-- Choose a user --</option>
              {safeUsers.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {(u.email || u.phone || u.name || u.uid) +
                    ` (${(u.activePlan || 'free').toUpperCase()} · +${Math.max(
                      0,
                      (u.walletMessageCredits ?? 0) - (u.walletMessagesConsumed ?? 0)
                    )} msgs)`}
                </option>
              ))}
            </select>
          </label>

          {selectedUser && (
            <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3.5 text-xs space-y-1">
              <p className="font-semibold text-slate-900 dark:text-white">
                {selectedUser.email || selectedUser.phone || selectedUser.name}
              </p>
              <p className="font-mono text-slate-700 dark:text-slate-300">
                Available Bonus Messages: <strong>{remainingBonus}</strong> · Token Bonus:{' '}
                <strong>{(selectedUser.walletTokenBonus ?? 0).toLocaleString('en-IN')}</strong>
              </p>
            </div>
          )}

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
              Transaction Type
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setTxType('credit')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                  txType === 'credit'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                + Credit Bonus
              </button>
              <button
                type="button"
                onClick={() => setTxType('debit')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                  txType === 'debit'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                - Debit Balance
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Message Credits
              <input
                type="number"
                min={0}
                max={100000}
                value={msgDelta}
                onChange={(e) => setMsgDelta(e.target.value)}
                className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Token Bonus
              <input
                type="number"
                min={0}
                max={50000000}
                step={1000}
                value={tokenDelta}
                onChange={(e) => setTokenDelta(e.target.value)}
                className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 font-mono text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Audit Reason
            <input
              type="text"
              maxLength={240}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Referral reward / Downtime compensation"
              className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </label>

          <button
            type="submit"
            disabled={isSaving || !targetUid || isReadOnly}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
            <span>
              {isReadOnly
                ? 'Read-Only Mode (Disabled)'
                : txType === 'credit'
                  ? 'Apply Wallet Credit'
                  : 'Apply Wallet Debit'}
            </span>
          </button>
        </form>
      </div>

      <div className="lg:col-span-7 cosmic-card rounded-2xl overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Wallet Transaction Ledger ({safeWalletTxs.length})
          </h3>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Immutable credit &amp; debit history recorded by admins.
          </p>
        </div>

        {safeWalletTxs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No wallet adjustments recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Delta</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                {safeWalletTxs.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white max-w-[180px] truncate">
                      {tx.targetEmail}
                    </td>
                    <td
                      className={`py-3 px-4 uppercase font-semibold ${
                        tx.type === 'credit'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {tx.type}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {tx.type === 'credit' ? '+' : '-'}
                      {tx.messageCreditsDelta} msgs · {tx.type === 'credit' ? '+' : '-'}
                      {tx.tokenBonusDelta.toLocaleString('en-IN')} tok
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 min-w-[160px]">
                      {tx.reason}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatDateTime(tx.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. FEATURE KILL-SWITCH PAGE
 * ========================================================================== */
export type FeatureKillSwitchBooleanKey =
  | 'liveVoiceMode'
  | 'appAutomation58'
  | 'callSecretary'
  | 'voiceAlarms'
  | 'codeVault'
  | 'mediaVault'
  | 'autoHisab';

interface KillSwitchPageProps {
  killSwitch: FeatureKillSwitchConfig;
  onToggle: (key: FeatureKillSwitchBooleanKey, reason?: string) => void | Promise<void>;
  globalKillSwitch?: GlobalKillSwitchConfig;
  isPrimarySuperAdmin?: boolean;
  isReadOnly?: boolean;
  isSavingGlobalKillSwitch?: boolean;
  onSaveGlobalKillSwitch?: (next: {
    appShutdown: boolean;
    shutdownTitle: string;
    shutdownMessage: string;
  }) => Promise<void>;
}

const CRITICAL_KILL_SWITCH_KEYS = new Set<FeatureKillSwitchBooleanKey>([
  'liveVoiceMode',
  'appAutomation58',
  'autoHisab',
]);

const MVP_KILL_SWITCH_ITEMS: Array<{
  key: FeatureKillSwitchBooleanKey;
  title: string;
  desc: string;
  critical?: boolean;
}> = [
  {
    key: 'liveVoiceMode',
    title: 'Live Voice Orb Assistant',
    desc: 'Controls the real-time voice visualizer & speech loop in Chat.',
    critical: true,
  },
  {
    key: 'autoHisab',
    title: 'Auto Hisab & Notes Memory',
    desc: 'Controls automatic expense/income bookkeeping & smart notes capture.',
    critical: true,
  },
  {
    key: 'voiceAlarms',
    title: 'Proactive Voice Alarms',
    desc: 'Controls scheduled spoken reminder alarms across devices.',
  },
  {
    key: 'codeVault',
    title: 'Code Vault Storage',
    desc: 'Controls saving & viewing generated code snippets in the side drawer.',
  },
];

const LEGACY_KILL_SWITCH_ITEMS: Array<{
  key: FeatureKillSwitchBooleanKey;
  title: string;
  desc: string;
  critical?: boolean;
}> = [
  {
    key: 'appAutomation58',
    title: '58-App OS Bridge (Retired in MVP)',
    desc: 'Legacy compatibility flag kept off or dormant for backward-compatible schema sync.',
  },
  {
    key: 'callSecretary',
    title: 'AI Call Secretary (Retired in MVP)',
    desc: 'Legacy compatibility flag for retired call-screening routes.',
  },
  {
    key: 'mediaVault',
    title: 'Encrypted Media Vault (Retired in MVP)',
    desc: 'Legacy compatibility flag for retired standalone media vault uploads.',
  },
];

const KILL_SWITCH_ITEMS = [...MVP_KILL_SWITCH_ITEMS, ...LEGACY_KILL_SWITCH_ITEMS];

export const FeatureKillSwitchPage: React.FC<KillSwitchPageProps> = ({
  killSwitch,
  onToggle,
  globalKillSwitch,
  isPrimarySuperAdmin = false,
  isReadOnly = false,
  isSavingGlobalKillSwitch = false,
  onSaveGlobalKillSwitch,
}) => {
  const isAppShutdown = Boolean(globalKillSwitch?.appShutdown);
  const [titleInput, setTitleInput] = React.useState(
    globalKillSwitch?.shutdownTitle || 'App Temporarily Paused'
  );
  const [messageInput, setMessageInput] = React.useState(
    globalKillSwitch?.shutdownMessage ||
      'AI Memory Pass is temporarily paused for maintenance by the Founder. Access will resume shortly.'
  );
  const [confirmShutdownOpen, setConfirmShutdownOpen] = React.useState(false);
  const [reasonInput, setReasonInput] = React.useState('');
  const [confirmDisableTarget, setConfirmDisableTarget] = React.useState<{
    key: FeatureKillSwitchBooleanKey;
    title: string;
  } | null>(null);
  const [confirmReasonInput, setConfirmReasonInput] = React.useState('');

  React.useEffect(() => {
    if (globalKillSwitch) {
      setTitleInput(globalKillSwitch.shutdownTitle || 'App Temporarily Paused');
      setMessageInput(
        globalKillSwitch.shutdownMessage ||
          'AI Memory Pass is temporarily paused for maintenance by the Founder. Access will resume shortly.'
      );
      if (globalKillSwitch.appShutdown) {
        setConfirmShutdownOpen(false);
      }
    }
  }, [
    globalKillSwitch?.appShutdown,
    globalKillSwitch?.shutdownTitle,
    globalKillSwitch?.shutdownMessage,
  ]);

  const handleGlobalAction = async (nextShutdown: boolean) => {
    if (!onSaveGlobalKillSwitch || !isPrimarySuperAdmin) return;
    await onSaveGlobalKillSwitch({
      appShutdown: nextShutdown,
      shutdownTitle: titleInput.trim() || 'App Temporarily Paused',
      shutdownMessage:
        messageInput.trim() ||
        'AI Memory Pass is temporarily paused for maintenance by the Founder. Access will resume shortly.',
    });
    setConfirmShutdownOpen(false);
  };

  const handleFeatureClick = (item: (typeof KILL_SWITCH_ITEMS)[number], currentlyEnabled: boolean) => {
    if (isReadOnly) return;
    if (currentlyEnabled && CRITICAL_KILL_SWITCH_KEYS.has(item.key)) {
      setConfirmReasonInput(reasonInput.trim() || `Maintenance pause on ${item.title}`);
      setConfirmDisableTarget({ key: item.key, title: item.title });
      return;
    }
    void onToggle(item.key, reasonInput.trim() || undefined);
  };

  return (
    <div className="space-y-6">
      {/* Founder-Only Global Emergency App Kill-Switch */}
      <div
        className={`rounded-2xl border p-5 sm:p-6 shadow-xs dark:shadow-none transition-colors ${
          isAppShutdown
            ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700/80'
            : 'bg-white dark:bg-[#131A26] border-slate-200 dark:border-slate-700/80'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert
                  className={`w-5 h-5 shrink-0 ${
                    isAppShutdown
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-blue-600 dark:text-sky-400'
                  }`}
                />
                <span>Global Emergency App Kill-Switch (Founder Only)</span>
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-mono font-semibold ${
                  isAppShutdown
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isAppShutdown ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
                  }`}
                />
                {isAppShutdown ? 'Emergency Shutdown Active' : 'App Online'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Immediately lock out all regular users, delegated sub-admins, new logins, and backend API routes across web and Android APK. Only the Primary Founder Super Admin retains full access to restore the app.
            </p>
          </div>

          {isPrimarySuperAdmin && onSaveGlobalKillSwitch && (
            <div className="shrink-0">
              {isAppShutdown ? (
                <button
                  type="button"
                  disabled={isSavingGlobalKillSwitch}
                  onClick={() => void handleGlobalAction(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isSavingGlobalKillSwitch ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Power className="w-4 h-4" />
                  )}
                  <span>Restore App Online Now</span>
                </button>
              ) : confirmShutdownOpen ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingGlobalKillSwitch}
                    onClick={() => void handleGlobalAction(true)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isSavingGlobalKillSwitch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Power className="w-3.5 h-3.5" />
                    )}
                    <span>Confirm Full Shutdown</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSavingGlobalKillSwitch}
                    onClick={() => setConfirmShutdownOpen(false)}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isSavingGlobalKillSwitch}
                  onClick={() => setConfirmShutdownOpen(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Power className="w-4 h-4" />
                  <span>Emergency Shutdown App</span>
                </button>
              )}
            </div>
          )}
        </div>

        {!isPrimarySuperAdmin ? (
          <div className="mt-4 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700/80 p-3.5 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Founder-Only Control: Delegated admins can view status, while only the Primary Founder Super Admin can trigger or lift a full-app emergency shutdown.
            </span>
          </div>
        ) : (
          <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-700/80 grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
            <label className="md:col-span-4 block text-xs font-medium text-slate-700 dark:text-slate-200">
              Maintenance Headline
              <input
                type="text"
                maxLength={120}
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="App Temporarily Paused"
                className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </label>
            <label className="md:col-span-6 block text-xs font-medium text-slate-700 dark:text-slate-200">
              User-Facing Maintenance Notice
              <input
                type="text"
                maxLength={400}
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder="AI Memory Pass is temporarily paused for maintenance..."
                className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </label>
            <div className="md:col-span-2 flex justify-end">
              <button
                type="button"
                disabled={isSavingGlobalKillSwitch || !onSaveGlobalKillSwitch}
                onClick={() => void handleGlobalAction(isAppShutdown)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Notice</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Feature Kill-Switch Audit Context & Reason Note */}
      <div className="cosmic-card rounded-2xl p-5 sm:p-6 shadow-xs dark:shadow-none space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
              Remote App Feature Kill-Switch
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Instantly pause or enable any core platform capability globally for all regular users in real time. Critical capabilities require confirmation before pausing.
            </p>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
            Last changed: {formatDateTime(killSwitch.updatedAt)}
            {killSwitch.updatedBy ? ` · ${killSwitch.updatedBy}` : ''}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <label className="md:col-span-7 block text-xs font-medium text-slate-700 dark:text-slate-200">
            Change Reason Note (Saved to Audit Log)
            <input
              type="text"
              disabled={isReadOnly}
              maxLength={240}
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="e.g., Temporary voice loop maintenance or safety audit"
              className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
            />
          </label>
          <div className="md:col-span-5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
              Last Logged Reason
            </span>
            <span className="text-slate-800 dark:text-slate-200 break-words">
              {killSwitch.lastActionReason || 'No change reason recorded yet'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {MVP_KILL_SWITCH_ITEMS.map((item) => {
          const enabled = killSwitch[item.key] !== false;
          return (
            <div
              key={item.key}
              className="cosmic-card rounded-2xl p-5 flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </p>
                  {item.critical && (
                    <span className="text-[11px] font-mono uppercase text-amber-700 dark:text-amber-300">
                      · Core
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.desc}
                </p>
                <p
                  className={`mt-2 inline-flex items-center gap-1.5 text-xs font-semibold ${
                    enabled
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      enabled ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                  {enabled ? 'Active for All Users' : 'Paused Globally'}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                disabled={isReadOnly}
                onClick={() => handleFeatureClick(item, enabled)}
                className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  enabled
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-rose-600 hover:bg-rose-700 text-white'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>{enabled ? 'ON' : 'PAUSED'}</span>
              </button>
            </div>
          );
        })}
      </div>

      <details className="cosmic-card rounded-2xl p-4 sm:p-5">
        <summary className="cursor-pointer select-none text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
          <span>Legacy Module Compatibility Flags ({LEGACY_KILL_SWITCH_ITEMS.length} Retired in MVP)</span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Click to expand
          </span>
        </summary>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
          {LEGACY_KILL_SWITCH_ITEMS.map((item) => {
            const enabled = killSwitch[item.key] !== false;
            return (
              <div
                key={item.key}
                className="rounded-xl bg-slate-50/90 dark:bg-[#0B1018]/90 border border-slate-200 dark:border-slate-700/80 p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    {item.desc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  disabled={isReadOnly}
                  onClick={() => handleFeatureClick(item, enabled)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-[11px] font-semibold shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                    enabled
                      ? 'bg-slate-700 hover:bg-slate-800 text-white'
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                >
                  {enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            );
          })}
        </div>
      </details>

      {/* Confirmation Modal for Pausing Critical Feature Kill-Switches */}
      {confirmDisableTarget && (
        <div
          onClick={() => setConfirmDisableTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Confirm Pausing Critical Feature
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Pausing <strong>{confirmDisableTarget.title}</strong> immediately disables this capability for all live users across web &amp; Android APK.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDisableTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              Audit Reason
              <input
                type="text"
                maxLength={240}
                value={confirmReasonInput}
                onChange={(e) => setConfirmReasonInput(e.target.value)}
                placeholder="Reason for pausing this critical module"
                className="mt-1.5 w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDisableTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDisableTarget;
                  const r = confirmReasonInput.trim();
                  setConfirmDisableTarget(null);
                  setReasonInput(r);
                  void onToggle(target.key, r || undefined);
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Pause Globally
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 4. AI BEHAVIOR & TONE OVERRIDE PAGE
 * ========================================================================== */
interface AiBehaviorPageProps {
  aiBehavior: AiBehaviorSettingsConfig;
  tonePreset: AiTonePreset;
  setTonePreset: (t: AiTonePreset) => void;
  responseLength: 'concise' | 'balanced' | 'detailed';
  setResponseLength: (l: 'concise' | 'balanced' | 'detailed') => void;
  enforceLanguage: 'auto' | 'en-IN' | 'hi-IN' | 'hinglish';
  setEnforceLanguage: (l: 'auto' | 'en-IN' | 'hi-IN' | 'hinglish') => void;
  systemPrompt: string;
  setSystemPrompt: (s: string) => void;
  hindiVoiceEnabled: boolean;
  setHindiVoiceEnabled: (v: boolean) => void;
  statusAnnouncementsEnabled: boolean;
  setStatusAnnouncementsEnabled: (v: boolean) => void;
  customErrorMessage: string;
  setCustomErrorMessage: (s: string) => void;
  isSaving: boolean;
  isReadOnly?: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

export const AiBehaviorPage: React.FC<AiBehaviorPageProps> = ({
  aiBehavior,
  tonePreset,
  setTonePreset,
  responseLength,
  setResponseLength,
  enforceLanguage,
  setEnforceLanguage,
  systemPrompt,
  setSystemPrompt,
  hindiVoiceEnabled,
  setHindiVoiceEnabled,
  statusAnnouncementsEnabled,
  setStatusAnnouncementsEnabled,
  customErrorMessage,
  setCustomErrorMessage,
  isSaving,
  isReadOnly = false,
  onSubmit,
}) => {
  return (
    <div className="max-w-3xl cosmic-card rounded-2xl p-6 sm:p-7 shadow-xs dark:shadow-none space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-700/80 pb-4">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Bot className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          <span>AI Response Behavior, Voice Status &amp; Error Fallbacks</span>
        </h2>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Inject global personality, language rules, Hindi voice feedback toggles, and fallback error messaging directly into the backend agent.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Tone Preset
            <select
              disabled={isReadOnly}
              value={tonePreset}
              onChange={(e) => setTonePreset(e.target.value as AiTonePreset)}
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
            >
              <option value="balanced">Balanced Assistant</option>
              <option value="hinglish_friendly">Friendly Hinglish</option>
              <option value="executive_concise">Executive Concise</option>
              <option value="technical_expert">Technical Expert</option>
              <option value="formal_polite">Formal &amp; Polite</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Response Length
            <select
              disabled={isReadOnly}
              value={responseLength}
              onChange={(e) =>
                setResponseLength(e.target.value as 'concise' | 'balanced' | 'detailed')
              }
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
            >
              <option value="concise">Short &amp; Crisp</option>
              <option value="balanced">Balanced</option>
              <option value="detailed">Detailed Explanations</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Language Override
            <select
              disabled={isReadOnly}
              value={enforceLanguage}
              onChange={(e) =>
                setEnforceLanguage(
                  e.target.value as 'auto' | 'en-IN' | 'hi-IN' | 'hinglish'
                )
              }
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 disabled:opacity-60"
            >
              <option value="auto">Auto (User Preference)</option>
              <option value="hinglish">Force Hinglish</option>
              <option value="hi-IN">Force Hindi (hi-IN)</option>
              <option value="en-IN">Force English (en-IN)</option>
            </select>
          </label>
        </div>

        {/* Voice Feedback & Action Announcement Switches */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Hindi Live Voice Status</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                Allow spoken Hindi voice status updates during Live Voice &amp; Hinglish chat.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hindiVoiceEnabled}
              disabled={isReadOnly}
              onClick={() => setHindiVoiceEnabled(!hindiVoiceEnabled)}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                hindiVoiceEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  hindiVoiceEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Agent Action Announcements
              </p>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                Require explicit step progress and honest failure reasons from agent.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={statusAnnouncementsEnabled}
              disabled={isReadOnly}
              onClick={() => setStatusAnnouncementsEnabled(!statusAnnouncementsEnabled)}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                statusAnnouncementsEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  statusAnnouncementsEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
          Global System Prompt Override (Max 2,000 chars)
          <textarea
            rows={5}
            disabled={isReadOnly}
            maxLength={2000}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="Example: Always greet users respectfully, prioritize Indian UPI Auto-Hisab, Notes Vault & Voice Alarms context, and keep mobile answers scannable."
            className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 disabled:opacity-60"
          />
        </label>

        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
          Custom User-Facing Fallback Error Message (Max 300 chars)
          <input
            type="text"
            disabled={isReadOnly}
            maxLength={300}
            value={customErrorMessage}
            onChange={(e) => setCustomErrorMessage(e.target.value)}
            placeholder="Optional custom apology message if upstream Gemini keys are temporarily rate-limited"
            className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500 disabled:opacity-60"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
            Last synced: {formatDateTime(aiBehavior.updatedAt)}
          </p>
          <button
            type="submit"
            disabled={isSaving || isReadOnly}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isReadOnly ? 'Read-Only Mode' : 'Publish AI Behavior'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

/* ============================================================================
 * 5. MULTI-ADMIN ROLES PAGE (FOUNDER ONLY)
 * ========================================================================== */
interface AdminRolesPageProps {
  isPrimarySuperAdmin: boolean;
  primaryEmail: string;
  roles: AdminRoleEntry[];
  emailInput: string;
  setEmailInput: (v: string) => void;
  roleInput: AdminRoleType;
  setRoleInput: (r: AdminRoleType) => void;
  labelInput: string;
  setLabelInput: (v: string) => void;
  isSaving: boolean;
  onSaveRole: (e: React.FormEvent) => void;
  onDeleteRole: (role: AdminRoleEntry) => void;
}

export const AdminRolesPage: React.FC<AdminRolesPageProps> = ({
  isPrimarySuperAdmin,
  primaryEmail,
  roles = [],
  emailInput,
  setEmailInput,
  roleInput,
  setRoleInput,
  labelInput,
  setLabelInput,
  isSaving,
  onSaveRole,
  onDeleteRole,
}) => {
  const safeRoles = Array.isArray(roles) ? roles : [];
  if (!isPrimarySuperAdmin) {
    return (
      <div className="max-w-xl cosmic-card rounded-2xl p-6 flex items-start gap-3">
        <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Founder-Only Section
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Only the primary owner ({primaryEmail}) can delegate or revoke admin roles.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 cosmic-card rounded-2xl p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-700/80 pb-4">
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <UserCog className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <span>Delegate Admin Role</span>
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Grant scoped RBAC access (`super_admin`, `admin`, `support_admin`, `finance_admin`, or `readonly_admin`) to trusted team Gmail accounts.
          </p>
        </div>

        <form onSubmit={onSaveRole} className="space-y-4">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Team Member Gmail Address
            <input
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="teammate@gmail.com"
              className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </label>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Permission Scope
            <select
              value={roleInput}
              onChange={(e) => setRoleInput(e.target.value as AdminRoleType)}
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            >
              <option value="admin">Admin (Operations, Users, Quotas, Switches, Broadcasts)</option>
              <option value="support_admin">Support Admin (Users, Quotas, Sessions, Scams, Broadcasts)</option>
              <option value="finance_admin">Finance Admin (Razorpay Ledger, Refunds, Pricing, Promos)</option>
              <option value="readonly_admin">Read-Only Admin (View Analytics, Logs &amp; Health Only)</option>
              <option value="super_admin">Super Admin (All Controls Except Founder Lock)</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Role Label (Optional)
            <input
              type="text"
              maxLength={80}
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="Billing Desk / Support Lead"
              className="mt-1.5 w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />
          </label>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
            <span>Assign Admin Role</span>
          </button>
        </form>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2 text-[11px] text-slate-600 dark:text-slate-300">
          <p className="font-semibold text-slate-800 dark:text-slate-100">RBAC Enforcement Matrix</p>
          <p><strong>Super Admin:</strong> Full controls + delegated permissions; Founder Lock stays irrevocable.</p>
          <p><strong>Admin:</strong> Users, quotas, feature kill-switches, AI tone, sessions &amp; announcements.</p>
          <p><strong>Support Admin:</strong> Users, quotas, sessions, security telemetry &amp; announcements.</p>
          <p><strong>Finance Admin:</strong> Razorpay verified ledger, refunds, pricing plans, promos &amp; user wallet credits.</p>
          <p><strong>Read-Only Admin:</strong> View Overview, Reports, Audit Logs &amp; System Health; zero mutations allowed.</p>
        </div>
      </div>

      <div className="lg:col-span-7 cosmic-card rounded-2xl overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Delegated Admin Accounts ({safeRoles.length + 1})
          </h3>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Primary Owner ({primaryEmail}) is permanently locked as Irrevocable Super Admin.
          </p>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
          <div className="px-5 py-4 flex items-center justify-between gap-4 bg-amber-50/70 dark:bg-amber-950/20">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {primaryEmail}
              </p>
              <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300 font-medium">
                Founder Super Admin · Irrevocable Root Lock
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>

          {safeRoles.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-300">
              No delegated sub-admins added yet.
            </div>
          ) : (
            safeRoles.map((r) => (
              <div key={r.id} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {r.email}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="uppercase font-semibold text-amber-700 dark:text-amber-400">
                      {(r.role || 'support_admin').replace('_', ' ')}
                    </span>
                    {r.label ? ` · ${r.label}` : ''} · Added {formatDateTime(r.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteRole(r)}
                  aria-label={`Revoke ${r.email}`}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Revoke</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 6. LIVE USER SESSIONS & DEVICE INSPECTOR PAGE
 * ========================================================================== */
interface LiveSessionsPageProps {
  sessions: UserSessionEntry[];
  metrics: {
    onlineCount: number;
    androidCount: number;
    mobileWebCount: number;
    desktopCount: number;
  };
  search: string;
  setSearch: (v: string) => void;
  isReadOnly?: boolean;
  canTerminate?: boolean;
  terminatingUid?: string | null;
  onTerminateSession?: (session: UserSessionEntry) => Promise<void>;
}

export const LiveSessionsPage: React.FC<LiveSessionsPageProps> = ({
  sessions = [],
  metrics,
  search,
  setSearch,
  isReadOnly = false,
  canTerminate = false,
  terminatingUid = null,
  onTerminateSession,
}) => {
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  const safeMetrics = {
    onlineCount: metrics?.onlineCount ?? 0,
    androidCount: metrics?.androidCount ?? 0,
    mobileWebCount: metrics?.mobileWebCount ?? 0,
    desktopCount: metrics?.desktopCount ?? 0,
  };
  const now = Date.now();
  const [confirmTarget, setConfirmTarget] = React.useState<UserSessionEntry | null>(null);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Online (Last 5m)</span>
            <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
            {safeMetrics.onlineCount}
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Android APK</span>
            <Smartphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {safeMetrics.androidCount}
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Mobile Web</span>
            <MonitorSmartphone className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {safeMetrics.mobileWebCount}
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Desktop Web</span>
            <MonitorSmartphone className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {safeMetrics.desktopCount}
          </p>
        </div>
      </div>

      <div className="cosmic-card rounded-2xl overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
              Live User Sessions &amp; Device Inspector ({safeSessions.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Real-time client heartbeats showing device type, OS platform, server-observed IP, session start, and authorized termination control.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, IP, device…"
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        {safeSessions.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No active session heartbeats recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0F1520]">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Device &amp; Platform</th>
                  <th className="py-3 px-4">IP Address</th>
                  <th className="py-3 px-4">Started / Last Active</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Session Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                {safeSessions.map((s) => {
                  const isTerminated = s.status === 'terminated';
                  const isOnline = !isTerminated && now - s.lastActiveAt < 5 * 60 * 1000;
                  const isBusy = terminatingUid === s.uid;
                  return (
                    <tr key={s.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-middle">
                      <td className="py-3.5 px-4 min-w-[180px]">
                        <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[220px]">
                          {s.email || s.userName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 uppercase">
                          {s.activePlan} · {s.currentAction}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-slate-900 dark:text-white">
                          {s.deviceType}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[180px]">
                          {s.platform}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {s.ipAddress}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div>Start: {s.startedAt ? formatDateTime(s.startedAt) : '—'}</div>
                        <div>Seen: {formatDateTime(s.lastActiveAt)}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${
                            isTerminated
                              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
                              : isOnline
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                                : 'bg-slate-500/12 text-slate-600 dark:text-slate-300 border-slate-500/25'
                          }`}
                        >
                          {isTerminated ? 'Terminated' : isOnline ? 'Active' : 'Idle'}
                        </span>
                        {isTerminated && s.terminatedBy && (
                          <p className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                            By {s.terminatedBy}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {onTerminateSession && (
                          <button
                            type="button"
                            disabled={isReadOnly || !canTerminate || isTerminated || isBusy}
                            onClick={() => setConfirmTarget(s)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-xs font-semibold text-rose-700 dark:text-rose-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserX className="w-3.5 h-3.5" />
                            )}
                            <span>{isTerminated ? 'Terminated' : 'Terminate Session'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirm Terminate Session Modal */}
      {confirmTarget && onTerminateSession && (
        <div
          onClick={() => setConfirmTarget(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Terminate User Session?
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Force sign-out and invalidate active tokens for{' '}
                  <strong>{confirmTarget.email || confirmTarget.userName}</strong> ({confirmTarget.deviceType}, IP {confirmTarget.ipAddress}). They will be signed out on next check and must re-authenticate.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmTarget;
                  setConfirmTarget(null);
                  void onTerminateSession(target);
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Terminate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 7. SCAM & FRAUD SHIELD LOGS + REAL SECURITY TELEMETRY PAGE
 * ========================================================================== */
interface ScamShieldPageProps {
  reports: ScamReportEntry[];
  metrics: {
    caught24h: number;
    highRiskCount: number;
    topPatterns: Array<[string, number]>;
  };
  payments?: RazorpayOrderRecord[];
  healthReport?: SystemHealthReport | null;
  filter: 'all' | 'scam' | 'suspicious';
  setFilter: (f: 'all' | 'scam' | 'suspicious') => void;
  isReadOnly?: boolean;
  onDeleteReport: (id: string) => void;
}

export const ScamShieldAdminPage: React.FC<ScamShieldPageProps> = ({
  reports = [],
  metrics,
  payments = [],
  healthReport,
  filter,
  setFilter,
  isReadOnly = false,
  onDeleteReport,
}) => {
  const safeReports = Array.isArray(reports) ? reports : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const safeTopPatterns = Array.isArray(metrics?.topPatterns) ? metrics.topPatterns : [];
  const safeCaught24h = metrics?.caught24h ?? 0;

  const repeatedRejectedUsers = React.useMemo(() => {
    const map = new Map<string, { email: string; count: number; latestOrderId: string }>();
    for (const p of safePayments) {
      if (!p || (p.status !== 'failed' && p.failureCode !== 'INVALID_SIGNATURE')) continue;
      const existing = map.get(p.uid);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(p.uid, {
          email: p.userEmail || p.userName || p.uid,
          count: 1,
          latestOrderId: p.orderId || '—',
        });
      }
    }
    return [...map.entries()]
      .filter(([, val]) => val.count >= 2)
      .map(([uid, val]) => ({ uid, ...val }))
      .sort((a, b) => b.count - a.count);
  }, [safePayments]);

  const telemetry = healthReport?.telemetry;
  const safeRecentEvents = Array.isArray(telemetry?.recentEvents)
    ? telemetry.recentEvents
    : [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="cosmic-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Repeated Failed Payments</span>
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {repeatedRejectedUsers.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Accounts with 2+ failed Razorpay attempts
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Quota-Blocked Hits</span>
            <ShieldAlert className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {telemetry?.quotaBlockedCount ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Server-observed quota blocks
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Failed Admin Auth</span>
            <Lock className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-rose-700 dark:text-rose-400">
            {telemetry?.failedAdminAuthCount ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Rejected unauthorized admin API probes
          </p>
        </div>

        <div className="cosmic-card rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Archived Risk Logs (24h)</span>
            <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-sky-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {safeCaught24h}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Historical incident records stored
          </p>
        </div>
      </div>

      {/* Security & Payment Risk Telemetry */}
      <div className="cosmic-card rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-3">
          <div>
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
              Security &amp; Payment Risk Telemetry
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Live server signals from Razorpay signature verification, quota guards, and admin auth probes. Accounts are never auto-banned without human review.
            </p>
          </div>
          {safeTopPatterns.length > 0 && (
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              Archived Pattern Tags:{' '}
              {safeTopPatterns.map(([kw, count]) => `${kw} (${count})`).join(', ')}
            </span>
          )}
        </div>

        {repeatedRejectedUsers.length === 0 && safeRecentEvents.length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            No repeated Razorpay failures or server security alerts observed in the current window.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {repeatedRejectedUsers.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  Accounts with Repeated Failed Razorpay Attempts
                </p>
                {repeatedRejectedUsers.map((entry) => (
                  <div
                    key={entry.uid}
                    className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {entry.email}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        Latest Order: {entry.latestOrderId}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-rose-700 dark:text-rose-400 shrink-0">
                      {entry.count}x failed
                    </span>
                  </div>
                ))}
              </div>
            )}

            {safeRecentEvents.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Recent Server Security Telemetry Events
                </p>
                {safeRecentEvents.slice(0, 6).map((ev, idx) => (
                  <div
                    key={`${ev.timestamp}_${idx}`}
                    className="rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 p-3 text-xs flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="font-mono uppercase text-[10px] font-bold text-blue-700 dark:text-sky-300">
                        {(ev.kind || 'event').replace(/_/g, ' ')}
                      </span>
                      <p className="mt-0.5 text-slate-800 dark:text-slate-200 break-words">
                        {ev.detail}
                      </p>
                    </div>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                      {formatDateTime(ev.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="cosmic-card rounded-2xl overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
              Archived Incident &amp; Legacy Call Screening Logs ({safeReports.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Historical fraud and suspicious incident records preserved in Firestore for audit review.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 w-fit">
            {(['all', 'scam', 'suspicious'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setFilter(lvl)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold capitalize whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === lvl
                    ? 'bg-blue-600 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {safeReports.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No archived incident logs stored.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
            {safeReports.map((rep) => {
              const indicators = Array.isArray(rep?.fraudIndicators) ? rep.fraudIndicators : [];
              return (
              <div
                key={rep.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-semibold uppercase ${
                        rep.riskLevel === 'scam'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {rep.riskLevel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {rep.callerLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {rep.callerNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {formatDateTime(rep.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-800 dark:text-slate-200">{rep.summary}</p>
                  {indicators.length > 0 && (
                    <p className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                      Triggers: {indicators.join(' · ')}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => onDeleteReport(rep.id)}
                  aria-label="Delete scam report"
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
