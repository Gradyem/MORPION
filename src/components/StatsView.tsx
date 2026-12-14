import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Flame,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { ConnectivityBanner } from './ConnectivityBanner';
import { ErrorToast } from './ErrorToast';
import { PendingBanner } from './PendingBanner';
import { SkeletonList } from './Skeleton';
import { ThemeToggle } from './ThemeToggle';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { computeAverageAccuracy, computePlayerStats } from '../lib/analysis';
import { fetchGameEvents, fetchUserGameHistory } from '../services/firestoreService';
import type { ThemeMode } from '../hooks/useTheme';
import type { GameDocument, GameEvent } from '../types/game';

interface StatsViewProps {
  uid: string;
  onBackHome: () => void;
  onPlayDefaultAi: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function StatsView({
  uid,
  onBackHome,
  onPlayDefaultAi,
  theme,
  onToggleTheme,
}: StatsViewProps) {
  const [games, setGames] = useState<GameDocument[]>([]);
  const [averageAccuracy, setAverageAccuracy] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await fetchUserGameHistory(uid);
        if (!active) return;
        setGames(list);

        const finishedWithEvents = list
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
          setAverageAccuracy(computeAverageAccuracy(pairs, uid));
        }
      } catch (err) {
        if (active) setErrorMsg(getFriendlyErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [uid]);

  const stats = useMemo(() => computePlayerStats(games, uid), [games, uid]);

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex flex-col safe-bottom">
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <header className="sticky top-0 z-30 bg-[var(--ios-bg)]/85 ios-blur border-b border-[var(--ios-separator)] safe-top">
        <div className="w-full max-w-lg mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackHome}
            className="min-h-[44px] px-2 -ml-2 rounded-full text-[var(--ios-accent)] font-semibold text-sm flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Accueil</span>
          </button>

          <h1 className="font-display text-base font-bold flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[var(--ios-accent)]" />
            <span>Statistiques</span>
          </h1>

          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
      </header>

      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-5 space-y-4">
        <ConnectivityBanner />
        <PendingBanner
          message={loading ? 'Calcul de vos statistiques…' : null}
          onCancel={onBackHome}
        />

        {loading ? (
          <SkeletonList count={3} />
        ) : stats.totalFinished === 0 ? (
          <div className="ios-card p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-[14px] bg-[var(--ios-bg)] text-[var(--ios-label-secondary)] mx-auto flex items-center justify-center">
              <BarChart3 className="w-6 h-6" />
            </div>
            <p className="font-display text-lg font-bold">
              Aucune partie terminée
            </p>
            <p className="text-sm text-[var(--ios-label-secondary)] max-w-sm mx-auto">
              Terminez au moins une partie contre l&apos;IA ou en multijoueur.
            </p>
            <button
              type="button"
              onClick={onPlayDefaultAi}
              className="min-h-[48px] px-6 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm inline-flex items-center justify-center cursor-pointer"
            >
              Jouer contre l&apos;IA
            </button>
          </div>
        ) : (
          <section
            aria-label="Indicateurs principaux"
            className="grid grid-cols-2 gap-3"
          >
            <div className="ios-card p-4 space-y-1">
              <p className="text-xs font-medium text-[var(--ios-label-secondary)]">
                Victoires
              </p>
              <p className="font-mono text-3xl font-bold tabular-nums text-[var(--ios-accent)]">
                {stats.wins}
              </p>
            </div>

            <div className="ios-card p-4 space-y-1">
              <p className="text-xs font-medium text-[var(--ios-label-secondary)]">
                Défaites
              </p>
              <p className="font-mono text-3xl font-bold tabular-nums text-[var(--ios-danger)]">
                {stats.losses}
              </p>
            </div>

            <div className="ios-card p-4 space-y-1">
              <p className="text-xs font-medium text-[var(--ios-label-secondary)]">
                Nuls
              </p>
              <p className="font-mono text-3xl font-bold tabular-nums text-amber-500">
                {stats.draws}
              </p>
            </div>

            <div className="ios-card p-4 space-y-1">
              <p className="text-xs font-medium text-[var(--ios-label-secondary)] flex items-center gap-1">
                <Trophy className="w-3.5 h-3.5 text-[var(--ios-accent)]" />
                <span>Taux de victoire</span>
              </p>
              <p className="font-mono text-3xl font-bold tabular-nums">
                {stats.winRate}%
              </p>
            </div>

            <div className="ios-card p-4 space-y-1">
              <p className="text-xs font-medium text-[var(--ios-label-secondary)] flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-amber-500" />
                <span>Meilleure série</span>
              </p>
              <p className="font-mono text-3xl font-bold tabular-nums">
                {stats.bestStreak}
              </p>
            </div>

            <div className="ios-card p-4 space-y-1">
              <p className="text-xs font-medium text-[var(--ios-label-secondary)] flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-[var(--ios-success)]" />
                <span>Précision moyenne</span>
              </p>
              <p className="font-mono text-3xl font-bold tabular-nums text-[var(--ios-success)]">
                {averageAccuracy !== null ? `${averageAccuracy}%` : '—'}
              </p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
