import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  MessageSquare,
  Pencil,
  Search,
  SquarePen,
  Trash2,
  X,
  Check,
} from 'lucide-react';
import type { ChatSession } from '../types';

interface SearchChatsViewProps {
  chats: ChatSession[];
  activeChatId: string | null;
  onSelectChat: (id: string) => void;
  onRenameChat?: (id: string, newTitle: string) => Promise<void> | void;
  onDeleteChat: (id: string) => void;
  onNewChat: () => void;
  onBack: () => void;
}

type TimeFilter = 'all' | 'today' | 'yesterday' | 'week' | 'older';

const RECENT_SEARCH_STORAGE_KEY = 'amp_recent_chat_searches';

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

function getTimeBucket(ts: number): Exclude<TimeFilter, 'all'> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOf7Days = startOfToday - 7 * 24 * 60 * 60 * 1000;
  if (ts >= startOfToday) return 'today';
  if (ts >= startOfYesterday) return 'yesterday';
  if (ts >= startOf7Days) return 'week';
  return 'older';
}

export const SearchChatsView: React.FC<SearchChatsViewProps> = ({
  chats,
  activeChatId,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onNewChat,
  onBack,
}) => {
  const [query, setQuery] = useState('');
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const safeChats = Array.isArray(chats) ? chats : [];

  const saveRecentSearch = (term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    const next = [clean, ...recentSearches.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    setRecentSearches(next);
    try {
      localStorage.setItem(RECENT_SEARCH_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCH_STORAGE_KEY);
    } catch {
      // Ignore storage failures
    }
  };

  const filteredChats = useMemo(() => {
    const q = query.trim().toLowerCase();
    return safeChats.filter((chat) => {
      const ts = chat.updatedAt || chat.createdAt || 0;
      if (timeFilter !== 'all' && getTimeBucket(ts) !== timeFilter) {
        return false;
      }
      if (!q) return true;
      return (chat.title || '').toLowerCase().includes(q);
    });
  }, [safeChats, query, timeFilter]);

  const commitRename = async () => {
    if (!editingChatId) return;
    const trimmed = editingTitle.trim();
    const targetId = editingChatId;
    setEditingChatId(null);
    if (trimmed && onRenameChat) {
      try {
        await onRenameChat(targetId, trimmed);
      } catch {
        // Handled non-fatally
      }
    }
  };

  const FILTER_TABS: Array<{ id: TimeFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: 'week', label: 'Last 7 Days' },
    { id: 'older', label: 'Older' },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full overflow-y-auto px-4 sm:px-6 py-5">
      <div className="max-w-4xl mx-auto w-full space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to workspace"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl cosmic-card text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-semibold text-slate-900 dark:text-white truncate">
                Search Chats
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {filteredChats.length} of {safeChats.length} encrypted conversation(s)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onNewChat}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-[0_4px_16px_rgba(37,99,235,0.3)] hover:opacity-95 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <SquarePen className="w-4 h-4" />
            <span>New Chat</span>
          </button>
        </div>

        {/* Search Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveRecentSearch(query);
          }}
          className="relative"
        >
          <Search className="w-4 h-4 text-cyan-600 dark:text-cyan-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search conversations by topic, app name, or keyword..."
            autoFocus
            className="w-full min-h-[48px] rounded-2xl cosmic-card pl-11 pr-11 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-400 focus:outline-none focus:border-cyan-400/60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search query"
              className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>

        {/* Recent Searches */}
        {recentSearches.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5 font-medium">
                <Clock className="w-3.5 h-3.5 text-cyan-500" />
                <span>Recent Searches</span>
              </span>
              <button
                type="button"
                onClick={clearRecentSearches}
                className="text-[11px] hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {recentSearches.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="min-h-[34px] px-3 py-1 rounded-xl cosmic-card text-xs text-slate-700 dark:text-slate-200 hover:border-cyan-400/50 cursor-pointer"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTimeFilter(tab.id)}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                timeFilter === tab.id
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-sm'
                  : 'cosmic-card text-slate-600 dark:text-slate-300 hover:border-cyan-400/40'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Results */}
        {filteredChats.length === 0 ? (
          <div className="rounded-2xl cosmic-card p-8 text-center space-y-3">
            <MessageSquare className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-500" />
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {query
                ? `No chats found matching "${query}".`
                : 'No chats in this timeframe yet.'}
            </p>
            <button
              type="button"
              onClick={onNewChat}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              Start a Conversation
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredChats.map((chat) => {
              const isActive = chat.id === activeChatId;
              const isEditing = editingChatId === chat.id;
              const dateText = new Date(chat.updatedAt || chat.createdAt || Date.now()).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              });

              if (isEditing) {
                return (
                  <div
                    key={chat.id}
                    className="rounded-2xl cosmic-card cosmic-card-glow p-3.5 flex items-center gap-2"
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
                      className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none px-2 py-1"
                    />
                    <button
                      type="button"
                      onClick={() => void commitRename()}
                      aria-label="Save chat title"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-emerald-500 hover:bg-emerald-500/10 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingChatId(null)}
                      aria-label="Cancel rename"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={chat.id}
                  className={`rounded-2xl cosmic-card p-4 flex items-center justify-between gap-3 transition-all ${
                    isActive
                      ? 'cosmic-card-glow'
                      : 'hover:border-cyan-400/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (query.trim()) saveRecentSearch(query);
                      onSelectChat(chat.id);
                    }}
                    className="flex-1 min-w-0 text-left flex items-start gap-3 cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-xl bg-blue-500/10 dark:bg-cyan-500/15 border border-blue-500/20 dark:border-cyan-400/25 flex items-center justify-center shrink-0 mt-0.5">
                      <MessageSquare className="w-4 h-4 text-blue-600 dark:text-cyan-300" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {chat.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {dateText}
                        {isActive ? ' · Current' : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {onRenameChat && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingChatId(chat.id);
                          setEditingTitle(chat.title);
                        }}
                        aria-label={`Rename ${chat.title}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteChat(chat.id)}
                      aria-label={`Delete ${chat.title}`}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
