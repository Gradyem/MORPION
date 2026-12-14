import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Flame,
  Globe,
  MapPin,
  Minus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BottomSheet } from './BottomSheet';
import { ConnectivityBanner } from './ConnectivityBanner';
import { ErrorToast } from './ErrorToast';
import { IosLargeHeader } from './IosLargeHeader';
import { SkeletonBlock, SkeletonList } from './Skeleton';
import { ThemeToggle } from './ThemeToggle';
import { TierBadge } from './TierBadge';
import { countryCodeToFlag, getCountryByCode } from '../lib/countries';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { triggerHaptic } from '../lib/haptics';
import {
  computeRecentTrend,
  createDefaultLeaderboardEntry,
  PROVISIONAL_GAMES_REQUIRED,
} from '../lib/leaderboard';
import {
  fetchLeaderboardList,
  fetchMyLeaderboardEntry,
  fetchMyLeaderboardRank,
  fetchPlayerRecentRatedGames,
} from '../services/leaderboardService';
import type { ThemeMode } from '../hooks/useTheme';
import type { LeaderboardEntry, RatedGameRecord, UserProfile } from '../types/game';

interface LeaderboardViewProps {
  profile: UserProfile;
  onBackHome: () => void;
  onOpenProfile: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function LeaderboardView({
  profile,
  onBackHome,
  onOpenProfile,
  theme,
  onToggleTheme,
}: LeaderboardViewProps) {
  const [scope, setScope] = useState<'world' | 'country'>('world');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [myEntry, setMyEntry] = useState<LeaderboardEntry>(() =>
    createDefaultLeaderboardEntry(profile.uid, profile)
  );
  const [myRank, setMyRank] = useState<number | null>(null);
  const [myTrend, setMyTrend] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedPlayer, setSelectedPlayer] = useState<LeaderboardEntry | null>(null);
  const [selectedRecent, setSelectedRecent] = useState<RatedGameRecord[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);

  const [pullDistance, setPullDistance] = useState(0);
  const touchStartYRef = useRef<number | null>(null);

  const loadLeaderboard = useCallback(
    async (targetScope: 'world' | 'country', forceRefresh: boolean) => {
      setErrorMsg(null);
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const [{ entry: mine }, list, myRecent] = await Promise.all([
          fetchMyLeaderboardEntry(profile.uid, profile),
          fetchLeaderboardList({
            scope: targetScope,
            country: profile.country,
            forceRefresh,
          }),
          fetchPlayerRecentRatedGames(profile.uid),
        ]);

        setMyEntry(mine);
        setEntries(list);
        setMyTrend(computeRecentTrend(myRecent));

        const rank = await fetchMyLeaderboardRank({
          entry: mine,
          scope: targetScope,
          country: profile.country,
        });
        setMyRank(rank);
      } catch (err) {
        setErrorMsg(getFriendlyErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [profile]
  );

  useEffect(() => {
    void loadLeaderboard(scope, false);
  }, [scope, loadLeaderboard]);

  async function handleSelectPlayer(entry: LeaderboardEntry) {
    triggerHaptic(10);
    setSelectedPlayer(entry);
    setSelectedRecent([]);
    setLoadingRecent(true);
    try {
      const recents = await fetchPlayerRecentRatedGames(entry.uid);
      setSelectedRecent(recents);
    } finally {
      setLoadingRecent(false);
    }
  }

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (typeof window !== 'undefined' && window.scrollY <= 2 && e.touches.length === 1) {
      touchStartYRef.current = e.touches[0].clientY;
    } else {
      touchStartYRef.current = null;
    }
  }

  function handleTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (touchStartYRef.current === null || refreshing) return;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    if (dy > 0 && window.scrollY <= 2) {
      setPullDistance(Math.min(84, Math.round(dy * 0.45)));
    } else {
      setPullDistance(0);
    }
  }

  function handleTouchEnd() {
    if (pullDistance >= 56 && !refreshing) {
      void loadLeaderboard(scope, true);
    }
    touchStartYRef.current = null;
    setPullDistance(0);
  }

  const myCountryObj = getCountryByCode(profile.country);
  const myCountryFlag = countryCodeToFlag(profile.country);

  return (
    <div
      className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] pb-24"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <IosLargeHeader
        title="Classement"
        trailing={
          <>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                void loadLeaderboard(scope, true);
              }}
              disabled={refreshing || loading}
              aria-label="Actualiser le classement"
              className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-card)] border border-[var(--ios-separator)] flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'opacity-50' : ''}`} />
            </button>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </>
        }
      />

      <main className="max-w-lg mx-auto px-4 pt-1 space-y-4">
        <ConnectivityBanner />

        {pullDistance > 12 && (
          <div
            className="flex items-center justify-center gap-2 text-xs font-semibold text-[var(--ios-accent)]"
            style={{ height: `${Math.min(36, pullDistance * 0.45)}px` }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{pullDistance >= 56 ? 'Relâcher' : 'Tirer'}</span>
          </div>
        )}

        {/* Contrôle Monde / Mon pays */}
        <div
          role="tablist"
          aria-label="Portée du classement"
          className="grid grid-cols-2 gap-1 p-1 bg-[var(--ios-card-secondary)]/75 rounded-[16px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'world'}
            onClick={() => {
              triggerHaptic(10);
              setScope('world');
            }}
            className={`min-h-[42px] px-3 rounded-[12px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              scope === 'world'
                ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                : 'text-[var(--ios-label-secondary)]'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>Monde</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={scope === 'country'}
            onClick={() => {
              triggerHaptic(10);
              setScope('country');
            }}
            className={`min-h-[42px] px-3 rounded-[12px] text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer truncate ${
              scope === 'country'
                ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                : 'text-[var(--ios-label-secondary)]'
            }`}
          >
            {myCountryFlag ? (
              <span aria-hidden="true">{myCountryFlag}</span>
            ) : (
              <MapPin className="w-4 h-4" />
            )}
            <span className="truncate">{myCountryObj ? myCountryObj.name : 'Pays'}</span>
          </button>
        </div>

        {/* Ma ligne épinglée */}
        <button
          type="button"
          onClick={() => void handleSelectPlayer(myEntry)}
          className="w-full text-left ios-card border-[var(--ios-accent)]/40 bg-[#007AFF]/8 dark:bg-[#0A84FF]/14 p-4 flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition-transform"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-[42px] h-10 px-2 rounded-[12px] bg-[var(--ios-accent)] text-white font-mono font-bold text-sm flex items-center justify-center tabular-nums shrink-0">
              {myRank !== null ? `#${myRank}` : '—'}
            </div>
            <Avatar
              src={myEntry.photo || profile.photoUrl}
              name={myEntry.name || profile.name}
              size="md"
              accent="blue"
            />
            <div className="min-w-0 space-y-1">
              <p className="font-display font-bold text-sm truncate">
                {countryCodeToFlag(myEntry.country || profile.country)}{' '}
                {myEntry.name || profile.name}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <TierBadge rating={myEntry.rating} rated={myEntry.rated} />
                {myEntry.rated < PROVISIONAL_GAMES_REQUIRED && (
                  <span className="text-[11px] font-mono text-[var(--ios-label-secondary)]">
                    {myEntry.rated}/{PROVISIONAL_GAMES_REQUIRED}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0 space-y-0.5">
            <p className="font-mono text-2xl font-bold tabular-nums">
              {myEntry.rating}
            </p>
            <div className="inline-flex items-center justify-end gap-0.5 text-xs font-mono font-bold tabular-nums">
              {myTrend > 0 ? (
                <span className="text-[var(--ios-success)] flex items-center gap-0.5">
                  <TrendingUp className="w-3.5 h-3.5" />
                  +{myTrend}
                </span>
              ) : myTrend < 0 ? (
                <span className="text-[var(--ios-danger)] flex items-center gap-0.5">
                  <TrendingDown className="w-3.5 h-3.5" />
                  {myTrend}
                </span>
              ) : (
                <span className="text-[var(--ios-label-secondary)] flex items-center gap-0.5">
                  <Minus className="w-3.5 h-3.5" />0
                </span>
              )}
            </div>
          </div>
        </button>

        {/* Liste */}
        {scope === 'country' && !profile.country ? (
          <div className="ios-card p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-[16px] bg-[var(--ios-card-secondary)] text-[var(--ios-label-secondary)] mx-auto flex items-center justify-center">
              <MapPin className="w-6 h-6" />
            </div>
            <p className="font-display text-base font-bold">Pays manquant</p>
            <button
              type="button"
              onClick={onOpenProfile}
              className="min-h-[48px] px-6 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
            >
              Profil
            </button>
          </div>
        ) : loading ? (
          <SkeletonList count={6} />
        ) : entries.length === 0 ? (
          <div className="ios-card p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-[16px] bg-[#FF9500]/15 text-[#FF9500] mx-auto flex items-center justify-center">
              <Trophy className="w-6 h-6" />
            </div>
            <p className="font-display text-base font-bold">Aucun classé</p>
            <button
              type="button"
              onClick={onBackHome}
              className="min-h-[48px] px-6 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
            >
              Jouer
            </button>
          </div>
        ) : (
          <section className="ios-card overflow-hidden">
            <ul className="divide-y divide-[var(--ios-separator)]">
              {entries.map((entry, idx) => {
                const rank = idx + 1;
                const isMe = entry.uid === profile.uid;
                const flag = countryCodeToFlag(entry.country);
                const rankClass =
                  rank === 1
                    ? 'bg-[#FF9500]/20 text-[#FF9500]'
                    : rank === 2
                    ? 'bg-[var(--ios-card-secondary)] text-[var(--ios-label)]'
                    : rank === 3
                    ? 'bg-[#FF3B30]/15 text-[var(--ios-danger)]'
                    : 'bg-[var(--ios-bg)] text-[var(--ios-label-secondary)]';

                return (
                  <li key={entry.uid}>
                    <button
                      type="button"
                      onClick={() => void handleSelectPlayer(entry)}
                      className={`w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer ${
                        isMe ? 'bg-[#007AFF]/8 dark:bg-[#0A84FF]/14' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-[10px] font-mono font-bold text-xs flex items-center justify-center tabular-nums shrink-0 ${rankClass}`}
                        >
                          {rank}
                        </span>
                        <Avatar src={entry.photo} name={entry.name} size="sm" />
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-semibold text-sm truncate">
                            {flag ? `${flag} ` : ''}
                            {entry.name}
                          </p>
                          <div className="flex items-center gap-1.5">
                            <TierBadge
                              rating={entry.rating}
                              rated={entry.rated}
                              showProvisional={false}
                            />
                            <span className="text-[11px] font-mono text-[var(--ios-label-secondary)] tabular-nums">
                              {entry.wins}V/{entry.rated}
                            </span>
                          </div>
                        </div>
                      </div>

                      <span className="font-mono font-bold text-lg tabular-nums shrink-0">
                        {entry.rating}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>

      {/* Feuille de profil joueur au tap */}
      <BottomSheet
        open={Boolean(selectedPlayer)}
        onClose={() => setSelectedPlayer(null)}
        title={
          selectedPlayer
            ? `${countryCodeToFlag(selectedPlayer.country)} ${selectedPlayer.name}`.trim()
            : undefined
        }
      >
        {selectedPlayer && (
          <div className="space-y-4 pt-1">
            <div className="flex items-center justify-between gap-3 ios-card-secondary p-4">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  src={selectedPlayer.photo}
                  name={selectedPlayer.name}
                  size="md"
                  accent="blue"
                />
                <TierBadge
                  rating={selectedPlayer.rating}
                  rated={selectedPlayer.rated}
                  size="md"
                />
              </div>
              <span className="font-mono text-2xl font-bold tabular-nums">
                {selectedPlayer.rating}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-[16px] bg-[#34C759]/12 p-3">
                <p className="font-mono text-2xl font-bold text-[var(--ios-success)] tabular-nums">
                  {selectedPlayer.wins}
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Victoires
                </p>
              </div>
              <div className="rounded-[16px] bg-[var(--ios-bg)] p-3">
                <p className="font-mono text-2xl font-bold tabular-nums">
                  {selectedPlayer.draws}
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Nuls
                </p>
              </div>
              <div className="rounded-[16px] bg-[#FF3B30]/12 p-3">
                <p className="font-mono text-2xl font-bold text-[var(--ios-danger)] tabular-nums">
                  {selectedPlayer.losses}
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Défaites
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[16px] bg-[var(--ios-bg)] border border-[var(--ios-separator)] px-3.5 py-2.5 flex items-center justify-between">
                <Flame className="w-4 h-4 text-[#FF9500]" />
                <span className="font-mono font-bold text-lg tabular-nums">
                  {selectedPlayer.bestStreak}
                </span>
              </div>
              <div className="rounded-[16px] bg-[var(--ios-bg)] border border-[var(--ios-separator)] px-3.5 py-2.5 flex items-center justify-between">
                <Trophy className="w-4 h-4 text-[#FF9500]" />
                <span className="font-mono font-bold text-lg tabular-nums">
                  {selectedPlayer.titles}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ios-label-secondary)]">
                5 derniers
              </p>
              {loadingRecent ? (
                <div className="flex gap-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <SkeletonBlock key={i} className="h-8 w-14 rounded-xl" />
                  ))}
                </div>
              ) : selectedRecent.length === 0 ? (
                <p className="text-xs text-[var(--ios-label-secondary)]">—</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {selectedRecent.map((rec) => {
                    const label =
                      rec.result === 'win' ? 'V' : rec.result === 'draw' ? 'N' : 'D';
                    const deltaLabel = rec.delta >= 0 ? `+${rec.delta}` : `${rec.delta}`;
                    const pillClass =
                      rec.result === 'win'
                        ? 'bg-[#34C759]/15 text-[var(--ios-success)]'
                        : rec.result === 'draw'
                        ? 'bg-[var(--ios-card-secondary)] text-[var(--ios-label)]'
                        : 'bg-[#FF3B30]/15 text-[var(--ios-danger)]';
                    return (
                      <span
                        key={rec.gameId}
                        className={`px-3 py-1.5 rounded-[12px] text-xs font-mono font-bold tabular-nums ${pillClass}`}
                      >
                        {label} {deltaLabel}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
