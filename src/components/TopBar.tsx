import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Crown,
  PanelLeft,
  Search,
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
  onOpenSearchChats?: () => void;
}

const MODE_OPTIONS: Array<{
  id: ComposerMode;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'chat',
    label: 'Memory Pass AI',
    shortLabel: 'Memory Pass',
    subtitle: 'Fast Hinglish AI, Auto-Hisab, Notes & Alarms',
    icon: Zap,
  },
  {
    id: 'deep',
    label: 'Deep Reasoning',
    shortLabel: 'Deep Think',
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
  onOpenSearchChats,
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

  const planLabel =
    currentPlan === 'ultra' ? 'Ultra' : currentPlan === 'pro' ? 'Pro' : 'Free';

  return (
    <header className="sticky top-0 z-30 h-14 w-full cosmic-glass border-b border-slate-200/80 dark:border-slate-800/80 px-2.5 sm:px-4 flex items-center justify-between gap-2 shrink-0 transition-colors">
      {/* Left: Sidebar Toggle + Mode Switcher */}
      <div className="flex flex-1 items-center gap-1 sm:gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={isSidebarOpen ? 'Collapse sidebar' : 'Open sidebar'}
          title={isSidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer shrink-0"
        >
          <PanelLeft className="w-5 h-5" />
        </button>

        <div ref={menuRef} className="relative flex items-center min-w-0 max-w-full">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="min-h-[44px] max-w-full px-2.5 sm:px-3 py-1.5 rounded-xl hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-1.5 text-left transition-colors cursor-pointer min-w-0 overflow-hidden"
          >
            <span className="font-display text-[15px] sm:text-base font-semibold tracking-tight text-slate-900 dark:text-white truncate min-w-0">
              <span className="sm:hidden">{activeOption.shortLabel}</span>
              <span className="hidden sm:inline">{activeOption.label}</span>
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 dark:text-cyan-400 shrink-0 transition-transform duration-150 ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute left-0 top-full mt-1.5 w-72 max-w-[calc(100vw-20px)] rounded-2xl cosmic-card cosmic-card-glow p-1.5 z-50"
            >
              <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Assistant Mode</span>
                <span className="uppercase font-mono text-blue-600 dark:text-cyan-400">
                  {currentPlan}
                </span>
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
                      className={`w-full min-h-[44px] px-2.5 py-2 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-500/10 dark:bg-cyan-500/12'
                          : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 mt-0.5 text-blue-600 dark:text-cyan-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white leading-tight">
                            {opt.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                            {opt.subtitle}
                          </p>
                        </div>
                      </div>
                      {selected && (
                        <Check className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenUpgrade();
                  }}
                  className="w-full min-h-[44px] px-2.5 py-1.5 rounded-xl hover:bg-amber-500/10 flex items-center justify-between text-xs font-medium text-slate-900 dark:text-white transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>
                      {currentPlan === 'ultra'
                        ? 'Ultra Pro Active'
                        : 'Upgrade to Pro / Ultra'}
                    </span>
                  </span>
                  <span className="text-[11px] text-amber-600 dark:text-amber-300 font-semibold whitespace-nowrap">
                    Manage
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right: Plan Action + Search + New Chat */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenUpgrade}
          aria-label={`Plan: ${planLabel}. Manage subscription`}
          className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            currentPlan === 'ultra' || currentPlan === 'pro'
              ? 'bg-amber-500/12 border-amber-400/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
              : 'bg-blue-600/8 dark:bg-cyan-500/10 border-blue-500/25 dark:border-cyan-400/25 text-blue-700 dark:text-cyan-300 hover:border-blue-500/50'
          }`}
        >
          <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span>{planLabel}</span>
        </button>

        {onOpenSearchChats && (
          <button
            type="button"
            onClick={onOpenSearchChats}
            aria-label="Search chats"
            title="Search chats"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer shrink-0"
          >
            <Search className="w-[18px] h-[18px]" />
          </button>
        )}

        <button
          type="button"
          onClick={onNewChat}
          aria-label="New chat"
          title="New chat"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer shrink-0"
        >
          <SquarePen className="w-[18px] h-[18px]" />
        </button>
      </div>
    </header>
  );
};
