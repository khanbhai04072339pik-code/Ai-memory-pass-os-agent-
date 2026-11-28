import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  MoreVertical,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'drawer' | 'auth';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'compact',
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isVivoBrowser,
    isInAppWebView,
    install,
  } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (isInstalled) return null;

  const currentUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuideModal(true);
  };

  const handleCopyUrl = async () => {
    if (!currentUrl) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback ignored safely
    }
  };

  return (
    <>
      {variant === 'drawer' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 text-sm font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-500/15 flex items-center justify-between gap-2 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Smartphone className="w-4 h-4 shrink-0" />
            <span className="truncate">Install Mobile App (PWA)</span>
          </span>
          <Download className="w-4 h-4 shrink-0" />
        </button>
      ) : variant === 'auth' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 text-xs sm:text-sm font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-500/15 flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>
            {isInstallable
              ? 'Install App on Phone (Full-Screen)'
              : 'Add to Vivo / Phone Home Screen'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#161A20] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-800 dark:text-[#F4F5F7] hover:bg-slate-200/70 dark:hover:bg-[#1E232B] flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <Download className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
          <span>Install</span>
        </button>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#12161D] border border-slate-200 dark:border-white/10 p-5 text-slate-900 dark:text-[#F4F5F7] shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold">
                    Install AI Memory Pass
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#9CA3AF]">
                    Works full-screen on Vivo, Android &amp; iPhone
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close install instructions"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInAppWebView && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/25 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                You are inside an in-app browser (WhatsApp / Telegram / Instagram). Tap{' '}
                <MoreVertical className="w-3.5 h-3.5 inline mx-0.5" /> at top-right and choose{' '}
                <strong>Open in Chrome</strong> or <strong>Open in Browser</strong> for full app install &amp; Google Login.
              </div>
            )}

            {isIOS ? (
              <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-[#D1D5DB]">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Tap the <strong>Share</strong> icon{' '}
                    <Share className="w-3.5 h-3.5 inline mx-0.5" /> in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Tap <strong>Add</strong> at the top-right to launch full-screen.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-[#D1D5DB]">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {isVivoBrowser
                      ? 'In Vivo Browser, tap the Menu icon (☰ or ⋮) at the bottom/top bar.'
                      : 'In Chrome or Vivo Browser, tap the Menu icon (⋮ or ☰).'}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Select <strong>Install app</strong> or{' '}
                    <strong>Add to Home screen</strong> (Add Shortcut).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Tap <strong>Install / Add</strong> — AI Memory Pass will open like a native Vivo app.
                  </span>
                </li>
              </ol>
            )}

            {currentUrl && (
              <div className="pt-2 border-t border-slate-200 dark:border-white/[0.08] flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={currentUrl}
                  className="flex-1 min-w-0 rounded-lg bg-slate-100 dark:bg-[#0B0D10] border border-slate-200 dark:border-white/10 px-2.5 py-2 text-xs font-mono text-slate-700 dark:text-[#D1D5DB]"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10] text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="w-full bg-amber-500 text-[#0B0D10] px-4 py-1.5 text-xs font-medium flex items-center justify-center gap-2 shrink-0"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline mode — cached view active. Live AI &amp; cloud sync pause until connected.</span>
    </div>
  );
};
