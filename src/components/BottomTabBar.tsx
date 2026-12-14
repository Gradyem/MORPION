import { Award, Gamepad2, History, User } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

export type PrimaryTab = 'home' | 'leaderboard' | 'history' | 'profile';

interface BottomTabBarProps {
  activeTab: PrimaryTab;
  onSelectTab: (tab: PrimaryTab) => void;
}

const TABS: {
  id: PrimaryTab;
  label: string;
  Icon: typeof Gamepad2;
}[] = [
  { id: 'home', label: 'Jouer', Icon: Gamepad2 },
  { id: 'leaderboard', label: 'Classement', Icon: Award },
  { id: 'history', label: 'Historique', Icon: History },
  { id: 'profile', label: 'Profil', Icon: User },
];

export function BottomTabBar({ activeTab, onSelectTab }: BottomTabBarProps) {
  return (
    <nav
      aria-label="Navigation principale"
      className="fixed bottom-0 inset-x-0 z-40 bg-[var(--ios-card)]/85 ios-blur border-t border-[var(--ios-separator)] safe-bottom"
    >
      <div className="max-w-lg mx-auto grid grid-cols-4 h-[56px]">
        {TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (activeTab !== id) {
                  triggerHaptic(10);
                  onSelectTab(id);
                }
              }}
              aria-current={active ? 'page' : undefined}
              aria-label={label}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer select-none ${
                active
                  ? 'text-[var(--ios-accent)]'
                  : 'text-[var(--ios-label-secondary)] hover:text-[var(--ios-label)]'
              }`}
            >
              <Icon className="w-[21px] h-[21px]" strokeWidth={active ? 2.3 : 1.8} />
              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
