import React, { useMemo } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  IndianRupee,
  MessageSquare,
  Users,
  XCircle,
} from 'lucide-react';
import {
  PERMANENT_PAID_MONTHLY_QUOTAS,
  PERMANENT_PLAN_PRICES_INR,
} from '../../lib/plans';
import type {
  PaymentVerificationRequest,
  PlanTier,
  SystemHealthReport,
  UserProfile,
  UserSessionEntry,
} from '../../types';

interface ReportsAnalyticsPageProps {
  users: UserProfile[];
  payments: PaymentVerificationRequest[];
  sessions: UserSessionEntry[];
  healthReport: SystemHealthReport | null;
  todayIstKey: string;
  currentMonthKey: string;
  onExportUsersCsv: () => void;
  onExportPaymentsCsv: () => void;
  onExportTokensCsv: () => void;
}

export const ReportsAnalyticsPage: React.FC<ReportsAnalyticsPageProps> = ({
  users = [],
  payments = [],
  sessions = [],
  healthReport,
  todayIstKey,
  currentMonthKey,
  onExportUsersCsv,
  onExportPaymentsCsv,
  onExportTokensCsv,
}) => {
  const safeUsers = Array.isArray(users) ? users : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const safeSessions = Array.isArray(sessions) ? sessions : [];

  const analytics = useMemo(() => {
    const now = Date.now();
    const totalUsers = safeUsers.length;
    const planCounts: Record<PlanTier, number> = { free: 0, pro: 0, ultra: 0 };
    let activePaidCount = 0;
    let expiredPaidCount = 0;
    let suspendedCount = 0;
    let dailyMessagesToday = 0;
    let monthlyMessagesThisMonth = 0;
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokensUsed = 0;
    let dailyTokensToday = 0;
    let estimatedCostInr = 0;

    for (const u of safeUsers) {
      if (!u) continue;
      const plan: PlanTier =
        u.activePlan === 'pro' || u.activePlan === 'ultra' ? u.activePlan : 'free';
      planCounts[plan] = (planCounts[plan] || 0) + 1;
      if (u.isSuspended) suspendedCount += 1;
      if (plan !== 'free') {
        if (u.subscriptionExpiresAt && u.subscriptionExpiresAt <= now) {
          expiredPaidCount += 1;
        } else {
          activePaidCount += 1;
        }
      }
      if (u.dailyUsageDate === todayIstKey) {
        dailyMessagesToday += u.dailyMessagesUsed || 0;
      }
      if (u.monthlyUsageKey && u.monthlyUsageKey.includes(currentMonthKey)) {
        monthlyMessagesThisMonth += u.monthlyMessagesUsed || 0;
      } else if (plan !== 'free') {
        monthlyMessagesThisMonth += u.monthlyMessagesUsed || 0;
      }
      totalPromptTokens += u.totalPromptTokens || 0;
      totalCompletionTokens += u.totalCompletionTokens || 0;
      totalTokensUsed += u.totalTokensUsed || 0;
      if (u.dailyTokenDate === todayIstKey) {
        dailyTokensToday += u.dailyTokensUsed || 0;
      }
      estimatedCostInr += u.estimatedTokenCostInr || 0;
    }

    const activeSessionsCount = safeSessions.filter(
      (s) => s && s.status !== 'terminated' && now - (s.lastActiveAt || 0) <= 15 * 60 * 1000
    ).length;

    const approvedPayments = safePayments.filter((p) => p?.status === 'approved');
    const pendingPayments = safePayments.filter((p) => p?.status === 'pending');
    const rejectedPayments = safePayments.filter((p) => p?.status === 'rejected');
    const approvedRevenueInr = approvedPayments.reduce(
      (sum, p) => sum + (Number(p.amountInr) || 0),
      0
    );

    const apiRequests =
      typeof healthReport?.keyVaultSummary?.totalRequests === 'number'
        ? healthReport.keyVaultSummary.totalRequests
        : null;
    const apiErrors =
      typeof healthReport?.keyVaultSummary?.totalErrors === 'number'
        ? healthReport.keyVaultSummary.totalErrors
        : null;

    return {
      totalUsers,
      planCounts,
      activePaidCount,
      expiredPaidCount,
      suspendedCount,
      activeSessionsCount,
      dailyMessagesToday,
      monthlyMessagesThisMonth,
      totalPromptTokens,
      totalCompletionTokens,
      totalTokensUsed,
      dailyTokensToday,
      estimatedCostInr,
      approvedPaymentsCount: approvedPayments.length,
      pendingPaymentsCount: pendingPayments.length,
      rejectedPaymentsCount: rejectedPayments.length,
      approvedRevenueInr,
      apiRequests,
      apiErrors,
    };
  }, [safeUsers, safePayments, safeSessions, healthReport, todayIstKey, currentMonthKey]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#F4F5F7] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-emerald-500" />
            <span>Reports & Real-Time Analytics</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#9CA3AF] mt-0.5">
            Live database figures across Firestore users, payment verifications, message usage, and server key telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportUsersCsv}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Users CSV</span>
          </button>
          <button
            type="button"
            onClick={onExportPaymentsCsv}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Payments CSV</span>
          </button>
          <button
            type="button"
            onClick={onExportTokensCsv}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:bg-slate-50 dark:hover:bg-white/[0.04] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>AI Usage CSV</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#9CA3AF]">
            <span>Registered Users</span>
            <Users className="w-4 h-4 text-sky-500" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-2">
            {analytics.totalUsers.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
            {analytics.activeSessionsCount} active sessions · {analytics.suspendedCount} suspended
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#9CA3AF]">
            <span>Verified UPI Revenue</span>
            <IndianRupee className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-2">
            ₹{analytics.approvedRevenueInr.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
            {analytics.approvedPaymentsCount} approved · {analytics.pendingPaymentsCount} pending
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#9CA3AF]">
            <span>AI Messages (IST)</span>
            <MessageSquare className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-2">
            {analytics.dailyMessagesToday.toLocaleString('en-IN')}{' '}
            <span className="text-xs font-normal text-slate-500 dark:text-[#9CA3AF]">today</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
            {analytics.monthlyMessagesThisMonth.toLocaleString('en-IN')} tracked this month/cycle
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#9CA3AF]">
            <span>Gemini API Requests</span>
            <Activity className="w-4 h-4 text-violet-500" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-2">
            {analytics.apiRequests !== null
              ? analytics.apiRequests.toLocaleString('en-IN')
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF] mt-1 font-mono tabular-nums">
            {analytics.apiErrors !== null
              ? `${analytics.apiErrors} recorded slot error(s)`
              : 'Open System Health to refresh server telemetry'}
          </p>
        </div>
      </div>

      {/* Plan Distribution & Payment Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F4F5F7]">
            Subscription Plan Breakdown
          </h3>
          <div className="space-y-3">
            {[
              {
                plan: 'free' as PlanTier,
                label: 'Free Plan',
                price: `₹${PERMANENT_PLAN_PRICES_INR.free}`,
                quota: 'Configurable Daily & Monthly',
                count: analytics.planCounts.free,
                barClass: 'bg-slate-400',
              },
              {
                plan: 'pro' as PlanTier,
                label: 'Pro Plan',
                price: `₹${PERMANENT_PLAN_PRICES_INR.pro}/mo`,
                quota: `${PERMANENT_PAID_MONTHLY_QUOTAS.pro} msgs/month`,
                count: analytics.planCounts.pro,
                barClass: 'bg-sky-500',
              },
              {
                plan: 'ultra' as PlanTier,
                label: 'Ultra Pro Plan',
                price: `₹${PERMANENT_PLAN_PRICES_INR.ultra}/mo`,
                quota: `${PERMANENT_PAID_MONTHLY_QUOTAS.ultra} msgs/month`,
                count: analytics.planCounts.ultra,
                barClass: 'bg-amber-500',
              },
            ].map((row) => {
              const pct =
                analytics.totalUsers > 0
                  ? Math.round((row.count / analytics.totalUsers) * 100)
                  : 0;
              return (
                <div key={row.plan} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-medium text-slate-900 dark:text-[#F4F5F7]">
                        {row.label}
                      </span>
                      <span className="text-slate-500 dark:text-[#9CA3AF] ml-2">
                        {row.price} · {row.quota}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-[#F4F5F7]">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.barClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pt-2 border-t border-slate-200 dark:border-white/[0.06] flex flex-wrap gap-4 text-xs text-slate-500 dark:text-[#9CA3AF] font-mono tabular-nums">
            <span>Active Paid: {analytics.activePaidCount}</span>
            <span>Expired Paid: {analytics.expiredPaidCount}</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/[0.08] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F4F5F7]">
            Payment Queue & Token Spend Summary
          </h3>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/20 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Approved</span>
              </div>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-1">
                {analytics.approvedPaymentsCount}
              </p>
            </div>
            <div className="rounded-xl bg-amber-500/8 border border-amber-500/20 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                <Clock className="w-3.5 h-3.5" />
                <span>Pending</span>
              </div>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-1">
                {analytics.pendingPaymentsCount}
              </p>
            </div>
            <div className="rounded-xl bg-rose-500/8 border border-rose-500/20 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                <XCircle className="w-3.5 h-3.5" />
                <span>Rejected</span>
              </div>
              <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-1">
                {analytics.rejectedPaymentsCount}
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-white/[0.06] grid grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-slate-500 dark:text-[#9CA3AF]">Tokens Today (IST)</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-[#F4F5F7] mt-0.5">
                {analytics.dailyTokensToday.toLocaleString('en-IN')}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#9CA3AF]">Cumulative Tokens</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-[#F4F5F7] mt-0.5">
                {analytics.totalTokensUsed.toLocaleString('en-IN')}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#9CA3AF]">Prompt / Completion</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-[#F4F5F7] mt-0.5">
                {analytics.totalPromptTokens.toLocaleString('en-IN')} /{' '}
                {analytics.totalCompletionTokens.toLocaleString('en-IN')}
              </p>
            </div>
            <div>
              <p className="text-slate-500 dark:text-[#9CA3AF]">Estimated API Cost</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 dark:text-[#F4F5F7] mt-0.5">
                ₹{analytics.estimatedCostInr.toFixed(2)}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
