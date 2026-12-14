import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Flame,
  Gamepad2,
  LogOut,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { ConnectivityBanner } from './ConnectivityBanner';
import { ErrorToast } from './ErrorToast';
import { IosLargeHeader } from './IosLargeHeader';
import { NameCountrySheet } from './NameCountrySheet';
import { SkeletonBlock } from './Skeleton';
import { ThemeToggle } from './ThemeToggle';
import { TierBadge } from './TierBadge';
import { computeAverageAccuracy, computePlayerStats } from '../lib/analysis';
import { countryCodeToFlag, getCountryByCode } from '../lib/countries';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { triggerHaptic } from '../lib/haptics';
import {
  createDefaultLeaderboardEntry,
  getPlayerBadges,
  getTierProgress,
  PROVISIONAL_GAMES_REQUIRED,
} from '../lib/leaderboard';
import {
  eraseUserAccountData,
  fetchBlockedUsers,
  fetchGameEvents,
  fetchUserGameHistory,
  unblockUser,
  updateUserNameAndCountry,
} from '../services/firestoreService';
import {
  fetchMyLeaderboardEntry,
  invalidateLeaderboardCache,
  updateLeaderboardVisibility,
} from '../services/leaderboardService';
import type { ThemeMode } from '../hooks/useTheme';
import type {
  GameDocument,
  GameEvent,
  LeaderboardEntry,
  UserBlock,
  UserProfile,
} from '../types/game';

interface ProfileViewProps {
  profile: UserProfile;
  onProfileUpdated: (next: UserProfile) => void;
  onBackHome: () => void;
  onSignOut: () => Promise<void>;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function ProfileView({
  profile,
  onProfileUpdated,
  onBackHome,
  onSignOut,
  theme,
  onToggleTheme,
}: ProfileViewProps) {
  const [blocks, setBlocks] = useState<UserBlock[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(true);
  const [leaderboardEntry, setLeaderboardEntry] = useState<LeaderboardEntry>(() =>
    createDefaultLeaderboardEntry(profile.uid, profile)
  );
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(true);

  const [games, setGames] = useState<GameDocument[]>([]);
  const [averageAccuracy, setAverageAccuracy] = useState<number | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  const [togglingVisibility, setTogglingVisibility] = useState(false);
  const [showEditSheet, setShowEditSheet] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [unblockingUid, setUnblockingUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingBlocks(true);
      setLoadingLeaderboard(true);
      setLoadingStats(true);
      try {
        const [list, lbRes, historyList] = await Promise.all([
          fetchBlockedUsers(profile.uid),
          fetchMyLeaderboardEntry(profile.uid, profile),
          fetchUserGameHistory(profile.uid),
        ]);
        if (!active) return;
        setBlocks(list);
        setLeaderboardEntry(lbRes.entry);
        setGames(historyList);
        setLoadingBlocks(false);
        setLoadingLeaderboard(false);

        const finishedWithEvents = historyList
          .filter(
            (g) =>
              g.status === 'finished' &&
              typeof g.eventCount === 'number' &&
              g.eventCount > 0
          )
          .slice(0, 20);

        const eventResults = await Promise.allSettled(
          finishedWithEvents.map((g) => fetchGameEvents(g.code))
        );
        const pairs: { game: GameDocument; events: GameEvent[] }[] = [];
        for (let i = 0; i < eventResults.length; i++) {
          const res = eventResults[i];
          if (res.status === 'fulfilled') {
            pairs.push({ game: finishedWithEvents[i], events: res.value });
          }
        }
        if (active) {
          setAverageAccuracy(computeAverageAccuracy(pairs, profile.uid));
        }
      } catch (err) {
        if (active) setErrorMsg(getFriendlyErrorMessage(err));
      } finally {
        if (active) {
          setLoadingBlocks(false);
          setLoadingLeaderboard(false);
          setLoadingStats(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [profile]);

  const stats = useMemo(
    () => computePlayerStats(games, profile.uid),
    [games, profile.uid]
  );

  async function handleSaveProfile(name: string, country: string) {
    const updated = await updateUserNameAndCountry({
      uid: profile.uid,
      name,
      country,
    });
    invalidateLeaderboardCache();
    const nextProfile = {
      ...profile,
      name: updated.name,
      country: updated.country,
    };
    onProfileUpdated(nextProfile);
    setLeaderboardEntry((prev) => ({
      ...prev,
      name: updated.name,
      country: updated.country,
    }));
    setShowEditSheet(false);
  }

  async function handleToggleVisibility() {
    if (togglingVisibility) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setTogglingVisibility(true);
    try {
      const nextVisible = !leaderboardEntry.visible;
      const updated = await updateLeaderboardVisibility({
        uid: profile.uid,
        visible: nextVisible,
        profile,
      });
      setLeaderboardEntry(updated);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setTogglingVisibility(false);
    }
  }

  async function handleUnblock(otherUid: string) {
    triggerHaptic(10);
    setErrorMsg(null);
    setUnblockingUid(otherUid);
    try {
      await unblockUser(profile.uid, otherUid);
      setBlocks((prev) => prev.filter((b) => b.uid !== otherUid));
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setUnblockingUid(null);
    }
  }

  async function handleEraseData() {
    if (erasing) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setErasing(true);
    try {
      await eraseUserAccountData(profile.uid);
      await onSignOut();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
      setErasing(false);
    }
  }

  const flag = countryCodeToFlag(profile.country);
  const countryObj = getCountryByCode(profile.country);

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] pb-24">
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <IosLargeHeader
        title="Profil"
        trailing={
          <>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                void onSignOut();
              }}
              aria-label="Se déconnecter"
              className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-card)] border border-[var(--ios-separator)] flex items-center justify-center cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </>
        }
      />

      <main className="max-w-lg mx-auto px-4 pt-1 space-y-4">
        <ConnectivityBanner />

        {/* Identité */}
        <section className="ios-card p-5 space-y-4">
          <div className="flex items-center gap-4">
            <Avatar src={profile.photoUrl} name={profile.name} size="lg" accent="blue" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="font-display text-xl font-bold truncate">
                {flag ? `${flag} ` : ''}
                {profile.name}
              </p>
              <p className="text-xs font-medium text-[var(--ios-label-secondary)] truncate">
                {countryObj ? countryObj.name : 'Pays non défini'}
              </p>
              <p className="text-[11px] text-[var(--ios-label-secondary)] truncate">
                {profile.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setShowEditSheet(true);
            }}
            className="w-full min-h-[46px] rounded-[16px] bg-[var(--ios-card-secondary)]/85 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Edit3 className="w-4 h-4 text-[var(--ios-accent)]" />
            <span>Modifier</span>
          </button>
        </section>

        {/* Statistiques (intégrées dans Profil, grands chiffres) */}
        <section aria-label="Statistiques" className="ios-card p-5 space-y-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ios-label-secondary)]">
            Statistiques
          </span>

          {loadingStats ? (
            <div className="grid grid-cols-3 gap-2.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-18 rounded-[16px]" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-[16px] bg-[var(--ios-bg)] p-3">
                <p className="font-mono text-2xl font-bold tabular-nums text-[var(--ios-success)]">
                  {stats.wins}
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Victoires
                </p>
              </div>
              <div className="rounded-[16px] bg-[var(--ios-bg)] p-3">
                <p className="font-mono text-2xl font-bold tabular-nums text-[var(--ios-danger)]">
                  {stats.losses}
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Défaites
                </p>
              </div>
              <div className="rounded-[16px] bg-[var(--ios-bg)] p-3">
                <p className="font-mono text-2xl font-bold tabular-nums text-[#FF9500]">
                  {stats.draws}
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Nuls
                </p>
              </div>
              <div className="rounded-[16px] bg-[var(--ios-bg)] p-3">
                <p className="font-mono text-2xl font-bold tabular-nums">
                  {stats.winRate}%
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Taux
                </p>
              </div>
              <div className="rounded-[16px] bg-[var(--ios-bg)] p-3">
                <p className="font-mono text-2xl font-bold tabular-nums flex items-center gap-1">
                  <Flame className="w-4 h-4 text-[#FF9500]" />
                  <span>{stats.bestStreak}</span>
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Série
                </p>
              </div>
              <div className="rounded-[16px] bg-[var(--ios-bg)] p-3">
                <p className="font-mono text-2xl font-bold tabular-nums flex items-center gap-1 text-[var(--ios-accent)]">
                  <Sparkles className="w-4 h-4" />
                  <span>{averageAccuracy !== null ? `${averageAccuracy}%` : '—'}</span>
                </p>
                <p className="text-[11px] font-semibold text-[var(--ios-label-secondary)]">
                  Précision
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Classement Elo, visibilité et 4 badges */}
        <section className="ios-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ios-label-secondary)]">
              Classement
            </span>
            {!loadingLeaderboard && (
              <TierBadge
                rating={leaderboardEntry.rating}
                rated={leaderboardEntry.rated}
                size="md"
              />
            )}
          </div>

          {loadingLeaderboard ? (
            <div className="space-y-3">
              <SkeletonBlock className="h-20 rounded-[16px]" />
              <div className="grid grid-cols-2 gap-2.5">
                <SkeletonBlock className="h-22 rounded-[16px]" />
                <SkeletonBlock className="h-22 rounded-[16px]" />
              </div>
            </div>
          ) : (
            (() => {
              const tierProgress = getTierProgress(leaderboardEntry.rating);
              const badges = getPlayerBadges(leaderboardEntry);

              return (
                <div className="space-y-4">
                  <div className="rounded-[16px] bg-[var(--ios-bg)] p-4 space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-3xl font-bold tabular-nums">
                          {leaderboardEntry.rating}
                        </span>
                        <span className="text-xs font-semibold text-[var(--ios-label-secondary)]">
                          Elo · {leaderboardEntry.rated}J
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-[var(--ios-accent)]">
                        {tierProgress.next
                          ? `+${tierProgress.pointsToNext} → ${tierProgress.next.label}`
                          : 'Max'}
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-[var(--ios-card-secondary)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--ios-accent)] transition-all duration-300"
                        style={{ width: `${tierProgress.progressPercent}%` }}
                      />
                    </div>

                    {leaderboardEntry.rated < PROVISIONAL_GAMES_REQUIRED && (
                      <p className="text-[11px] font-mono text-[var(--ios-label-secondary)]">
                        {leaderboardEntry.rated}/{PROVISIONAL_GAMES_REQUIRED} classées
                      </p>
                    )}
                  </div>

                  {/* Switch iOS Apparaître au classement */}
                  <div className="flex items-center justify-between gap-3 rounded-[16px] bg-[var(--ios-bg)] px-4 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {leaderboardEntry.visible ? (
                        <Eye className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
                      ) : (
                        <EyeOff className="w-4 h-4 text-[var(--ios-label-secondary)] shrink-0" />
                      )}
                      <span className="text-sm font-semibold truncate">
                        Apparaître au classement
                      </span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={leaderboardEntry.visible}
                      aria-label="Apparaître au classement"
                      disabled={togglingVisibility}
                      onClick={() => void handleToggleVisibility()}
                      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors cursor-pointer disabled:opacity-50 ${
                        leaderboardEntry.visible
                          ? 'bg-[var(--ios-success)]'
                          : 'bg-[var(--ios-card-secondary)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-6 w-6 rounded-full bg-white shadow-xs transition-transform ${
                          leaderboardEntry.visible ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* 4 Badges */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {badges.map((badge) => {
                      const icon =
                        badge.id === 'champion' ? (
                          <Trophy className="w-4 h-4" />
                        ) : badge.id === 'streak5' ? (
                          <Flame className="w-4 h-4" />
                        ) : badge.id === 'wins10' ? (
                          <Award className="w-4 h-4" />
                        ) : (
                          <Gamepad2 className="w-4 h-4" />
                        );
                      return (
                        <div
                          key={badge.id}
                          className={`rounded-[16px] p-3.5 space-y-1.5 border ${
                            badge.unlocked
                              ? 'border-[#34C759]/35 bg-[#34C759]/10'
                              : 'border-[var(--ios-separator)] bg-[var(--ios-bg)] opacity-75'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`w-8 h-8 rounded-[10px] flex items-center justify-center ${
                                badge.unlocked
                                  ? 'bg-[var(--ios-success)] text-white'
                                  : 'bg-[var(--ios-card-secondary)] text-[var(--ios-label-secondary)]'
                              }`}
                            >
                              {icon}
                            </span>
                            {badge.unlocked && (
                              <CheckCircle2 className="w-4 h-4 text-[var(--ios-success)]" />
                            )}
                          </div>
                          <p className="font-display text-sm font-bold truncate">
                            {badge.label}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--ios-label-secondary)] tabular-nums">
                            {badge.progressText}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()
          )}
        </section>

        {/* Joueurs bloqués */}
        <section className="ios-card p-5 space-y-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ios-label-secondary)]">
            Bloqués
          </span>

          {loadingBlocks ? (
            <SkeletonBlock className="h-14 rounded-[16px]" />
          ) : blocks.length === 0 ? (
            <div className="py-3 text-center space-y-3">
              <div className="w-10 h-10 rounded-[14px] bg-[var(--ios-bg)] text-[var(--ios-label-secondary)] mx-auto flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <p className="text-xs font-semibold text-[var(--ios-label-secondary)]">
                Aucun joueur bloqué
              </p>
              <button
                type="button"
                onClick={onBackHome}
                className="min-h-[44px] px-5 rounded-[14px] bg-[var(--ios-card-secondary)] text-xs font-semibold cursor-pointer"
              >
                Jouer
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--ios-separator)]">
              {blocks.map((b) => (
                <li key={b.uid} className="py-2.5 flex items-center justify-between gap-3">
                  <span className="font-mono text-xs text-[var(--ios-label-secondary)] truncate">
                    {b.uid.slice(0, 8)}…
                  </span>
                  <button
                    type="button"
                    disabled={unblockingUid === b.uid}
                    onClick={() => void handleUnblock(b.uid)}
                    className="min-h-[44px] px-3.5 rounded-[12px] bg-[var(--ios-bg)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <UserCheck className="w-4 h-4 text-[var(--ios-accent)]" />
                    <span>Débloquer</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Effacer mes données */}
        <section className="ios-card p-5 border-[#FF3B30]/30 space-y-3">
          {confirmErase ? (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={erasing}
                onClick={() => setConfirmErase(false)}
                className="min-h-[48px] rounded-[16px] bg-[var(--ios-card-secondary)] font-semibold text-sm cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={erasing}
                onClick={() => void handleEraseData()}
                className="min-h-[48px] rounded-[16px] bg-[var(--ios-danger)] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Confirmer</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setConfirmErase(true);
              }}
              className="w-full min-h-[48px] rounded-[16px] bg-[#FF3B30]/12 text-[var(--ios-danger)] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Effacer mes données</span>
            </button>
          )}
        </section>
      </main>

      <NameCountrySheet
        open={showEditSheet}
        initialName={profile.name}
        initialCountry={profile.country}
        onSave={handleSaveProfile}
        onClose={() => setShowEditSheet(false)}
      />
    </div>
  );
}
