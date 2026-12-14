import { Award, Crown, Gem, Medal, Shield, Sparkles } from 'lucide-react';
import { getPlayerTier, PROVISIONAL_GAMES_REQUIRED } from '../lib/leaderboard';
import type { LeaderboardTierId } from '../types/game';

interface TierBadgeProps {
  rating: number;
  rated?: number;
  showProvisional?: boolean;
  size?: 'sm' | 'md';
}

function getTierIcon(tierId: LeaderboardTierId, className: string) {
  switch (tierId) {
    case 'bronze':
      return <Shield className={className} />;
    case 'argent':
      return <Medal className={className} />;
    case 'or':
      return <Award className={className} />;
    case 'platine':
      return <Sparkles className={className} />;
    case 'diamant':
      return <Gem className={className} />;
    case 'maitre':
      return <Crown className={className} />;
  }
}

export function TierBadge({
  rating,
  rated,
  showProvisional = true,
  size = 'sm',
}: TierBadgeProps) {
  const isProvisional =
    showProvisional && typeof rated === 'number' && rated < PROVISIONAL_GAMES_REQUIRED;

  if (isProvisional) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold whitespace-nowrap ${
          size === 'md' ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]'
        }`}
      >
        <Shield className={size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
        <span>Provisoire</span>
      </span>
    );
  }

  const tier = getPlayerTier(rating);
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold whitespace-nowrap ${tier.badgeBgClass} ${tier.colorClass} ${
        size === 'md' ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      {getTierIcon(tier.id, size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3')}
      <span>{tier.label}</span>
    </span>
  );
}
