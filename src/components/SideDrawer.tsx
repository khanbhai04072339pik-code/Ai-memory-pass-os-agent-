import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlarmClock,
  Bookmark,
  Check,
  ChevronUp,
  Code2,
  Crown,
  Film,
  LogOut,
  Moon,
  Pencil,
  PhoneIncoming,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smartphone,
  SquarePen,
  Sun,
  Trash2,
  WalletCards,
  X,
} from 'lucide-react';
import { PLAN_CATALOG } from '../lib/plans';
import type { ThemeMode } from '../lib/theme';
import { PWAInstallButton } from './PWAInstallButton';
import { RobotMascot } from './RobotMascot';
import type {
  ActiveDrawerSheet,
  ChatSession,
  FeatureKillSwitchConfig,
  UserProfile,
} from '../types';

interface SideDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  chats: ChatSession[];
  activeChatId: string | null;
  theme: ThemeMode;
  undismissedScamCount?: number;
  activeAppCount?: number;
  totalAppCount?: number;
  featureKillSwitch?: FeatureKillSwitchConfig;
  walletCreditsRemaining?: number;
  quotaRemainingLabel?: string;
  onSetTheme: (mode: ThemeMode) => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onRenameChat?: (id: string, newTitle: string) => Promise<void> | void;
  onDeleteChat: (id: string) => void;
  canSaveCurrentChat?: boolean;
  onSaveCurrentChat?: () => Promise<void>;
  onOpenSheet: (sheet: ActiveDrawerSheet) => void;
  onOpenSearchChats?: () => void;
  onSwitchAccount?: () => void;
  onSignOut: () => void;
}

interface ChatGroup {
  label: 'Today' | 'Yesterday' | 'Previous 7 Days' | 'Older';
  items: ChatSession[];
}

function groupChatsChronologically(chats: ChatSession[]): ChatGroup[] {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOf7Days = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const today: ChatSession[] = [];
  const yesterday: ChatSession[] = [];
  const previous7: ChatSession[] = [];
  const older: ChatSession[] = [];

  for (const chat of chats) {
    const ts = chat.updatedAt || chat.createdAt || 0;
    if (ts >= startOfToday) {
      today.push(chat);
    } else if (ts >= startOfYesterday) {
      yesterday.push(chat);
    } else if (ts >= startOf7Days) {
      previous7.push(chat);
    } else {
      older.push(chat);
    }
  }

  const groups: ChatGroup[] = [];
  if (today.length > 0) groups.push({ label: 'Today', items: today });
  if (yesterday.length > 0) groups.push({ label: 'Yesterday', items: yesterday });
  if (previous7.length > 0) groups.push({ label: 'Previous 7 Days', items: previous7 });
  if (older.length > 0) groups.push({ label: 'Older', items: older });
  return groups;
}

export const SideDrawer: React.FC<SideDrawerProps> = ({
  isOpen,
  onClose,
  user,
  chats,
  activeChatId,
  theme,
  undismissedScamCount = 0,
  activeAppCount = 58,
  totalAppCount = 58,
  featureKillSwitch,
  walletCreditsRemaining = 0,
  quotaRemainingLabel,
  onSetTheme,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  canSaveCurrentChat = false,
  onSaveCurrentChat,
  onOpenSheet,
  onOpenSearchChats,
  onSwitchAccount,
  onSignOut,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const profileMenuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [profileMenuOpen]);

  const safeChats = Array.isArray(chats) ? chats : [];

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return safeChats;
    return safeChats.filter((c) => (c?.title || '').toLowerCase().includes(q));
  }, [safeChats, searchQuery]);

  const groupedChats = useMemo(
    () => groupChatsChronologically(filteredChats),
    [filteredChats]
  );

  const initials =
    (user?.name || 'User')
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('') || 'U';

  const planSpec = PLAN_CATALOG[user?.activePlan || 'free'] || PLAN_CATALOG.free;

  const closeOnMobileOnly = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      onClose();
    }
  };

  const handleOpenModule = (sheet: ActiveDrawerSheet) => {
    setProfileMenuOpen(false);
    closeOnMobileOnly();
    onOpenSheet(sheet);
  };

  const commitRename = async () => {
    if (!editingChatId) return;
    const trimmed = editingTitle.trim();
    const targetId = editingChatId;
    setEditingChatId(null);
    if (trimmed && onRenameChat) {
      try {
        await onRenameChat(targetId, trimmed);
      } catch {
        // Rename failure handled non-fatally
      }
    }
  };

  const renderSidebarBody = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full w-full bg-[#eef3fb] dark:bg-[#080d1e] text-slate-900 dark:text-slate-100 border-r border-slate-200/80 dark:border-blue-400/15 select-none">
      {/* Top Action Strip: Brand + New Chat + Search */}
      <div className="p-2.5 space-y-1.5 shrink-0 border-b border-slate-200/70 dark:border-blue-400/10">
        <div className="flex items-center justify-between px-1.5 py-1">
          <div className="flex items-center gap-2 min-w-0">
            <RobotMascot variant="avatar" className="w-7 h-7 shrink-0" />
            <span className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
              AI Memory Pass
            </span>
          </div>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sidebar"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (isMobileDrawer) onClose();
          }}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-gradient-to-r from-blue-600/12 to-cyan-500/12 dark:from-blue-600/20 dark:to-cyan-500/15 border border-blue-500/20 dark:border-cyan-400/25 text-sm font-medium text-slate-900 dark:text-white hover:border-cyan-400/50 flex items-center gap-2.5 transition-all cursor-pointer"
        >
          <SquarePen className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
          <span className="truncate">New chat</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((prev) => {
                const next = !prev;
                if (!next) setSearchQuery('');
                return next;
              });
            }}
            className={`flex-1 min-h-[40px] px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
              searchOpen
                ? 'bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-900 dark:text-white'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06]'
            }`}
          >
            <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            <span className="truncate">Search chats</span>
          </button>

          {onOpenSearchChats && (
            <button
              type="button"
              onClick={() => {
                if (isMobileDrawer) onClose();
                onOpenSearchChats();
              }}
              title="Open full Search Chats workspace"
              className="min-h-[40px] px-2.5 rounded-xl text-[11px] font-medium text-blue-600 dark:text-cyan-400 hover:bg-blue-500/10 cursor-pointer shrink-0 whitespace-nowrap"
            >
              All
            </button>
          )}
        </div>

        {searchOpen && (
          <div className="pt-0.5 px-0.5">
            <div className="flex items-center gap-2 rounded-xl bg-white dark:bg-[#0d152e] border border-slate-200 dark:border-blue-400/20 px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved chats…"
                className="w-full bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {canSaveCurrentChat && onSaveCurrentChat && (
          <button
            type="button"
            onClick={() => {
              void onSaveCurrentChat();
              if (isMobileDrawer) onClose();
            }}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-400/25 hover:bg-amber-500/15 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Save current chat</span>
          </button>
        )}
      </div>

      {/* Middle Scrollable Chronological Chat History */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
        {groupedChats.length === 0 ? (
          <div className="px-3 py-4 text-xs text-[#6e6e80] dark:text-[#8e8ea0] leading-relaxed">
            {searchQuery
              ? 'No matching chats.'
              : 'Start chatting — every conversation, note, hisab, code, and photo automatically saves to your encrypted Firebase cloud.'}
          </div>
        ) : (
          groupedChats.map((group) => (
            <div key={group.label} className="space-y-0.5">
              <p className="px-2.5 pb-1 text-[11px] font-medium text-[#6e6e80] dark:text-[#8e8ea0]">
                {group.label}
              </p>

              {group.items.map((chat) => {
                const isActive = chat.id === activeChatId;
                const isEditing = editingChatId === chat.id;

                if (isEditing) {
                  return (
                    <div
                      key={chat.id}
                      className="flex items-center gap-1 px-2 py-1 rounded-xl bg-black/[0.06] dark:bg-[#2a2a2a]"
                    >
                      <input
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitRename();
                          if (e.key === 'Escape') setEditingChatId(null);
                        }}
                        autoFocus
                        className="flex-1 min-w-0 bg-transparent text-sm text-[#0d0d0d] dark:text-white focus:outline-none py-1 px-1"
                      />
                      <button
                        type="button"
                        onClick={() => void commitRename()}
                        aria-label="Save chat title"
                        className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingChatId(null)}
                        aria-label="Cancel rename"
                        className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#6e6e80] dark:text-[#9b9b9b] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }

                return (
                  <div
                    key={chat.id}
                    className={`group flex items-center gap-0.5 rounded-xl transition-colors ${
                      isActive
                        ? 'bg-blue-500/12 dark:bg-cyan-500/15 border border-blue-500/20 dark:border-cyan-400/25 text-slate-950 dark:text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectChat(chat.id);
                        if (isMobileDrawer) onClose();
                      }}
                      className="flex-1 min-h-[40px] px-2.5 py-2 text-left text-[13.5px] min-w-0 truncate cursor-pointer"
                    >
                      {chat.title}
                    </button>

                    <div className="flex items-center shrink-0 pr-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      {onRenameChat && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingChatId(chat.id);
                            setEditingTitle(chat.title);
                          }}
                          aria-label={`Rename ${chat.title}`}
                          title="Rename"
                          className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteChat(chat.id);
                        }}
                        aria-label={`Delete ${chat.title}`}
                        title="Delete"
                        className="min-h-[34px] min-w-[32px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* Bottom User Profile & Workspace Modules Drawer/Menu */}
      <div
        ref={profileMenuRef}
        className="relative p-2 border-t border-slate-200/80 dark:border-blue-400/15 shrink-0"
      >
        <AnimatePresence>
          {profileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.15 }}
              className="absolute left-2 right-2 bottom-full mb-2 rounded-2xl cosmic-card cosmic-card-glow p-1.5 z-50 max-h-[70dvh] overflow-y-auto"
            >
              <div className="px-2.5 py-2 border-b border-black/[0.06] dark:border-white/[0.08] mb-1">
                <p className="text-xs font-medium text-[#0d0d0d] dark:text-[#ececec] truncate">
                  {user.email || user.phone || user.name}
                </p>
                <p className="text-[11px] text-[#6e6e80] dark:text-[#9b9b9b] mt-0.5 truncate">
                  {planSpec.name} ({planSpec.priceLabel})
                  {walletCreditsRemaining > 0
                    ? ` · +${walletCreditsRemaining} bonus`
                    : ''}
                </p>
              </div>

              <div className="space-y-0.5">
                <button
                  type="button"
                  disabled={featureKillSwitch?.appAutomation58 === false}
                  onClick={() => handleOpenModule('app-control')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between gap-2 cursor-pointer disabled:opacity-45"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Smartphone className="w-4 h-4 text-[#6e6e80] dark:text-[#b4b4b4] shrink-0" />
                    <span className="truncate">58-App Automation Hub</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#6e6e80] dark:text-[#9b9b9b] shrink-0">
                    {featureKillSwitch?.appAutomation58 === false
                      ? 'Paused'
                      : `${activeAppCount}/${totalAppCount}`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={featureKillSwitch?.codeVault === false}
                  onClick={() => handleOpenModule('code-vault')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                >
                  <Code2 className="w-4 h-4 text-[#6e6e80] dark:text-[#b4b4b4] shrink-0" />
                  <span className="truncate">Code Vault</span>
                </button>

                <button
                  type="button"
                  disabled={featureKillSwitch?.mediaVault === false}
                  onClick={() => handleOpenModule('media-vault')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                >
                  <Film className="w-4 h-4 text-[#6e6e80] dark:text-[#b4b4b4] shrink-0" />
                  <span className="truncate">Media Vault</span>
                </button>

                <button
                  type="button"
                  disabled={featureKillSwitch?.autoHisab === false}
                  onClick={() => handleOpenModule('hisab-notes')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                >
                  <WalletCards className="w-4 h-4 text-[#6e6e80] dark:text-[#b4b4b4] shrink-0" />
                  <span className="truncate">Auto-Hisab &amp; Notes</span>
                </button>

                <button
                  type="button"
                  disabled={featureKillSwitch?.callSecretary === false}
                  onClick={() => handleOpenModule('call-shield')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between gap-2 cursor-pointer disabled:opacity-45"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <PhoneIncoming className="w-4 h-4 text-[#6e6e80] dark:text-[#b4b4b4] shrink-0" />
                    <span className="truncate">Call Screening Logs</span>
                  </span>
                  {undismissedScamCount > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-rose-500 shrink-0">
                      {undismissedScamCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={featureKillSwitch?.voiceAlarms === false}
                  onClick={() => handleOpenModule('alarms')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
                >
                  <AlarmClock className="w-4 h-4 text-[#6e6e80] dark:text-[#b4b4b4] shrink-0" />
                  <span className="truncate">Voice Alarms</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenModule('agent-settings')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4 text-[#6e6e80] dark:text-[#b4b4b4] shrink-0" />
                  <span className="truncate">Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenModule('upgrade')}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Crown className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="truncate">Subscription &amp; Quota</span>
                  </span>
                  <span className="text-[11px] font-mono text-[#6e6e80] dark:text-[#9b9b9b] shrink-0">
                    {quotaRemainingLabel ? `${planSpec.name} · ${quotaRemainingLabel}` : planSpec.name}
                  </span>
                </button>
              </div>

              <div className="my-1.5 border-t border-black/[0.06] dark:border-white/[0.08]" />

              <div className="px-1 space-y-1.5">
                <PWAInstallButton variant="drawer" />

                <button
                  type="button"
                  onClick={() => onSetTheme(theme === 'dark' ? 'light' : 'dark')}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    {theme === 'dark' ? (
                      <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <Moon className="w-4 h-4 text-[#6e6e80] shrink-0" />
                    )}
                    <span>
                      {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                    </span>
                  </span>
                </button>

                {onSwitchAccount && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onClose();
                      onSwitchAccount();
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl text-[13px] text-[#0d0d0d] dark:text-[#ececec] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="truncate">Switch Google Account / Admin</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    onClose();
                    onSignOut();
                  }}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl text-[13px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 flex items-center gap-2.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Log out</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <button
          type="button"
          onClick={() => setProfileMenuOpen((v) => !v)}
          aria-expanded={profileMenuOpen}
          className="w-full min-h-[48px] px-2.5 py-2 rounded-xl hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] flex items-center justify-between gap-2.5 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center text-xs font-semibold text-white shrink-0">
              {initials}
            </div>
            <div className="min-w-0 text-left">
              <p className="text-[13.5px] font-medium text-slate-900 dark:text-white truncate leading-tight">
                {user.name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                {user.email || user.phone || `${planSpec.name} · Tools & Vaults`}
              </p>
            </div>
          </div>
          <ChevronUp
            className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform ${
              profileMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar (#171717 in Dark / #f9f9f9 in Light) */}
      <aside
        className={`hidden md:block shrink-0 h-full overflow-hidden transition-[width] duration-200 ease-out ${
          isOpen ? 'w-[260px]' : 'w-0'
        }`}
      >
        <div className="w-[260px] h-full">{renderSidebarBody(false)}</div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onClose}
              className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[82vw] max-w-[300px] h-full"
            >
              {renderSidebarBody(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
