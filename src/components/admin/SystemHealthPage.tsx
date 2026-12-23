import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Loader2,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import type { HealthServiceStatus, SystemHealthReport } from '../../types';

interface SystemHealthPageProps {
  report: SystemHealthReport | null;
  loading: boolean;
  error: string | null;
  onRefresh: (probeGemini?: boolean) => Promise<void>;
}

const STATUS_BADGE: Record<
  HealthServiceStatus,
  { label: string; badgeClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  operational: {
    label: 'Operational',
    badgeClass:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    Icon: CheckCircle2,
  },
  degraded: {
    label: 'Degraded',
    badgeClass:
      'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
    Icon: AlertCircle,
  },
  disconnected: {
    label: 'Disconnected',
    badgeClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
    Icon: WifiOff,
  },
  not_configured: {
    label: 'Not Configured',
    badgeClass:
      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25',
    Icon: HelpCircle,
  },
  unknown: {
    label: 'Unknown',
    badgeClass:
      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25',
    Icon: HelpCircle,
  },
};

export const SystemHealthPage: React.FC<SystemHealthPageProps> = ({
  report,
  loading,
  error,
  onRefresh,
}) => {
  const [probingGemini, setProbingGemini] = useState(false);

  const safeServices = Array.isArray(report?.services) ? report.services : [];
  const safeRecentErrors = Array.isArray(report?.recentErrors) ? report.recentErrors : [];
  const failedAdminAuthCount = report?.telemetry?.failedAdminAuthCount ?? 0;
  const quotaBlockedCount = report?.telemetry?.quotaBlockedCount ?? 0;
  const healthySlots = report?.keyVaultSummary?.healthy ?? 0;
  const totalSlots = report?.keyVaultSummary?.totalSlots ?? 0;

  const handleLiveProbe = async () => {
    setProbingGemini(true);
    try {
      await onRefresh(true);
    } finally {
      setProbingGemini(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-[#F4F5F7] flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-500" />
            <span>System Health & Live Diagnostics</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#9CA3AF] mt-0.5">
            Honest service checks verified directly by the backend server. Unconfigured services report Not Configured instead of simulated success.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || probingGemini}
            onClick={() => void onRefresh(false)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-[#E5E7EB] hover:border-blue-500/40 dark:hover:border-sky-400/40 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {loading && !probingGemini ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Refresh Checks</span>
          </button>

          <button
            type="button"
            disabled={loading || probingGemini}
            onClick={() => void handleLiveProbe()}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-[#07090D] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {probingGemini ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Cpu className="w-3.5 h-3.5" />
            )}
            <span>Run Live Gemini Probe</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl px-4 py-3 text-xs bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <ServerCrash className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!report && loading ? (
        <div className="cosmic-card rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-[#9CA3AF]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Running server diagnostics…</span>
        </div>
      ) : report ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {safeServices.length === 0 ? (
              <div className="col-span-full cosmic-card rounded-2xl p-6 text-xs text-slate-500 dark:text-[#9CA3AF]">
                No service diagnostic items returned by server. Click Refresh Checks to probe again.
              </div>
            ) : (
              safeServices.map((svc) => {
                const cfg = STATUS_BADGE[svc.status] || STATUS_BADGE.unknown;
                const StatusIcon = cfg.Icon;
                const statusColor =
                  svc.status === 'operational'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : svc.status === 'degraded'
                      ? 'text-amber-700 dark:text-amber-300'
                      : svc.status === 'disconnected'
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-slate-600 dark:text-slate-300';
                return (
                  <div
                    key={svc.id}
                    className="cosmic-card rounded-2xl p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-[#F4F5F7]">
                        {svc.label}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${statusColor}`}
                      >
                        <StatusIcon className="w-3.5 h-3.5" />
                        <span>{cfg.label}</span>
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-[#9CA3AF] leading-relaxed">
                      {svc.detail}
                    </p>
                    <div className="pt-1 flex items-center justify-between text-[10px] text-slate-400 dark:text-[#6B7280] font-mono tabular-nums">
                      <span>
                        {typeof svc.latencyMs === 'number' ? `${svc.latencyMs}ms` : 'Passive / Local'}
                      </span>
                      <span>
                        {svc.checkedAt ? new Date(svc.checkedAt).toLocaleTimeString() : '—'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Security Telemetry Counters */}
          <div className="cosmic-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F4F5F7] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-500" />
                <span>Backend Security & Quota Telemetry (Current Runtime)</span>
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#9CA3AF]">
                Checked {report.checkedAt ? new Date(report.checkedAt).toLocaleTimeString() : '—'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/[0.06] p-3">
                <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">Failed Admin Auth</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-1">
                  {failedAdminAuthCount}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/[0.06] p-3">
                <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">Quota Gate Blocks</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-1">
                  {quotaBlockedCount}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/[0.06] p-3">
                <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">Key Slots Healthy</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-1">
                  {healthySlots}/{totalSlots}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-[#07090D] border border-slate-200 dark:border-white/[0.06] p-3">
                <p className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">Recorded API Errors</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-[#F4F5F7] mt-1">
                  {safeRecentErrors.length}
                </p>
              </div>
            </div>
          </div>

          {/* Recent Server Errors */}
          <div className="cosmic-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F4F5F7]">
              Recent Server Error Log (Sanitized)
            </h3>
            {safeRecentErrors.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">
                No server errors recorded since backend startup.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                {safeRecentErrors.map((errItem) => (
                  <div
                    key={errItem.id}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 mr-2">
                        {errItem.statusCode} {errItem.route}
                      </span>
                      <span className="text-slate-700 dark:text-[#D1D5DB] break-all">
                        {errItem.message}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                      {errItem.timestamp ? new Date(errItem.timestamp).toLocaleString() : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};
