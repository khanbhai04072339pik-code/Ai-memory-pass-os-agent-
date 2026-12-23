import React, { useState } from 'react';
import {
  AlarmClock,
  ArrowLeft,
  Crown,
  Gauge,
  History,
  LogOut,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  WalletCards,
} from 'lucide-react';
import { PLAN_CATALOG } from '../lib/plans';
import { RobotMascot } from './RobotMascot';
import type {
  ActiveDrawerSheet,
  QuotaSettingsConfig,
  SubscriptionUsageSnapshot,
  UserProfile,
} from '../types';

interface ProfileViewProps {
  user: UserProfile;
  quotaSettings: QuotaSettingsConfig;
  subscriptionSnapshot: SubscriptionUsageSnapshot | null;
  walletCreditsRemaining: number;
  activityHistoryCount?: number;
  onRefreshSubscription?: () => Promise<void> | void;
  onOpenSheet: (sheet: ActiveDrawerSheet) => void;
  onSwitchAccount?: () => void;
  onSignOut: () => void;
  onBack: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  quotaSettings,
  subscriptionSnapshot,
  walletCreditsRemaining,
  activityHistoryCount = 0,
  onRefreshSubscription,
  onOpenSheet,
  onSwitchAccount,
  onSignOut,
  onBack,
}) => {
  const [refreshing, setRefreshing] = useState(false);

  const effectivePlan = subscriptionSnapshot?.activePlan ?? user.activePlan ?? 'free';
  const planSpec = PLAN_CATALOG[effectivePlan] || PLAN_CATALOG.free;

  const freeDailyCap = quotaSettings.freeDailyLimit ?? quotaSettings.freeLimit ?? 10;
  const freeMonthlyCap = quotaSettings.freeMonthlyLimit ?? Math.max(freeDailyCap * 10, 100);
  const proMonthlyCap = quotaSettings.proMonthlyLimit ?? 100;
  const ultraMonthlyCap = quotaSettings.ultraMonthlyLimit ?? 250;

  const dailyLimit =
    subscriptionSnapshot?.dailyLimit ?? (effectivePlan === 'free' ? freeDailyCap : null);
  const dailyUsed = subscriptionSnapshot?.dailyUsed ?? user.dailyMessagesUsed ?? 0;

  const monthlyLimit =
    subscriptionSnapshot?.monthlyLimit ??
    (effectivePlan === 'ultra'
      ? ultraMonthlyCap
      : effectivePlan === 'pro'
        ? proMonthlyCap
        : freeMonthlyCap);
  const monthlyUsed = subscriptionSnapshot?.monthlyUsed ?? user.monthlyMessagesUsed ?? 0;

  const dailyPct =
    dailyLimit && dailyLimit > 0 ? Math.min(100, Math.round((dailyUsed / dailyLimit) * 100)) : 0;
  const monthlyPct =
    monthlyLimit > 0 ? Math.min(100, Math.round((monthlyUsed / monthlyLimit) * 100)) : 0;

  const initials =
    (user?.name || 'User')
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('') || 'U';

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full overflow-y-auto px-4 sm:px-6 py-5">
      <div className="max-w-4xl mx-auto w-full space-y-5 pb-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Chat"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cosmic-card text-slate-700 dark:text-slate-200 hover:border-blue-500/40 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white truncate">
                Account &amp; Profile
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Cloud identity, live plan quota &amp; preferences
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenSheet('agent-settings')}
            className="min-h-[44px] px-3.5 py-2 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/40 flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
            <span>Settings</span>
          </button>
        </div>

        {/* User Identity Hero Card */}
        <div className="rounded-2xl cosmic-card cosmic-card-glow p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center text-lg font-display font-bold text-white shadow-sm">
                {initials}
              </div>
              <RobotMascot
                variant="avatar"
                className="w-6 h-6 -bottom-1 -right-1 !absolute"
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                  {user.name}
                </h2>
                <span className="text-xs font-medium text-blue-600 dark:text-cyan-400">
                  · {planSpec.name} Plan
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                {user.email || user.phone || 'Verified Cloud User'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                <span className="capitalize">Signed in via {user.authProvider}</span>
                <span aria-hidden="true">·</span>
                <span>Voice: {user.voiceLanguage}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenSheet('upgrade')}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Crown className="w-4 h-4" />
            <span>{effectivePlan === 'free' ? 'Upgrade Plan' : 'Manage / Renew'}</span>
          </button>
        </div>

        {/* Live Subscription & Quota Card */}
        <div className="rounded-2xl cosmic-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                AI Message Quota ({planSpec.name} · {planSpec.priceLabel})
              </h3>
            </div>

            {onRefreshSubscription && (
              <button
                type="button"
                disabled={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  try {
                    await onRefreshSubscription();
                  } finally {
                    setRefreshing(false);
                  }
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/40 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
            )}
          </div>

          <div className={`grid grid-cols-1 ${dailyLimit !== null ? 'sm:grid-cols-2' : ''} gap-3`}>
            {dailyLimit !== null && (
              <div className="rounded-xl bg-slate-50 dark:bg-[#070b18] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">Daily Messages</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                    {dailyUsed} / {dailyLimit}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      dailyPct >= 90 ? 'bg-rose-500' : 'bg-gradient-to-r from-blue-600 to-cyan-500'
                    }`}
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="rounded-xl bg-slate-50 dark:bg-[#070b18] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">Monthly Messages</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {monthlyUsed} / {monthlyLimit}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    monthlyPct >= 90 ? 'bg-rose-500' : 'bg-gradient-to-r from-blue-600 to-cyan-500'
                  }`}
                  style={{ width: `${monthlyPct}%` }}
                />
              </div>
            </div>
          </div>

          {walletCreditsRemaining > 0 && (
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
              Bonus wallet credits available: +{walletCreditsRemaining} messages
            </p>
          )}
        </div>

        {/* Core MVP Workspace Shortcuts */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onOpenSheet('hisab-notes')}
            className="min-h-[68px] rounded-2xl cosmic-card p-4 text-left hover:border-blue-500/40 transition-colors cursor-pointer flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <WalletCards className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                Hisab &amp; Notes
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                ₹ ledger &amp; notes
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenSheet('alarms')}
            className="min-h-[68px] rounded-2xl cosmic-card p-4 text-left hover:border-blue-500/40 transition-colors cursor-pointer flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/20 flex items-center justify-center shrink-0">
              <AlarmClock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                Voice Alarms
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Spoken reminders
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenSheet('activity-history')}
            className="min-h-[68px] rounded-2xl cosmic-card p-4 text-left hover:border-blue-500/40 transition-colors cursor-pointer flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-sky-500/12 border border-sky-500/20 flex items-center justify-center shrink-0">
              <History className="w-4 h-4 text-sky-600 dark:text-cyan-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                Activity History
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                {activityHistoryCount} saved records
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenSheet('agent-settings')}
            className="min-h-[68px] rounded-2xl cosmic-card p-4 text-left hover:border-blue-500/40 transition-colors cursor-pointer flex items-center gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-blue-500/12 border border-blue-500/20 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                Voice &amp; Settings
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                12 natural voices
              </p>
            </div>
          </button>
        </div>

        {/* Account Actions */}
        <div className="rounded-2xl cosmic-card p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
            <span>Model: {user.activeModel}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onSwitchAccount && (
              <button
                type="button"
                onClick={onSwitchAccount}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-amber-400/50 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
                <span>Switch Account / Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/18 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
