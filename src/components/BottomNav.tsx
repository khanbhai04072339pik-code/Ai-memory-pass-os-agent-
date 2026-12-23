import React from 'react';
import {
  AlarmClock,
  History,
  MessageSquare,
  User,
  WalletCards,
} from 'lucide-react';

export type BottomNavTab = 'chat' | 'hisab' | 'alarms' | 'history' | 'profile';

interface BottomNavProps {
  activeTab: BottomNavTab;
  onSelectTab: (tab: BottomNavTab) => void;
}

const NAV_ITEMS: Array<{
  id: BottomNavTab;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'hisab', label: 'Hisab', icon: WalletCards },
  { id: 'alarms', label: 'Alarms', icon: AlarmClock },
  { id: 'history', label: 'History', icon: History },
  { id: 'profile', label: 'Profile', icon: User },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
}) => {
  return (
    <nav
      aria-label="Primary app navigation"
      className="shrink-0 w-full cosmic-glass border-t border-slate-200/80 dark:border-slate-800/80 pb-[env(safe-area-inset-bottom)] z-30"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-5 h-14 px-1.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors cursor-pointer select-none ${
                isActive
                  ? 'text-blue-600 dark:text-cyan-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 w-6 h-0.5 rounded-full bg-blue-600 dark:bg-cyan-400"
                />
              )}
              <Icon className="w-[19px] h-[19px]" />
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
