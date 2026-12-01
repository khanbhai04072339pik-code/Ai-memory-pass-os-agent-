import React from 'react';
import {
  AlarmClock,
  ArrowLeft,
  ChevronRight,
  Code2,
  Crown,
  Film,
  Moon,
  PhoneIncoming,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sun,
  WalletCards,
} from 'lucide-react';
import type { ThemeMode } from '../lib/theme';
import { PWAInstallButton } from './PWAInstallButton';
import type {
  ActiveDrawerSheet,
  FeatureKillSwitchConfig,
  PlanTier,
} from '../types';

interface MoreHubViewProps {
  theme: ThemeMode;
  onSetTheme: (mode: ThemeMode) => void;
  currentPlan: PlanTier;
  chatsCount: number;
  activeAppCount: number;
  totalAppCount: number;
  mediaCount: number;
  codeCount: number;
  hisabCount: number;
  notesCount: number;
  callLogsCount: number;
  undismissedScamCount: number;
  activeAlarmsCount: number;
  featureKillSwitch?: FeatureKillSwitchConfig;
  onOpenSearchChats: () => void;
  onOpenSheet: (sheet: ActiveDrawerSheet) => void;
  onBack: () => void;
}

export const MoreHubView: React.FC<MoreHubViewProps> = ({
  theme,
  onSetTheme,
  currentPlan,
  chatsCount,
  activeAppCount,
  totalAppCount,
  mediaCount,
  codeCount,
  hisabCount,
  notesCount,
  callLogsCount,
  undismissedScamCount,
  activeAlarmsCount,
  featureKillSwitch,
  onOpenSearchChats,
  onOpenSheet,
  onBack,
}) => {
  const tiles: Array<{
    id: string;
    title: string;
    subtitle: string;
    meta: string;
    icon: React.FC<{ className?: string }>;
    accentClass: string;
    paused?: boolean;
    badge?: string;
    onClick: () => void;
  }> = [
    {
      id: 'search-chats',
      title: 'Search Chats',
      subtitle: 'Find past conversations, prompts & saved threads',
      meta: `${chatsCount} chats`,
      icon: Search,
      accentClass: 'text-cyan-500 bg-cyan-500/12 border-cyan-400/25',
      onClick: onOpenSearchChats,
    },
    {
      id: 'app-control',
      title: '58-App Automation',
      subtitle: 'Configure Food, Cab, Shopping, UPI & Social workflows',
      meta: `${activeAppCount}/${totalAppCount} active`,
      icon: Smartphone,
      accentClass: 'text-blue-500 bg-blue-500/12 border-blue-400/25',
      paused: featureKillSwitch?.appAutomation58 === false,
      onClick: () => onOpenSheet('app-control'),
    },
    {
      id: 'media-vault',
      title: 'Media Vault',
      subtitle: 'Cloud photos, videos & audio synced to Storage',
      meta: `${mediaCount} files`,
      icon: Film,
      accentClass: 'text-violet-500 bg-violet-500/12 border-violet-400/25',
      paused: featureKillSwitch?.mediaVault === false,
      onClick: () => onOpenSheet('media-vault'),
    },
    {
      id: 'code-vault',
      title: 'Code Vault',
      subtitle: 'Save, filter, copy & load code snippets anytime',
      meta: `${codeCount} snippets`,
      icon: Code2,
      accentClass: 'text-sky-500 bg-sky-500/12 border-sky-400/25',
      paused: featureKillSwitch?.codeVault === false,
      onClick: () => onOpenSheet('code-vault'),
    },
    {
      id: 'hisab-notes',
      title: 'Auto-Hisab & Notes',
      subtitle: 'Track ₹ income, expenses & personal cloud notes',
      meta: `${hisabCount} hisab · ${notesCount} notes`,
      icon: WalletCards,
      accentClass: 'text-emerald-500 bg-emerald-500/12 border-emerald-400/25',
      paused: featureKillSwitch?.autoHisab === false,
      onClick: () => onOpenSheet('hisab-notes'),
    },
    {
      id: 'call-shield',
      title: 'Call Screening Logs',
      subtitle: 'AI fraud shield, live screener & encrypted transcripts',
      meta: `${callLogsCount} logs`,
      icon: PhoneIncoming,
      accentClass: 'text-rose-500 bg-rose-500/12 border-rose-400/25',
      paused: featureKillSwitch?.callSecretary === false,
      badge: undismissedScamCount > 0 ? `${undismissedScamCount} flagged` : undefined,
      onClick: () => onOpenSheet('call-shield'),
    },
    {
      id: 'alarms',
      title: 'Voice Alarms',
      subtitle: 'Proactive spoken reminders & daily schedules',
      meta: `${activeAlarmsCount} active`,
      icon: AlarmClock,
      accentClass: 'text-amber-500 bg-amber-500/12 border-amber-400/25',
      paused: featureKillSwitch?.voiceAlarms === false,
      onClick: () => onOpenSheet('alarms'),
    },
    {
      id: 'upgrade',
      title: 'Premium Plans',
      subtitle: 'Free ₹0, Pro ₹399 & Ultra Pro ₹599 via Direct UPI',
      meta: `Current: ${currentPlan.toUpperCase()}`,
      icon: Crown,
      accentClass: 'text-amber-500 bg-amber-500/15 border-amber-400/35',
      onClick: () => onOpenSheet('upgrade'),
    },
    {
      id: 'agent-settings',
      title: 'Settings',
      subtitle: 'Theme, 12 Gemini Voices, Android Bridge & Diagnostics',
      meta: 'Preferences',
      icon: SlidersHorizontal,
      accentClass: 'text-indigo-500 bg-indigo-500/12 border-indigo-400/25',
      onClick: () => onOpenSheet('agent-settings'),
    },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full overflow-y-auto px-4 sm:px-6 py-5">
      <div className="max-w-5xl mx-auto w-full space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Chat"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cosmic-card text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white">
                All Modules &amp; Vaults
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Open any dedicated workspace below
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="compact" />
            <button
              type="button"
              onClick={() => onSetTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="min-h-[40px] px-3 py-1.5 rounded-xl cosmic-card text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 flex items-center gap-1.5 cursor-pointer"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-blue-600" />
                  <span>Cosmic Dark</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Workspace Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {tiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                disabled={tile.paused}
                onClick={tile.onClick}
                className={`group rounded-2xl cosmic-card p-4 text-left flex flex-col justify-between gap-3 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:border-cyan-400/50 hover:-translate-y-0.5 ${
                  tile.id === 'upgrade' ? 'cosmic-gold-glow' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${tile.accentClass}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {tile.paused && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300">
                        Paused
                      </span>
                    )}
                    {tile.badge && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-600 dark:text-rose-300 tabular-nums">
                        {tile.badge}
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-400 transition-colors" />
                  </div>
                </div>

                <div>
                  <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                    {tile.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    {tile.subtitle}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{tile.meta}</span>
                  <span className="text-blue-600 dark:text-cyan-400 font-sans font-medium">
                    Open →
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
