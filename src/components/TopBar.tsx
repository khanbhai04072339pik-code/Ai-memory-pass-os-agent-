import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Crown,
  ImagePlus,
  PanelLeft,
  Sparkles,
  SquarePen,
  Zap,
} from 'lucide-react';
import type { ComposerMode, PlanTier } from '../types';

interface TopBarProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  onNewChat: () => void;
  composerMode: ComposerMode;
  onChangeComposerMode: (mode: ComposerMode) => void;
  currentPlan: PlanTier;
  onOpenUpgrade: () => void;
}

const MODE_OPTIONS: Array<{
  id: ComposerMode;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'chat',
    label: 'Memory Pass Auto',
    subtitle: 'Fast streaming + all 58 OS & memory tools',
    icon: Zap,
  },
  {
    id: 'image',
    label: 'Create Image',
    subtitle: 'Generate high-detail images directly in chat',
    icon: ImagePlus,
  },
  {
    id: 'deep',
    label: 'Deep Reasoning',
    subtitle: 'Step-by-step analysis for coding & complex math',
    icon: Sparkles,
  },
];

export const TopBar: React.FC<TopBarProps> = ({
  isSidebarOpen,
  onToggleSidebar,
  onNewChat,
  composerMode,
  onChangeComposerMode,
  currentPlan,
  onOpenUpgrade,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const activeOption =
    MODE_OPTIONS.find((m) => m.id === composerMode) ?? MODE_OPTIONS[0];

  return (
    <header className="sticky top-0 z-30 h-14 w-full bg-white/95 dark:bg-[#212121]/95 backdrop-blur-md px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 transition-colors">
      {/* Left + Center-Left: Sidebar Toggle + Clean Model/Mode Dropdown */}
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Open sidebar'}
          title={isSidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5d5d5d] dark:text-[#b4b4b4] hover:text-[#0d0d0d] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer shrink-0"
        >
          <PanelLeft className="w-5 h-5" />
        </button>

        <div ref={menuRef} className="relative min-w-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="min-h-[40px] px-3 py-1.5 rounded-xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-1.5 text-left transition-colors cursor-pointer min-w-0"
          >
            <span className="font-display text-[15px] sm:text-base font-semibold tracking-tight text-[#0d0d0d] dark:text-[#ececec] whitespace-nowrap truncate">
              {activeOption.label}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#6e6e80] dark:text-[#9b9b9b] shrink-0 transition-transform duration-150 ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute left-0 mt-1.5 w-72 rounded-2xl bg-white dark:bg-[#2f2f2f] border border-black/[0.08] dark:border-white/[0.1] shadow-xl p-1.5 z-50"
            >
              <div className="px-2.5 py-1.5 text-[11px] font-medium text-[#6e6e80] dark:text-[#9b9b9b] flex items-center justify-between">
                <span>Select Mode</span>
                <span className="uppercase">{currentPlan}</span>
              </div>

              <div className="space-y-0.5">
                {MODE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const selected = opt.id === composerMode;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        onChangeComposerMode(opt.id);
                        setMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] px-2.5 py-2 rounded-xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 mt-0.5 text-[#5d5d5d] dark:text-[#d1d5db] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0d0d0d] dark:text-[#ececec] leading-tight">
                            {opt.label}
                          </p>
                          <p className="text-[11px] text-[#6e6e80] dark:text-[#9b9b9b] mt-0.5 leading-snug">
                            {opt.subtitle}
                          </p>
                        </div>
                      </div>
                      {selected && (
                        <Check className="w-4 h-4 text-[#0d0d0d] dark:text-white shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-1.5 pt-1.5 border-t border-black/[0.06] dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenUpgrade();
                  }}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between text-xs font-medium text-[#0d0d0d] dark:text-[#ececec] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>
                      {currentPlan === 'ultra'
                        ? 'Ultra Pro Active'
                        : 'Upgrade to Pro / Ultra'}
                    </span>
                  </span>
                  <span className="text-[11px] text-[#6e6e80] dark:text-[#9b9b9b]">
                    Manage
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Single New Chat Icon Button */}
      <button
        type="button"
        onClick={onNewChat}
        aria-label="New chat"
        title="New chat"
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5d5d5d] dark:text-[#b4b4b4] hover:text-[#0d0d0d] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer shrink-0"
      >
        <SquarePen className="w-5 h-5" />
      </button>
    </header>
  );
};
