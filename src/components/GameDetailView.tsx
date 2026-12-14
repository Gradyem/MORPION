import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  SkipBack,
  SkipForward,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Image as ImageIcon,
  Sparkles,
  GitBranch,
  Lock,
  MoreHorizontal,
} from 'lucide-react';
import { Board3x3 } from './Board3x3';
import { BottomSheet } from './BottomSheet';
import { ConnectivityBanner } from './ConnectivityBanner';
import { ErrorToast } from './ErrorToast';
import { PendingBanner } from './PendingBanner';
import { SkeletonBoard } from './Skeleton';
import { ThemeToggle } from './ThemeToggle';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { analyzeGameEvents, type MoveQuality } from '../lib/analysis';
import { exportGameAsPng } from '../lib/exportGame';
import { triggerHaptic } from '../lib/haptics';
import {
  createInitialBoard,
  replay,
  verifyEventHashChain,
  type IntegrityCheckResult,
} from '../lib/replay';
import {
  commitRestoreBatch,
  createBranchAiGame,
  fetchGameByCode,
  fetchGameEvents,
} from '../services/firestoreService';
import type { ThemeMode } from '../hooks/useTheme';
import type { AiLevel, GameDocument, GameEvent } from '../types/game';

interface GameDetailViewProps {
  user: User;
  gameCode: string;
  onBackHistory: () => void;
  onBackHome: () => void;
  onResumeGame: (game: GameDocument) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const BRANCH_AI_LEVELS: { value: AiLevel; label: string }[] = [
  { value: 'easy', label: 'Facile' },
  { value: 'medium', label: 'Moyen' },
  { value: 'hard', label: 'Difficile' },
];

function formatEventTime(ts: GameEvent['createdAt']): string {
  if (!ts) return '';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  }
  if (!date) return '';
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

export function GameDetailView({
  user,
  gameCode,
  onBackHistory,
  onBackHome,
  onResumeGame,
  theme,
  onToggleTheme,
}: GameDetailViewProps) {
  const [game, setGame] = useState<GameDocument | null>(null);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedStep, setSelectedStep] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showBranchSheet, setShowBranchSheet] = useState(false);
  const [branchLevel, setBranchLevel] = useState<AiLevel>('hard');
  const [logExpanded, setLogExpanded] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(true);

  const [consistencyResult, setConsistencyResult] = useState<{
    checked: boolean;
    consistent: boolean;
    diffCells: number[];
  } | null>(null);
  const [integrityResult, setIntegrityResult] = useState<IntegrityCheckResult | null>(null);
  const [isVerifyingIntegrity, setIsVerifyingIntegrity] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setErrorMsg(null);
      setConsistencyResult(null);
      setIntegrityResult(null);
      setExportStatus(null);
      setMenuOpen(false);
      setShowBranchSheet(false);
      try {
        const [loadedGame, loadedEvents] = await Promise.all([
          fetchGameByCode(gameCode),
          fetchGameEvents(gameCode),
        ]);
        if (!active) return;
        setGame(loadedGame);
        setEvents(loadedEvents);
        setSelectedStep(loadedEvents.length);
        if (
          loadedGame?.aiLevel === 'easy' ||
          loadedGame?.aiLevel === 'medium' ||
          loadedGame?.aiLevel === 'hard'
        ) {
          setBranchLevel(loadedGame.aiLevel);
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
  }, [gameCode]);

  const replayResult = useMemo(() => {
    if (events.length === 0) {
      return {
        board: createInitialBoard(),
        turn: 'X' as const,
        winner: '' as const,
        winningLine: [] as number[],
        moveCount: 0,
        status: 'playing' as const,
        history: [],
      };
    }
    try {
      return replay(events);
    } catch {
      return null;
    }
  }, [events]);

  const analysis = useMemo(() => {
    if (!replayResult || events.length === 0) return null;
    try {
      return analyzeGameEvents(events);
    } catch {
      return null;
    }
  }, [events, replayResult]);

  useEffect(() => {
    if (!isAutoPlaying) return;
    if (selectedStep >= events.length) {
      setIsAutoPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSelectedStep((s) => {
        const next = Math.min(events.length, s + 1);
        if (next >= events.length) setIsAutoPlaying(false);
        return next;
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [isAutoPlaying, selectedStep, events.length]);

  function handleCheckConsistency() {
    triggerHaptic(10);
    setMenuOpen(false);
    if (!game || !replayResult) return;
    const diffCells: number[] = [];
    for (let i = 0; i < 9; i++) {
      if (replayResult.board[i] !== game.board[i]) {
        diffCells.push(i + 1);
      }
    }
    setConsistencyResult({
      checked: true,
      consistent: diffCells.length === 0,
      diffCells,
    });
  }

  async function handleVerifyIntegrity() {
    triggerHaptic(10);
    setMenuOpen(false);
    if (!game) return;
    setErrorMsg(null);
    setIsVerifyingIntegrity(true);
    try {
      const result = await verifyEventHashChain(game.code, events);
      setIntegrityResult(result);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setIsVerifyingIntegrity(false);
    }
  }

  async function handleConfirmBranch() {
    if (!game || Boolean(pendingMessage)) return;
    triggerHaptic(10);
    setIsAutoPlaying(false);
    setErrorMsg(null);
    setShowBranchSheet(false);
    setPendingMessage('Création de la branche…');
    try {
      const branched = await createBranchAiGame({
        user,
        parentGame: game,
        events,
        branchFromIndex: selectedStep,
        aiLevel: branchLevel,
      });
      onResumeGame(branched);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setPendingMessage(null);
    }
  }

  async function handleExportPng() {
    triggerHaptic(10);
    setMenuOpen(false);
    if (!game) return;
    setErrorMsg(null);
    setExportStatus(null);
    try {
      const mode = await exportGameAsPng(game);
      setExportStatus(mode === 'shared' ? 'Image partagée.' : 'Image enregistrée.');
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    }
  }

  async function handleRestoreState() {
    if (!game || Boolean(pendingMessage)) return;
    triggerHaptic(10);
    setMenuOpen(false);
    setIsAutoPlaying(false);
    setErrorMsg(null);
    setPendingMessage('Restauration…');
    try {
      const { nextGame, event } = await commitRestoreBatch({
        game,
        events,
        restoreToIndex: selectedStep,
        currentUid: user.uid,
      });
      const updatedEvents = [...events, event];
      setGame(nextGame);
      setEvents(updatedEvents);
      setSelectedStep(updatedEvents.length);
      setConsistencyResult(null);
      setIntegrityResult(null);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setPendingMessage(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] p-4 flex flex-col items-center justify-center gap-5">
        <SkeletonBoard />
      </div>
    );
  }

  if (!game) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] flex items-center justify-center p-4">
        <div className="w-full max-w-sm ios-card p-6 text-center space-y-4">
          <p className="font-display text-lg font-bold">Partie introuvable</p>
          <button
            type="button"
            onClick={onBackHistory}
            className="w-full min-h-[48px] rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
          >
            Historique
          </button>
        </div>
      </div>
    );
  }

  const isLegacy = typeof game.eventCount !== 'number';
  const currentEntry =
    selectedStep > 0 && replayResult ? replayResult.history[selectedStep - 1] : null;
  const displayedBoard = currentEntry ? currentEntry.board : createInitialBoard();
  const displayedWinner = currentEntry ? currentEntry.winner : '';
  const displayedWinningLine = currentEntry ? currentEntry.winningLine : [];

  const currentMoveAnalysis =
    showAnalysis && selectedStep > 0 && analysis
      ? analysis.moves.find((m) => m.eventIndex === selectedStep) || null
      : null;

  const qualityColorClass = (q: MoveQuality) =>
    q === 'Excellent'
      ? 'text-[var(--ios-success)]'
      : q === 'Imprécision'
      ? 'text-[#FF9500]'
      : 'text-[var(--ios-danger)]';

  const canRestoreHere =
    !isLegacy &&
    game.status === 'playing' &&
    selectedStep < events.length &&
    (game.mode === 'ai' || game.playerXId === user.uid);

  const canBranchHere =
    !isLegacy &&
    displayedWinner === '' &&
    displayedBoard.some((c) => c === '');

  const isBusy = Boolean(pendingMessage) || isVerifyingIntegrity;

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] pb-10 flex flex-col">
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <header className="sticky top-0 z-30 bg-[var(--ios-bg)]/85 ios-blur border-b border-[var(--ios-separator)] safe-top">
        <div className="max-w-lg mx-auto px-3 h-12 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onBackHistory();
            }}
            aria-label="Retour à l'historique"
            className="min-h-[44px] px-2 rounded-full text-[var(--ios-accent)] font-semibold text-sm flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
            <span>Historique</span>
          </button>

          <span className="font-mono text-sm font-bold tracking-wider truncate">
            {game.code}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            {!isLegacy && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  triggerHaptic(10);
                  setMenuOpen(true);
                }}
                aria-label="Menu d'actions"
                className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-card)] border border-[var(--ios-separator)] flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="w-full max-w-lg mx-auto px-4 pt-4 space-y-4">
        <ConnectivityBanner />
        <PendingBanner message={pendingMessage} onCancel={onBackHome} />

        {game.branchOfGameId && (
          <div className="ios-card px-4 py-2.5 text-xs font-semibold text-[var(--ios-accent)] flex items-center gap-2">
            <GitBranch className="w-4 h-4 shrink-0" />
            <span>
              Branche de {game.branchOfGameId} · #{game.branchFromIndex ?? 0}
            </span>
          </div>
        )}

        {isLegacy ? (
          <div className="ios-card p-8 text-center space-y-2">
            <p className="font-display text-lg font-bold">Ancienne partie</p>
            <p className="text-xs text-[var(--ios-label-secondary)]">
              Aucun journal d&apos;événements.
            </p>
          </div>
        ) : (
          <>
            {/* Indicateur d'étape minimal */}
            <div className="text-center space-y-1">
              <p className="font-mono text-sm font-bold tabular-nums">
                {selectedStep} / {events.length}
              </p>
              {currentMoveAnalysis && (
                <p className="text-xs font-semibold">
                  <span className={qualityColorClass(currentMoveAnalysis.quality)}>
                    {currentMoveAnalysis.quality}
                  </span>
                  {currentMoveAnalysis.bestMissedCell !== null && (
                    <span className="text-[#FF9500]">
                      {' '}
                      · Case {currentMoveAnalysis.bestMissedCell + 1}
                    </span>
                  )}
                </p>
              )}
            </div>

            {/* Plateau centré */}
            <Board3x3
              board={displayedBoard}
              onCellClick={() => {}}
              disabled={true}
              winningLine={displayedWinningLine}
              winner={displayedWinner}
              highlightCell={currentMoveAnalysis?.bestMissedCell ?? null}
            />

            {/* Rangée de 5 icônes de lecture */}
            <div className="ios-card p-2 grid grid-cols-5 gap-1.5">
              <button
                type="button"
                disabled={selectedStep <= 0}
                onClick={() => {
                  triggerHaptic(10);
                  setIsAutoPlaying(false);
                  setSelectedStep(0);
                }}
                aria-label="Début"
                className="min-h-[46px] rounded-[14px] hover:bg-[var(--ios-bg)] disabled:opacity-35 flex items-center justify-center cursor-pointer"
              >
                <SkipBack className="w-5 h-5" />
              </button>

              <button
                type="button"
                disabled={selectedStep <= 0}
                onClick={() => {
                  triggerHaptic(10);
                  setIsAutoPlaying(false);
                  setSelectedStep((s) => Math.max(0, s - 1));
                }}
                aria-label="Précédent"
                className="min-h-[46px] rounded-[14px] hover:bg-[var(--ios-bg)] disabled:opacity-35 flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                disabled={events.length === 0}
                onClick={() => {
                  triggerHaptic(10);
                  if (!isAutoPlaying && selectedStep >= events.length) {
                    setSelectedStep(0);
                  }
                  setIsAutoPlaying((p) => !p);
                }}
                aria-label={isAutoPlaying ? 'Pause' : 'Lecture'}
                className="min-h-[46px] rounded-[14px] bg-[var(--ios-accent)] text-white disabled:opacity-35 flex items-center justify-center cursor-pointer"
              >
                {isAutoPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              </button>

              <button
                type="button"
                disabled={selectedStep >= events.length}
                onClick={() => {
                  triggerHaptic(10);
                  setIsAutoPlaying(false);
                  setSelectedStep((s) => Math.min(events.length, s + 1));
                }}
                aria-label="Suivant"
                className="min-h-[46px] rounded-[14px] hover:bg-[var(--ios-bg)] disabled:opacity-35 flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              <button
                type="button"
                disabled={selectedStep >= events.length}
                onClick={() => {
                  triggerHaptic(10);
                  setIsAutoPlaying(false);
                  setSelectedStep(events.length);
                }}
                aria-label="Fin"
                className="min-h-[46px] rounded-[14px] hover:bg-[var(--ios-bg)] disabled:opacity-35 flex items-center justify-center cursor-pointer"
              >
                <SkipForward className="w-5 h-5" />
              </button>
            </div>

            {game.status === 'playing' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  triggerHaptic(10);
                  onResumeGame(game);
                }}
                className="w-full min-h-[48px] rounded-[18px] bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Reprendre</span>
              </button>
            )}

            {/* Résultats de vérification / export */}
            {consistencyResult && (
              <div
                role="status"
                className={`ios-card px-4 py-3 text-xs font-semibold flex items-center gap-2.5 ${
                  consistencyResult.consistent
                    ? 'text-[var(--ios-success)]'
                    : 'text-[var(--ios-danger)]'
                }`}
              >
                {consistencyResult.consistent ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Cohérent avec le replay</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Écart sur {consistencyResult.diffCells.join(', ')}</span>
                  </>
                )}
              </div>
            )}

            {integrityResult && (
              <div
                role="status"
                className={`ios-card px-4 py-3 text-xs font-semibold flex items-center gap-2.5 ${
                  integrityResult.valid
                    ? 'text-[var(--ios-success)]'
                    : 'text-[var(--ios-danger)]'
                }`}
              >
                {integrityResult.valid ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Intégrité vérifiée ({integrityResult.total})</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Rupture à l&apos;événement {integrityResult.brokenAtIndex}</span>
                  </>
                )}
              </div>
            )}

            {exportStatus && (
              <p className="text-xs font-semibold text-center text-[var(--ios-success)]">
                {exportStatus}
              </p>
            )}

            {/* Analyse Minimax */}
            {showAnalysis && analysis && analysis.moves.length > 0 && (
              <div className="ios-card p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--ios-label-secondary)] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--ios-accent)]" />
                    <span>Analyse</span>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-[14px] bg-[var(--ios-bg)] p-3">
                    <p className="text-xs font-semibold text-[var(--ios-accent)] truncate">
                      X · {game.playerXName}
                    </p>
                    <p className="font-mono text-2xl font-bold tabular-nums mt-0.5">
                      {analysis.accuracyX !== null ? `${analysis.accuracyX}%` : '—'}
                    </p>
                  </div>
                  <div className="rounded-[14px] bg-[var(--ios-bg)] p-3">
                    <p className="text-xs font-semibold text-[var(--ios-danger)] truncate">
                      O · {game.playerOName || 'IA'}
                    </p>
                    <p className="font-mono text-2xl font-bold tabular-nums mt-0.5">
                      {analysis.accuracyO !== null ? `${analysis.accuracyO}%` : '—'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Journal repliable */}
            <div className="ios-card overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setLogExpanded((e) => !e);
                }}
                aria-expanded={logExpanded}
                className="w-full min-h-[50px] px-4 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="font-display text-sm font-bold">
                  Journal ({events.length})
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[var(--ios-label-secondary)] transition-transform ${
                    logExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {logExpanded && (
                <div className="border-t border-[var(--ios-separator)] px-3 py-2">
                  {events.length === 0 ? (
                    <p className="text-xs text-[var(--ios-label-secondary)] py-2 text-center">
                      Aucun événement.
                    </p>
                  ) : (
                    <ul className="max-h-[300px] overflow-y-auto divide-y divide-[var(--ios-separator)]">
                      {events.map((evt) => {
                        const active = selectedStep === evt.index;
                        const timeStr = formatEventTime(evt.createdAt);
                        const moveEval = analysis?.moves.find((m) => m.eventIndex === evt.index);
                        const label =
                          evt.type === 'restore'
                            ? `#${evt.index} Restauration → #${evt.restoreToIndex}`
                            : `#${evt.index} ${evt.player} · case ${evt.cell + 1}`;

                        return (
                          <li key={evt.index}>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(10);
                                setIsAutoPlaying(false);
                                setSelectedStep(evt.index);
                              }}
                              aria-current={active ? 'step' : undefined}
                              className={`w-full px-2.5 py-2.5 rounded-[12px] text-xs flex items-center justify-between gap-2 cursor-pointer text-left ${
                                active
                                  ? 'bg-[#007AFF]/12 text-[var(--ios-accent)] font-bold'
                                  : 'text-[var(--ios-label)]'
                              }`}
                            >
                              <span className="truncate font-mono tabular-nums">
                                {label}
                                {timeStr ? ` · ${timeStr}` : ''}
                              </span>
                              {moveEval ? (
                                <span
                                  className={`text-[11px] font-semibold shrink-0 ${qualityColorClass(
                                    moveEval.quality
                                  )}`}
                                >
                                  {moveEval.quality}
                                </span>
                              ) : (
                                evt.type === 'restore' && (
                                  <RotateCcw className="w-3.5 h-3.5 text-[#FF9500] shrink-0" />
                                )
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* Menu "…" regroupant Restaurer, Et si ?, Intégrité, Cohérence, Analyse, Exporter */}
      <BottomSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Actions"
      >
        <div className="space-y-2 pt-1">
          {canRestoreHere && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleRestoreState()}
              className="w-full min-h-[50px] px-4 rounded-[16px] bg-[#FF9500]/15 text-[#FF9500] text-sm font-semibold flex items-center gap-3 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Restaurer (tour {selectedStep})</span>
            </button>
          )}

          {canBranchHere && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setMenuOpen(false);
                setIsAutoPlaying(false);
                setShowBranchSheet(true);
              }}
              className="w-full min-h-[50px] px-4 rounded-[16px] bg-[var(--ios-bg)] text-sm font-semibold flex items-center gap-3 cursor-pointer"
            >
              <GitBranch className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
              <span>Et si ?</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleVerifyIntegrity()}
            className="w-full min-h-[50px] px-4 rounded-[16px] bg-[var(--ios-bg)] text-sm font-semibold flex items-center gap-3 cursor-pointer"
          >
            <Lock className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
            <span>Vérifier l&apos;intégrité</span>
          </button>

          <button
            type="button"
            disabled={!replayResult}
            onClick={handleCheckConsistency}
            className="w-full min-h-[50px] px-4 rounded-[16px] bg-[var(--ios-bg)] text-sm font-semibold flex items-center gap-3 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4 text-[var(--ios-success)] shrink-0" />
            <span>Vérifier la cohérence</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setShowAnalysis((s) => !s);
              setMenuOpen(false);
            }}
            className="w-full min-h-[50px] px-4 rounded-[16px] bg-[var(--ios-bg)] text-sm font-semibold flex items-center justify-between gap-3 cursor-pointer"
          >
            <span className="flex items-center gap-3">
              <Sparkles className="w-4 h-4 text-[#FF9500] shrink-0" />
              <span>Analyse</span>
            </span>
            <span className="text-xs text-[var(--ios-label-secondary)]">
              {showAnalysis ? 'Activée' : 'Masquée'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPng()}
            className="w-full min-h-[50px] px-4 rounded-[16px] bg-[var(--ios-bg)] text-sm font-semibold flex items-center gap-3 cursor-pointer"
          >
            <ImageIcon className="w-4 h-4 text-[var(--ios-accent)] shrink-0" />
            <span>Exporter</span>
          </button>
        </div>
      </BottomSheet>

      {/* Feuille Et si ? */}
      <BottomSheet
        open={showBranchSheet}
        onClose={() => setShowBranchSheet(false)}
        title={`Et si ? · Tour ${selectedStep}`}
      >
        <div className="space-y-4 pt-1">
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[var(--ios-card-secondary)]/75 rounded-[16px]">
            {BRANCH_AI_LEVELS.map((opt) => {
              const active = branchLevel === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setBranchLevel(opt.value);
                  }}
                  className={`min-h-[44px] rounded-[12px] text-sm font-semibold cursor-pointer ${
                    active
                      ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                      : 'text-[var(--ios-label-secondary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleConfirmBranch()}
            className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] disabled:opacity-50 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            <GitBranch className="w-4 h-4" />
            <span>Jouer</span>
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
