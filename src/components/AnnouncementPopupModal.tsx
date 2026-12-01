import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Megaphone, X } from 'lucide-react';
import type { PlanTier, PopupBannerConfig } from '../types';
import {
  isWithinAnnouncementSchedule,
  matchesAnnouncementAudience,
} from './BroadcastAlertBanner';

interface AnnouncementPopupModalProps {
  banner: PopupBannerConfig | null;
  userPlan?: PlanTier;
}

const DISMISS_STORAGE_KEY = 'amp_popup_dismissed_at';

function sanitizeCtaUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export const AnnouncementPopupModal: React.FC<AnnouncementPopupModalProps> = ({
  banner,
  userPlan = 'free',
}) => {
  const [dismissedAt, setDismissedAt] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(DISMISS_STORAGE_KEY);
      return saved ? Number(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [banner?.imageUrl, banner?.updatedAt]);

  const isVisible =
    Boolean(banner?.active) &&
    Boolean(banner?.title?.trim()) &&
    Boolean(banner?.message?.trim()) &&
    matchesAnnouncementAudience(banner?.audience, userPlan) &&
    isWithinAnnouncementSchedule(banner?.startDate, banner?.endDate) &&
    Number(banner?.updatedAt || 0) > dismissedAt;

  const handleDismiss = () => {
    const ts = Number(banner?.updatedAt || Date.now());
    setDismissedAt(ts);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(ts));
    } catch {
      // Ignore storage failures
    }
  };

  const safeCtaUrl = sanitizeCtaUrl(banner?.ctaUrl);

  return (
    <AnimatePresence>
      {isVisible && banner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleDismiss}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="amp-popup-title"
            className="relative z-10 w-full max-w-md rounded-2xl cosmic-card cosmic-card-glow shadow-2xl overflow-hidden"
          >
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Close announcement"
              className="absolute top-3 right-3 z-20 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-black/55 hover:bg-black/75 text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {banner.imageUrl && !imageFailed ? (
              <div className="w-full h-44 bg-slate-100 dark:bg-[#050816] overflow-hidden">
                <img
                  src={banner.imageUrl}
                  referrerPolicy="no-referrer"
                  alt={banner.title}
                  onError={() => setImageFailed(true)}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div className="px-5 pt-5 pb-1 flex items-center gap-2 text-blue-600 dark:text-cyan-300">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-400/25 flex items-center justify-center">
                  <Megaphone className="w-4 h-4" />
                </div>
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Announcement
                </span>
              </div>
            )}

            <div className="p-5 sm:p-6 space-y-3">
              <h2
                id="amp-popup-title"
                className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 pr-6"
              >
                {banner.title}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                {banner.message}
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="min-h-[40px] px-4 py-2 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer"
                >
                  Dismiss
                </button>
                {safeCtaUrl && banner.ctaLabel && (
                  <a
                    href={safeCtaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleDismiss}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 shadow-sm"
                  >
                    <span>{banner.ctaLabel}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
