import { useEffect, useState } from 'react';
import { Cpu, Users, Play, ChevronRight, History as HistoryIcon } from 'lucide-react';
import { fetchUserGameHistory } from '../services/firestoreService';
import { countryCodeToFlag } from '../lib/countries';
import { getTurnModeLabel } from '../lib/timer';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { triggerHaptic } from '../lib/haptics';
import { ConnectivityBanner } from './ConnectivityBanner';
import { ErrorToast } from './ErrorToast';
import { IosLargeHeader } from './IosLargeHeader';
import { PendingBanner } from './PendingBanner';
import { SkeletonList } from './Skeleton';
import { ThemeToggle } from './ThemeToggle';
import type { ThemeMode } from '../hooks/useTheme';
import type { CellValue, GameDocument } from '../types/game';

interface HistoryViewProps {
  uid: string;
  onBackHome: () => void;
  onResumeGame: (game: GameDocument) => void;
  onOpenDetail: (gameCode: string) => void;
  onPlayDefaultAi: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

type HistoryFilter = 'all' | 'ai' | 'multiplayer';

function formatRelativeDate(ts: GameDocument['updatedAt']): string {
  if (!ts) return 'à l’instant';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  }
  if (!date) return 'récemment';

  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'à l’instant';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `il y a ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'hier';
  if (diffDays < 30) return `il y a ${diffDays} j`;
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(date);
}

function MiniBoard3x3({
  board,
  winningLine = [],
}: {
  board: readonly CellValue[];
  winningLine?: readonly number[];
}) {
  return (
    <div
      aria-hidden="true"
      className="w-12 h-12 rounded-[14px] bg-[var(--ios-bg)] border border-[var(--ios-separator)] p-1 grid grid-cols-3 gap-0.5 shrink-0"
    >
      {Array.from({ length: 9 }).map((_, idx) => {
        const cell = board[idx] || '';
        const isWin = winningLine.includes(idx);
        return (
          <div
            key={idx}
            className={`rounded-[3px] flex items-center justify-center text-[9px] font-extrabold leading-none ${
              isWin
                ? cell === 'X'
                  ? 'bg-[#007AFF]/20 text-[var(--ios-accent)]'
                  : 'bg-[#FF3B30]/20 text-[var(--ios-danger)]'
                : cell === 'X'
                ? 'bg-[var(--ios-card)] text-[var(--ios-accent)]'
                : cell === 'O'
                ? 'bg-[var(--ios-card)] text-[var(--ios-danger)]'
                : 'bg-[var(--ios-card)]/60 text-transparent'
            }`}
          >
            {cell}
          </div>
        );
      })}
    </div>
  );
}

export function HistoryView({
  uid,
  onBackHome,
  onResumeGame,
  onOpenDetail,
  onPlayDefaultAi,
  theme,
  onToggleTheme,
}: HistoryViewProps) {
  const [games, setGames] = useState<GameDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState<HistoryFilter>('all');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await fetchUserGameHistory(uid);
        if (active) setGames(list);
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

  const filteredGames = games.filter((g) => {
    if (filter === 'all') return true;
    return g.mode === filter;
  });

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] pb-24">
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <IosLargeHeader
        title="Historique"
        trailing={<ThemeToggle theme={theme} onToggle={onToggleTheme} />}
      />

      <main className="max-w-lg mx-auto px-4 pt-1 space-y-4">
        <ConnectivityBanner />

        <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--ios-card-secondary)]/75 rounded-[16px]">
          {(
            [
              { id: 'all', label: 'Toutes' },
              { id: 'ai', label: 'IA' },
              { id: 'multiplayer', label: 'Amis' },
            ] as const
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setFilter(item.id);
                }}
                className={`min-h-[40px] rounded-[12px] text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                    : 'text-[var(--ios-label-secondary)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <PendingBanner
          message={loading ? 'Chargement de l’historique…' : null}
          onCancel={onBackHome}
        />

        {loading ? (
          <SkeletonList count={5} />
        ) : filteredGames.length === 0 ? (
          <div className="ios-card p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-[16px] bg-[var(--ios-card-secondary)] text-[var(--ios-label-secondary)] mx-auto flex items-center justify-center">
              <HistoryIcon className="w-6 h-6" />
            </div>
            <p className="font-display text-lg font-bold">Aucune partie</p>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onPlayDefaultAi();
              }}
              className="min-h-[48px] px-6 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Jouer</span>
            </button>
          </div>
        ) : (
          <div className="ios-card divide-y divide-[var(--ios-separator)] overflow-hidden">
            {filteredGames.map((game) => {
              const mySymbol = game.playerXId === uid ? 'X' : 'O';
              const opponentName =
                mySymbol === 'X'
                  ? game.mode === 'ai'
                    ? 'IA Minimax'
                    : game.playerOName || 'En attente'
                  : game.playerXName;
              const opponentCountry =
                mySymbol === 'X' ? game.playerOCountry : game.playerXCountry;
              const opponentFlag = countryCodeToFlag(opponentCountry);
              const cadenceLabel =
                typeof game.turnSeconds === 'number' && game.turnSeconds > 0
                  ? getTurnModeLabel(game.turnSeconds)
                  : null;
              const isLegacy = typeof game.eventCount !== 'number';
              const canResume = game.status !== 'finished';

              let outcomeLabel = 'En cours';
              let outcomeBadgeClass =
                'bg-[#007AFF]/12 text-[var(--ios-accent)]';

              if (game.status === 'waiting') {
                outcomeLabel = 'Attente';
                outcomeBadgeClass =
                  'bg-[var(--ios-card-secondary)] text-[var(--ios-label-secondary)]';
              } else if (game.status === 'playing') {
                outcomeLabel = 'En cours';
                outcomeBadgeClass =
                  'bg-[#007AFF]/12 text-[var(--ios-accent)]';
              } else if (game.winner === 'draw') {
                outcomeLabel = 'Égalité';
                outcomeBadgeClass = 'bg-[#FF9500]/15 text-[#FF9500]';
              } else if (game.winner === mySymbol) {
                outcomeLabel = 'Victoire';
                outcomeBadgeClass =
                  'bg-[#34C759]/15 text-[var(--ios-success)]';
              } else {
                outcomeLabel = 'Défaite';
                outcomeBadgeClass =
                  'bg-[#FF3B30]/15 text-[var(--ios-danger)]';
              }

              return (
                <div
                  key={game.code}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    disabled={isLegacy}
                    onClick={() => {
                      if (!isLegacy) {
                        triggerHaptic(10);
                        onOpenDetail(game.code);
                      }
                    }}
                    aria-label={`Partie contre ${opponentName}, ${outcomeLabel}`}
                    className={`flex items-center gap-3 min-w-0 flex-1 text-left ${
                      isLegacy ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <MiniBoard3x3
                      board={game.board}
                      winningLine={game.winningLine}
                    />

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-bold truncate">
                          {opponentFlag ? `${opponentFlag} ` : ''}
                          {opponentName}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${outcomeBadgeClass}`}
                        >
                          {outcomeLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--ios-bg)] text-[var(--ios-label-secondary)] inline-flex items-center gap-1">
                          {game.mode === 'ai' ? (
                            <Cpu className="w-3 h-3" />
                          ) : (
                            <Users className="w-3 h-3" />
                          )}
                          <span>{game.mode === 'ai' ? 'IA' : 'Amis'}</span>
                        </span>
                        {cadenceLabel && (
                          <span className="text-[var(--ios-label-secondary)] font-mono">
                            {cadenceLabel}
                          </span>
                        )}
                        <span className="text-[var(--ios-label-secondary)]">
                          {formatRelativeDate(game.updatedAt)}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {canResume && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(10);
                          onResumeGame(game);
                        }}
                        aria-label={`Reprendre la partie ${game.code}`}
                        className="min-h-[40px] px-3 rounded-full bg-[var(--ios-accent)] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Jouer</span>
                      </button>
                    )}

                    {!isLegacy && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(10);
                          onOpenDetail(game.code);
                        }}
                        aria-label={`Détail de la partie ${game.code}`}
                        className="min-h-[40px] min-w-[32px] text-[var(--ios-label-secondary)] flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
