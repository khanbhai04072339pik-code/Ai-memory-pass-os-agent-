import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  Search,
  ShieldCheck,
  Smartphone,
  Play,
  Lock,
  CheckCircle2,
  Ban,
} from 'lucide-react';
import {
  APP_CATEGORIES,
  UNIVERSAL_APP_REGISTRY,
  type AppRegistryEntry,
} from '../lib/appRegistry';
import {
  getBridgeCapabilities,
  openAndroidAccessibilitySettings,
} from '../lib/androidBridge';
import type { AgentSettings, AppCategory, TargetApp } from '../types';

interface AppControlCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AgentSettings;
  masterAppSwitches?: Record<string, boolean>;
  initialSearchQuery?: string;
  highlightedApp?: TargetApp | null;
  onUpdateSettings: (next: AgentSettings) => Promise<void>;
  onTriggerSampleCommand: (command: string) => void;
}

export const AppControlCenterModal: React.FC<AppControlCenterModalProps> = ({
  isOpen,
  onClose,
  settings,
  masterAppSwitches,
  initialSearchQuery = '',
  highlightedApp = null,
  onUpdateSettings,
  onTriggerSampleCommand,
}) => {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [selectedCategory, setSelectedCategory] = useState<'All' | AppCategory>('All');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const appItemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  React.useEffect(() => {
    if (isOpen) {
      setSearchQuery(initialSearchQuery || '');
      setSelectedCategory('All');
      setSaveError('');
      if (highlightedApp) {
        window.setTimeout(() => {
          appItemRefs.current[highlightedApp]?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }, 160);
      }
    }
  }, [isOpen, initialSearchQuery, highlightedApp]);

  const bridgeCaps = getBridgeCapabilities();

  const totalCount = UNIVERSAL_APP_REGISTRY.length;
  const activeCount = useMemo(
    () =>
      UNIVERSAL_APP_REGISTRY.filter(
        (entry) =>
          masterAppSwitches?.[entry.name] !== false &&
          settings.enabledApps[entry.name] !== false
      ).length,
    [settings.enabledApps, masterAppSwitches]
  );

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return UNIVERSAL_APP_REGISTRY.filter((entry) => {
      const catMatch =
        selectedCategory === 'All' || entry.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.tagline.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.packageName.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory]);

  const handleToggleApp = async (appName: TargetApp) => {
    setIsSaving(true);
    setSaveError('');
    try {
      await onUpdateSettings({
        ...settings,
        enabledApps: {
          ...settings.enabledApps,
          [appName]: settings.enabledApps[appName] === false ? true : false,
        },
      });
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : `Failed to update ${appName} setting.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleBatchToggle = async (targetState: boolean) => {
    setIsSaving(true);
    setSaveError('');
    try {
      const nextMap = { ...settings.enabledApps };
      for (const entry of filteredApps) {
        nextMap[entry.name] = targetState;
      }
      await onUpdateSettings({
        ...settings,
        enabledApps: nextMap,
      });
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Failed to save app toggles to Firestore.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const groupedApps = useMemo(() => {
    const groups = new Map<AppCategory, AppRegistryEntry[]>();
    for (const cat of APP_CATEGORIES) {
      const items = filteredApps.filter((item) => item.category === cat);
      if (items.length > 0) {
        groups.set(cat, items);
      }
    }
    return Array.from(groups.entries());
  }, [filteredApps]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full max-w-3xl max-h-[92dvh] flex flex-col bg-white dark:bg-[#101318] border border-slate-200 dark:border-white/10 rounded-t-3xl sm:rounded-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-[#F4F5F7] truncate">
                    App Control Center ({activeCount}/{totalCount} Active)
                  </h2>
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5">
                  3-Layer API-Free OS Automation (Accessibility + Native Deep Links + Clipboard). Zero external app API keys needed.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close App Control Center"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-[#9CA3AF] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search + Category Controls */}
            <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.06] space-y-3 shrink-0 bg-slate-50/70 dark:bg-[#13161B]/60">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 dark:text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search 58 apps (Zomato, Blinkit, Ola, Amazon, PhonePe...)"
                    className="w-full rounded-xl bg-white dark:bg-[#0B0D10] border border-slate-300 dark:border-white/10 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-[#F4F5F7] placeholder-slate-400 dark:placeholder-[#6B7280] focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isSaving || filteredApps.length === 0}
                    onClick={() => void handleBatchToggle(true)}
                    className="min-h-[38px] px-3 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-500/30 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/20 disabled:opacity-50 cursor-pointer flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Turn Shown ON</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSaving || filteredApps.length === 0}
                    onClick={() => void handleBatchToggle(false)}
                    className="min-h-[38px] px-3 rounded-xl bg-slate-200/70 dark:bg-[#1C2029] border border-slate-300 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-200 dark:hover:bg-[#252A36] disabled:opacity-50 cursor-pointer flex items-center gap-1"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Turn Shown OFF</span>
                  </button>
                </div>
              </div>

              {/* Category Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('All')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    selectedCategory === 'All'
                      ? 'bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10]'
                      : 'bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-[#9CA3AF]'
                  }`}
                >
                  All ({totalCount})
                </button>
                {APP_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      selectedCategory === cat
                        ? 'bg-slate-900 dark:bg-[#F4F5F7] text-white dark:text-[#0B0D10]'
                        : 'bg-white dark:bg-[#0B0D10] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-[#9CA3AF]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* App List */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {saveError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
                  {saveError}
                </div>
              )}
              {bridgeCaps.hasNativeWebViewBridge && !bridgeCaps.accessibilityEnabled && (
                <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-400/30 p-3.5 flex items-center justify-between gap-3">
                  <p className="text-xs text-amber-900 dark:text-amber-200">
                    Android Accessibility Service is currently paused. Grant it to automate clicks &amp; checkout preparation inside enabled apps.
                  </p>
                  <button
                    type="button"
                    onClick={() => openAndroidAccessibilitySettings()}
                    className="min-h-[36px] px-3 rounded-xl bg-amber-400 text-slate-950 text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Enable Bridge
                  </button>
                </div>
              )}

              {groupedApps.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] p-8 text-center">
                  <p className="text-sm text-slate-600 dark:text-[#9CA3AF]">
                    No apps matched &ldquo;{searchQuery}&rdquo;.
                  </p>
                </div>
              ) : (
                groupedApps.map(([category, apps]) => (
                  <section key={category} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                        {category} ({apps.length})
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-[#6B7280]">
                        {apps.filter((a) => settings.enabledApps[a.name] !== false).length} active
                      </span>
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-white/[0.06] rounded-2xl bg-slate-50 dark:bg-[#13161B] border border-slate-200 dark:border-white/[0.08] overflow-hidden">
                      {apps.map((entry) => {
                        const adminLocked = masterAppSwitches?.[entry.name] === false;
                        const enabled = !adminLocked && settings.enabledApps[entry.name] !== false;
                        const isHighlighted = highlightedApp === entry.name;
                        return (
                          <div
                            key={entry.name}
                            ref={(el) => {
                              appItemRefs.current[entry.name] = el;
                            }}
                            className={`px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                              adminLocked ? 'opacity-65' : ''
                            } ${
                              isHighlighted
                                ? 'bg-amber-50/80 dark:bg-amber-500/10 ring-1 ring-inset ring-amber-400/60'
                                : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-medium text-slate-900 dark:text-[#F4F5F7]">
                                  {entry.name}
                                </p>
                                {adminLocked ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-700 dark:text-rose-300 bg-rose-100/80 dark:bg-rose-500/15 px-1.5 py-0.5 rounded">
                                    <Ban className="w-2.5 h-2.5" />
                                    Admin Disabled
                                  </span>
                                ) : entry.requiresCheckoutStop ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-500/15 px-1.5 py-0.5 rounded">
                                    <Lock className="w-2.5 h-2.5" />
                                    Pay-Stop Guard
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-500/15 px-1.5 py-0.5 rounded">
                                    <ShieldCheck className="w-2.5 h-2.5" />
                                    Shielded
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-[#9CA3AF] mt-0.5 truncate">
                                {entry.tagline} ·{' '}
                                <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                                  {entry.nativeScheme}
                                </span>{' '}
                                ·{' '}
                                <span className="font-mono text-[11px] text-slate-400 dark:text-[#6B7280]">
                                  {entry.packageName}
                                </span>
                              </p>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              {enabled && (
                                <button
                                  type="button"
                                  title={entry.sampleCommand}
                                  onClick={() => {
                                    onClose();
                                    onTriggerSampleCommand(entry.sampleCommand);
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#1A1E25] border border-slate-200 dark:border-white/10 text-[11px] font-medium text-slate-700 dark:text-[#D1D5DB] hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                                >
                                  <Play className="w-3 h-3" />
                                  <span className="hidden sm:inline">Run</span>
                                </button>
                              )}
                              <button
                                type="button"
                                role="switch"
                                disabled={adminLocked}
                                aria-checked={enabled}
                                aria-label={`Toggle ${entry.name}`}
                                onClick={() => void handleToggleApp(entry.name)}
                                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                                  adminLocked
                                    ? 'bg-slate-300 dark:bg-[#232732] cursor-not-allowed'
                                    : enabled
                                      ? 'bg-emerald-500 cursor-pointer'
                                      : 'bg-slate-300 dark:bg-[#282E3A] cursor-pointer'
                                }`}
                              >
                                <span
                                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                                    enabled ? 'translate-x-5' : 'translate-x-0'
                                  }`}
                                />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
