import React from 'react';
import { Cpu, LayoutGrid, MessageSquare, User } from 'lucide-react';

export type BottomNavTab = 'chat' | 'automation' | 'profile' | 'more';

interface BottomNavProps {
  activeTab: BottomNavTab;
  onSelectTab: (tab: BottomNavTab) => void;
  alertBadgeCount?: number;
}

const NAV_ITEMS: Array<{
  id: BottomNavTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'automation', label: 'Automation', icon: Cpu },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'more', label: 'More', icon: LayoutGrid },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  alertBadgeCount = 0,
}) => {
  return (
    <nav
      aria-label="Primary app navigation"
      className="shrink-0 w-full cosmic-glass border-t border-slate-200/80 dark:border-blue-400/15 pb-[env(safe-area-inset-bottom)] z-30"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-4 h-14 px-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const showBadge = item.id === 'more' && alertBadgeCount > 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-all cursor-pointer select-none ${
                isActive
                  ? 'text-blue-600 dark:text-cyan-300'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 w-8 h-0.5 rounded-full bg-gradient-to-r from-blue-500 via-cyan-400 to-violet-500 shadow-[0_0_10px_rgba(34,211,238,0.65)]"
                />
              )}
              <div className="relative">
                <Icon className="w-[19px] h-[19px]" />
                {showBadge && (
                  <span
                    aria-label={`${alertBadgeCount} flagged alerts`}
                    className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums"
                  >
                    {alertBadgeCount > 9 ? '9+' : alertBadgeCount}
                  </span>
                )}
              </div>
              <span className="text-[10.5px] font-medium tracking-tight leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
