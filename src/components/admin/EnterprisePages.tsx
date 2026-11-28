import React from 'react';
import {
  Activity,
  Bot,
  Coins,
  Download,
  Loader2,
  Lock,
  MonitorSmartphone,
  Power,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserCog,
  Wallet,
} from 'lucide-react';
import { getTodayIstDateKey } from '../../lib/firestoreService';
import type {
  AdminRoleEntry,
  AdminRoleType,
  AiBehaviorSettingsConfig,
  AiTonePreset,
  FeatureKillSwitchConfig,
  GlobalKillSwitchConfig,
  ScamReportEntry,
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
 * 1. TOKEN LEADERBOARD PAGE
 * ========================================================================== */
interface TokenLeaderboardPageProps {
  users: UserProfile[];
  totalTokens: number;
  totalCostInr: number;
  onExportCsv: () => void;
  onSelectForWallet: (uid: string) => void;
}

export const TokenLeaderboardPage: React.FC<TokenLeaderboardPageProps> = ({
  users,
  totalTokens,
  totalCostInr,
  onExportCsv,
  onSelectForWallet,
}) => {
  const todayIst = getTodayIstDateKey();
  const getUserTodayTokens = (u: UserProfile) =>
    u.dailyTokenDate === todayIst ? Number(u.dailyTokensUsed ?? 0) : 0;

  const totalTodayTokens = users.reduce((s, u) => s + getUserTodayTokens(u), 0);
  const activeTodaySorted = [...users]
    .filter((u) => getUserTodayTokens(u) > 0)
    .sort((a, b) => getUserTodayTokens(b) - getUserTodayTokens(a));
  const todayTop = activeTodaySorted[0] || null;
  const todayLowestActive =
    activeTodaySorted.length > 0
      ? activeTodaySorted[activeTodaySorted.length - 1]
      : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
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

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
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

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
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

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none flex flex-col justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              All-Time Top Consumer
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white truncate">
              {users[0] ? users[0].email || users[0].phone || users[0].name : 'No usage yet'}
            </p>
          </div>
          <button
            type="button"
            onClick={onExportCsv}
            className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>Download Leaderboard CSV</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80">
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
            AI Token Usage Leaderboard (Highest to Lowest)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Ranked descending by total Gemini API tokens consumed per user account, with Today (IST) breakdown.
          </p>
        </div>

        {users.length === 0 ? (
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
                {users.map((u, idx) => (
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
 * 2. DIRECT USER WALLET CREDIT / DEBIT PAGE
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
  onSubmit: (e: React.FormEvent) => void;
}

export const WalletCreditsPage: React.FC<WalletCreditsPageProps> = ({
  users,
  walletTxs,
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
  onSubmit,
}) => {
  const selectedUser = users.find((u) => u.uid === targetUid);
  const remainingBonus = selectedUser
    ? Math.max(
        0,
        (selectedUser.walletMessageCredits ?? 0) - (selectedUser.walletMessagesConsumed ?? 0)
      )
    : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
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
              {users.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {(u.email || u.phone || u.name) +
                    ` (${u.activePlan.toUpperCase()} · +${Math.max(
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
            disabled={isSaving || !targetUid}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
            <span>{txType === 'credit' ? 'Apply Wallet Credit' : 'Apply Wallet Debit'}</span>
          </button>
        </form>
      </div>

      <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Wallet Transaction Ledger ({walletTxs.length})
          </h3>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Immutable credit &amp; debit history recorded by admins.
          </p>
        </div>

        {walletTxs.length === 0 ? (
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
                {walletTxs.map((tx) => (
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
interface KillSwitchPageProps {
  killSwitch: FeatureKillSwitchConfig;
  onToggle: (key: keyof Omit<FeatureKillSwitchConfig, 'updatedBy' | 'updatedAt'>) => void;
  globalKillSwitch?: GlobalKillSwitchConfig;
  isPrimarySuperAdmin?: boolean;
  isSavingGlobalKillSwitch?: boolean;
  onSaveGlobalKillSwitch?: (next: {
    appShutdown: boolean;
    shutdownTitle: string;
    shutdownMessage: string;
  }) => Promise<void>;
}

const KILL_SWITCH_ITEMS: Array<{
  key: keyof Omit<FeatureKillSwitchConfig, 'updatedBy' | 'updatedAt'>;
  title: string;
  desc: string;
}> = [
  {
    key: 'liveVoiceMode',
    title: 'Live Voice Orb Assistant',
    desc: 'Controls the full-screen real-time voice visualizer & speech loop in Chat.',
  },
  {
    key: 'appAutomation58',
    title: '58-App Autonomous OS Bridge',
    desc: 'Master toggle for Android Accessibility & deep-link multi-app task execution.',
  },
  {
    key: 'callSecretary',
    title: 'AI Call Secretary & Fraud Shield',
    desc: 'Controls incoming unknown caller screening & scam detection.',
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
  {
    key: 'mediaVault',
    title: 'Encrypted Media Vault',
    desc: 'Controls image, video & audio file uploads into Firebase Storage.',
  },
  {
    key: 'autoHisab',
    title: 'Auto Hisab & Notes Memory',
    desc: 'Controls automatic expense/income bookkeeping & smart notes capture.',
  },
];

export const FeatureKillSwitchPage: React.FC<KillSwitchPageProps> = ({
  killSwitch,
  onToggle,
  globalKillSwitch,
  isPrimarySuperAdmin = false,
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
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert
                  className={`w-5 h-5 shrink-0 ${
                    isAppShutdown
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <span>Global Emergency App Kill-Switch (Founder Only)</span>
              </h2>
              <span
                className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-lg border ${
                  isAppShutdown
                    ? 'bg-rose-600 text-white border-rose-700'
                    : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                }`}
              >
                {isAppShutdown ? 'EMERGENCY SHUTDOWN ACTIVE' : 'APP ONLINE'}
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
              Founder-Only Control: Delegated sub-admins can view status, while only the Primary Founder Super Admin can trigger or lift a full-app emergency shutdown.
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

      <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none">
        <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
          Remote App Feature Kill-Switch
        </h2>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Instantly pause or enable any core platform capability globally for all regular users in real time—without publishing an app update.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {KILL_SWITCH_ITEMS.map((item) => {
          const enabled = killSwitch[item.key] !== false;
          return (
            <div
              key={item.key}
              className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 flex items-center justify-between gap-4 shadow-xs dark:shadow-none"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {item.title}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.desc}
                </p>
                <p
                  className={`mt-2 text-xs font-semibold ${
                    enabled
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {enabled ? 'Active for All Users' : 'Paused Globally'}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => onToggle(item.key)}
                className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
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
  isSaving: boolean;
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
  isSaving,
  onSubmit,
}) => {
  return (
    <div className="max-w-3xl rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-6 sm:p-7 shadow-xs dark:shadow-none space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-700/80 pb-4">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Bot className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          <span>AI Response Behavior &amp; Tone Override</span>
        </h2>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
          Inject global personality, language rules, and custom instructions directly into every Gemini agent prompt on the backend.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Tone Preset
            <select
              value={tonePreset}
              onChange={(e) => setTonePreset(e.target.value as AiTonePreset)}
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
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
              value={responseLength}
              onChange={(e) =>
                setResponseLength(e.target.value as 'concise' | 'balanced' | 'detailed')
              }
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            >
              <option value="concise">Short &amp; Crisp</option>
              <option value="balanced">Balanced</option>
              <option value="detailed">Detailed Explanations</option>
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            Language Override
            <select
              value={enforceLanguage}
              onChange={(e) =>
                setEnforceLanguage(
                  e.target.value as 'auto' | 'en-IN' | 'hi-IN' | 'hinglish'
                )
              }
              className="mt-1.5 w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            >
              <option value="auto">Auto (User Preference)</option>
              <option value="hinglish">Force Hinglish</option>
              <option value="hi-IN">Force Hindi (hi-IN)</option>
              <option value="en-IN">Force English (en-IN)</option>
            </select>
          </label>
        </div>

        <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
          Global System Prompt Override (Max 2,000 chars)
          <textarea
            rows={5}
            maxLength={2000}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="Example: Always greet users respectfully, prioritize Indian UPI/Zomato/Flipkart context, and keep mobile answers scannable."
            className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1018] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
            Last synced: {formatDateTime(aiBehavior.updatedAt)}
          </p>
          <button
            type="submit"
            disabled={isSaving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Publish AI Behavior</span>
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
  roles,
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
  if (!isPrimarySuperAdmin) {
    return (
      <div className="max-w-xl rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-6 flex items-start gap-3">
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
      <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 sm:p-6 shadow-xs dark:shadow-none space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-700/80 pb-4">
          <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <UserCog className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <span>Delegate Admin Role</span>
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Grant scoped access (`support_admin`, `finance_admin`, or `super_admin`) to trusted team Gmail accounts.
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
              <option value="support_admin">Support Admin (Users, Quotas, Scams, Broadcasts)</option>
              <option value="finance_admin">Finance Admin (UTR Verification, Pricing, Wallets)</option>
              <option value="super_admin">Co-Super Admin (All Controls Except Founder Lock)</option>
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
      </div>

      <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Delegated Admin Accounts ({roles.length + 1})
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

          {roles.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-300">
              No delegated sub-admins added yet.
            </div>
          ) : (
            roles.map((r) => (
              <div key={r.id} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {r.email}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    <span className="uppercase font-semibold text-amber-700 dark:text-amber-400">
                      {r.role.replace('_', ' ')}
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
}

export const LiveSessionsPage: React.FC<LiveSessionsPageProps> = ({
  sessions,
  metrics,
  search,
  setSearch,
}) => {
  const now = Date.now();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Online (Last 5m)</span>
            <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
            {metrics.onlineCount}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Android APK</span>
            <Smartphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {metrics.androidCount}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Mobile Web</span>
            <MonitorSmartphone className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {metrics.mobileWebCount}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Desktop Web</span>
            <MonitorSmartphone className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {metrics.desktopCount}
          </p>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
              Live User Sessions &amp; Device Inspector ({sessions.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Real-time client heartbeats showing device type, OS platform, server-observed IP, and active screen.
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

        {sessions.length === 0 ? (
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
                  <th className="py-3 px-4">Current Action</th>
                  <th className="py-3 px-4">Status / Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs">
                {sessions.map((s) => {
                  const isOnline = now - s.lastActiveAt < 5 * 60 * 1000;
                  return (
                    <tr key={s.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-4 min-w-[180px]">
                        <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[220px]">
                          {s.email || s.userName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 uppercase">
                          {s.activePlan}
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
                      <td className="py-3.5 px-4 text-slate-800 dark:text-slate-200">
                        {s.currentAction}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p
                          className={`font-semibold ${
                            isOnline
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {isOnline ? 'Online' : 'Idle'}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {formatDateTime(s.lastActiveAt)}
                        </p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 7. AUTOMATED FRAUD & SCAM SHIELD LOGS PAGE
 * ========================================================================== */
interface ScamShieldPageProps {
  reports: ScamReportEntry[];
  metrics: {
    caught24h: number;
    highRiskCount: number;
    topPatterns: Array<[string, number]>;
  };
  filter: 'all' | 'scam' | 'suspicious';
  setFilter: (f: 'all' | 'scam' | 'suspicious') => void;
  onDeleteReport: (id: string) => void;
}

export const ScamShieldAdminPage: React.FC<ScamShieldPageProps> = ({
  reports,
  metrics,
  filter,
  setFilter,
  onDeleteReport,
}) => {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Flagged Last 24h</span>
            <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-rose-700 dark:text-rose-400">
            {metrics.caught24h}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Confirmed Scam Calls</span>
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="mt-2.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white">
            {metrics.highRiskCount}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs dark:shadow-none">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Top Threat Patterns
          </p>
          <p className="mt-2 text-xs font-medium text-slate-900 dark:text-white leading-relaxed">
            {metrics.topPatterns.length === 0
              ? 'No fraud keywords triggered yet'
              : metrics.topPatterns.map(([kw, count]) => `${kw} (${count})`).join(' · ')}
          </p>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
              Automated Call Secretary Scam Logs ({reports.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Automatically logged whenever AI Call Secretary intercepts OTP, KYC, or fraud calls.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1018] border border-slate-200 dark:border-slate-700 w-fit">
            {(['all', 'scam', 'suspicious'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setFilter(lvl)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                  filter === lvl
                    ? 'bg-amber-500 text-white dark:bg-amber-400 dark:text-slate-950'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        {reports.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-300">
            No scam or suspicious incidents logged yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
            {reports.map((rep) => (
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
                  {rep.fraudIndicators.length > 0 && (
                    <p className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                      Triggers: {rep.fraudIndicators.join(' · ')}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteReport(rep.id)}
                  aria-label="Delete scam report"
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
