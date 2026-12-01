import React, { useState } from 'react';
import { AlertTriangle, Info, Megaphone, X } from 'lucide-react';
import type { AnnouncementAudience, BroadcastAlertConfig, PlanTier } from '../types';

interface BroadcastAlertBannerProps {
  alert: BroadcastAlertConfig | null;
  userPlan: PlanTier;
}

const DISMISS_KEY = 'amp_broadcast_dismissed_at';

export function matchesAnnouncementAudience(
  audience: AnnouncementAudience | undefined,
  userPlan: PlanTier
): boolean {
  if (!audience || audience === 'all') return true;
  if (audience === 'free') return userPlan === 'free';
  if (audience === 'paid') return userPlan === 'pro' || userPlan === 'ultra';
  return userPlan === audience;
}

export function isWithinAnnouncementSchedule(
  startDate?: string,
  endDate?: string
): boolean {
  const todayKey = new Date(Date.now() + 5.5 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  if (startDate && startDate.trim() && todayKey < startDate.trim()) {
    return false;
  }
  if (endDate && endDate.trim() && todayKey > endDate.trim()) {
    return false;
  }
  return true;
}

export const BroadcastAlertBanner: React.FC<BroadcastAlertBannerProps> = ({
  alert,
  userPlan,
}) => {
  const [dismissedAt, setDismissedAt] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(DISMISS_KEY);
      return saved ? Number(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });

  if (!alert || !alert.active) return null;
  if (!alert.title.trim() && !alert.message.trim()) return null;
  if (!matchesAnnouncementAudience(alert.audience, userPlan)) return null;
  if (!isWithinAnnouncementSchedule(alert.startDate, alert.endDate)) return null;
  if (Number(alert.updatedAt || 0) <= dismissedAt && dismissedAt > 0) return null;

  const handleDismiss = () => {
    const ts = Number(alert.updatedAt || Date.now());
    setDismissedAt(ts);
    try {
      localStorage.setItem(DISMISS_KEY, String(ts));
    } catch {
      // Ignore storage errors
    }
  };

  const styles =
    alert.severity === 'warning'
      ? 'bg-amber-500/12 border-amber-400/30 text-amber-900 dark:text-amber-200 backdrop-blur-md'
      : alert.severity === 'promo'
        ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-900 dark:text-emerald-200 backdrop-blur-md'
        : 'bg-blue-500/12 border-cyan-400/25 text-blue-900 dark:text-cyan-200 backdrop-blur-md';

  const Icon =
    alert.severity === 'warning'
      ? AlertTriangle
      : alert.severity === 'promo'
        ? Megaphone
        : Info;

  return (
    <div
      role="region"
      aria-label="Global broadcast announcement"
      className={`px-4 py-2 border-b flex items-center justify-between gap-3 text-xs shrink-0 ${styles}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 shrink-0" />
        <p className="truncate">
          {alert.title && <strong className="font-semibold mr-1.5">{alert.title}:</strong>}
          <span>{alert.message}</span>
        </p>
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss announcement"
        className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
