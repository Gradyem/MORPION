import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  ChevronLeft,
  Cpu,
  RotateCcw,
  Volume2,
  VolumeX,
  Trophy,
  Handshake,
  History,
  Flag,
  Hourglass,
  Home,
} from 'lucide-react';
import { Board3x3 } from './Board3x3';
import { Avatar } from './Avatar';
import { BottomSheet } from './BottomSheet';
import { ConnectivityBanner } from './ConnectivityBanner';
import { CountdownAvatarRing } from './CountdownAvatarRing';
import { ErrorToast } from './ErrorToast';
import { PendingBanner } from './PendingBanner';
import { SkeletonBoard, SkeletonBlock } from './Skeleton';
import { ThemeToggle } from './ThemeToggle';
import { countryCodeToFlag } from '../lib/countries';
import { db, getFriendlyErrorMessage, handleFirestoreError, OperationType } from '../lib/firebase';
import { getAiMoveByLevel, playMoveSound, playOutcomeSound } from '../lib/gameLogic';
import { triggerHaptic } from '../lib/haptics';
import {
  computeTurnClock,
  evaluateTurnTimeoutEligibility,
  getTurnModeLabel,
} from '../lib/timer';
import {
  commitMoveBatch,
  commitTimeoutOutcome,
  forfeitGame,
  refreshGameFromServer,
} from '../services/firestoreService';
import type { ThemeMode } from '../hooks/useTheme';
import type { AiLevel, GameDocument } from '../types/game';

interface AiGameViewProps {
  user: User;
  gameCode: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onBackHome: () => void;
  onRematch: (level: AiLevel) => Promise<void>;
  onOpenDetail: (gameCode: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  tournamentLabel?: string;
  onReturnToTournament?: () => void;
}

const LEVEL_LABELS: Record<AiLevel, string> = {
  easy: 'Facile',
  medium: 'Moyen',
  hard: 'Difficile',
};

function getTimestampMillis(ts: GameDocument['updatedAt']): number | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts.getTime();
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function AiGameView({
  user,
  gameCode,
  soundEnabled,
  onToggleSound,
  onBackHome,
  onRematch,
  onOpenDetail,
  theme,
  onToggleTheme,
  tournamentLabel,
  onReturnToTournament,
}: AiGameViewProps) {
  const [game, setGame] = useState<GameDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isHumanSubmitting, setIsHumanSubmitting] = useState(false);
  const [isAiRunning, setIsAiRunning] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [resultSheetOpen, setResultSheetOpen] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const aiTimeoutRef = useRef<number | null>(null);
  const handledAiTurnRef = useRef<number | null>(null);
  const lastEventHashRef = useRef<string | undefined>(undefined);
  const prevStatusRef = useRef<string | null>(null);
  const handledTimeoutTurnRef = useRef<string | null>(null);
  const lastVibratedSecondRef = useRef<string | null>(null);

  const handleSyncConflictOrError = async (err: unknown) => {
    if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
      try {
        const fresh = await refreshGameFromServer(gameCode);
        if (fresh) {
          setGame(fresh);
          setErrorMsg('La partie a évolué, plateau actualisé.');
          return;
        }
      } catch {
        // Fallback
      }
    }
    setErrorMsg(getFriendlyErrorMessage(err));
  };

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    setConfirmAbandon(false);
    setResultSheetOpen(false);
    setFromCache(false);
    setHasPendingWrites(false);
    handledAiTurnRef.current = null;
    lastEventHashRef.current = undefined;
    prevStatusRef.current = null;
    handledTimeoutTurnRef.current = null;
    lastVibratedSecondRef.current = null;

    const path = `games/${gameCode}`;
    const unsubscribe = onSnapshot(
      doc(db, 'games', gameCode),
      { includeMetadataChanges: true },
      (snapshot) => {
        setFromCache(snapshot.metadata.fromCache);
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        if (snapshot.exists()) {
          const data = snapshot.data({ serverTimestamps: 'estimate' }) as GameDocument;
          setGame(data);

          if (data.status === 'finished') {
            setResultSheetOpen(true);
          }

          if (prevStatusRef.current === 'playing' && data.status === 'finished') {
            if (data.winner === 'X') {
              playOutcomeSound('win', soundEnabled);
              if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate([40, 30, 60]);
              }
            } else if (data.winner === 'O') {
              playOutcomeSound('loss', soundEnabled);
            } else if (data.winner === 'draw') {
              playOutcomeSound('draw', soundEnabled);
            }
          }
          prevStatusRef.current = data.status;
        } else {
          setGame(null);
        }
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.GET, path);
      }
    );

    return () => {
      unsubscribe();
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
    };
  }, [gameCode, soundEnabled]);

  const turnSeconds = game?.turnSeconds ?? 0;
  useEffect(() => {
    if (!game || game.status !== 'playing' || turnSeconds <= 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 200);
    return () => window.clearInterval(id);
  }, [game?.code, game?.status, turnSeconds]);

  useEffect(() => {
    if (!game) return;
    if (game.status !== 'playing' || game.turn !== 'O') return;
    if (isHumanSubmitting || isAiRunning) return;

    const currentEventCount = typeof game.eventCount === 'number' ? game.eventCount : 0;
    if (handledAiTurnRef.current === currentEventCount) return;
    handledAiTurnRef.current = currentEventCount;

    const level: AiLevel =
      game.aiLevel === 'easy' || game.aiLevel === 'medium' || game.aiLevel === 'hard'
        ? game.aiLevel
        : 'hard';

    setIsAiRunning(true);
    aiTimeoutRef.current = window.setTimeout(async () => {
      try {
        const aiIndex = getAiMoveByLevel(game.board, level);
        if (aiIndex < 0 || game.board[aiIndex] !== '') {
          setIsAiRunning(false);
          return;
        }
        setPendingMessage('Enregistrement…');
        const { event } = await commitMoveBatch({
          game,
          cellIndex: aiIndex,
          player: 'O',
          currentUid: user.uid,
          actor: 'ai',
          knownPrevHash: lastEventHashRef.current,
          allowOfflineQueue: true,
          onDeferredError: (err) => {
            void handleSyncConflictOrError(err);
          },
        });
        lastEventHashRef.current = event.hash;
        playMoveSound('O', soundEnabled);
      } catch (err) {
        await handleSyncConflictOrError(err);
      } finally {
        setPendingMessage(null);
        setIsAiRunning(false);
      }
    }, 340);
  }, [game, isHumanSubmitting, isAiRunning, soundEnabled, user.uid]);

  const updatedAtMs = game ? getTimestampMillis(game.updatedAt) : null;
  const clock = computeTurnClock({
    updatedAtMs,
    turnSeconds,
    serverOffsetMs: 0,
    nowMs,
  });
  const timeoutElig = game
    ? evaluateTurnTimeoutEligibility({
        mode: 'ai',
        status: game.status,
        turn: game.turn,
        mySymbol: 'X',
        turnSeconds,
        updatedAtMs,
        serverOffsetMs: 0,
        nowMs,
      })
    : null;

  useEffect(() => {
    if (!game || game.status !== 'playing' || !clock.enabled || clock.expired) return;
    if (clock.remainingSeconds >= 1 && clock.remainingSeconds <= 3) {
      const vibKey = `${game.code}-${game.eventCount ?? 0}-${game.turn}-${clock.remainingSeconds}`;
      if (lastVibratedSecondRef.current !== vibKey) {
        lastVibratedSecondRef.current = vibKey;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(25);
        }
      }
    }
  }, [game, clock.enabled, clock.expired, clock.remainingSeconds]);

  useEffect(() => {
    if (!game || game.status !== 'playing' || game.turn !== 'X') return;
    if (!timeoutElig || (!timeoutElig.aiShouldForfeit && !timeoutElig.aiShouldRandomMove)) return;
    if (isHumanSubmitting || isAiRunning) return;

    const turnKey = `${game.code}-${game.eventCount ?? 0}-${game.turn}`;
    if (handledTimeoutTurnRef.current === turnKey) return;
    handledTimeoutTurnRef.current = turnKey;

    let cancelled = false;

    if (timeoutElig.aiShouldForfeit) {
      const attemptForfeit = async () => {
        for (let attempt = 0; attempt < 6; attempt++) {
          if (cancelled) return;
          try {
            await commitTimeoutOutcome({
              gameCode: game.code,
              winnerSymbol: 'O',
            });
            return;
          } catch {
            if (attempt < 5) {
              await new Promise((r) => window.setTimeout(r, 500));
            }
          }
        }
      };
      void attemptForfeit();
    } else if (timeoutElig.aiShouldRandomMove) {
      const freeCells: number[] = [];
      for (let i = 0; i < 9; i++) {
        if (game.board[i] === '') freeCells.push(i);
      }
      if (freeCells.length > 0) {
        const randomIndex = freeCells[Math.floor(Math.random() * freeCells.length)];
        setIsHumanSubmitting(true);
        void commitMoveBatch({
          game,
          cellIndex: randomIndex,
          player: 'X',
          currentUid: user.uid,
          actor: 'human',
          knownPrevHash: lastEventHashRef.current,
          allowOfflineQueue: true,
        })
          .then(({ event }) => {
            lastEventHashRef.current = event.hash;
            playMoveSound('X', soundEnabled);
          })
          .catch((err) => handleSyncConflictOrError(err))
          .finally(() => {
            setIsHumanSubmitting(false);
          });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [game, timeoutElig, isHumanSubmitting, isAiRunning, user.uid, soundEnabled]);

  async function handleHumanMove(index: number) {
    if (!game) return;
    if (game.status !== 'playing' || game.turn !== 'X') return;
    if (isHumanSubmitting || isAiRunning || Boolean(pendingMessage)) return;
    if (index < 0 || index > 8 || game.board[index] !== '') return;

    setErrorMsg(null);
    setConfirmAbandon(false);
    setIsHumanSubmitting(true);
    setPendingMessage('Enregistrement…');
    try {
      playMoveSound('X', soundEnabled);
      const { event } = await commitMoveBatch({
        game,
        cellIndex: index,
        player: 'X',
        currentUid: user.uid,
        actor: 'human',
        knownPrevHash: lastEventHashRef.current,
        allowOfflineQueue: true,
        onDeferredError: (err) => {
          void handleSyncConflictOrError(err);
        },
      });
      lastEventHashRef.current = event.hash;
    } catch (err) {
      await handleSyncConflictOrError(err);
    } finally {
      setPendingMessage(null);
      setIsHumanSubmitting(false);
    }
  }

  async function handleAbandon() {
    if (!game || Boolean(pendingMessage)) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setPendingMessage('Abandon…');
    try {
      await forfeitGame({ game, currentUid: user.uid });
      setConfirmAbandon(false);
    } catch (err) {
      await handleSyncConflictOrError(err);
    } finally {
      setPendingMessage(null);
    }
  }

  async function handleRematchClick() {
    if (!game || Boolean(pendingMessage)) return;
    triggerHaptic(10);
    const level: AiLevel =
      game.aiLevel === 'easy' || game.aiLevel === 'medium' || game.aiLevel === 'hard'
        ? game.aiLevel
        : 'hard';
    setErrorMsg(null);
    setPendingMessage('Création…');
    try {
      await onRematch(level);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setPendingMessage(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] p-4 flex flex-col items-center justify-center gap-5">
        <div className="w-full max-w-[340px] grid grid-cols-2 gap-3">
          <SkeletonBlock className="h-16 rounded-[20px]" />
          <SkeletonBlock className="h-16 rounded-[20px]" />
        </div>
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
            onClick={onBackHome}
            className="w-full min-h-[48px] rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
          >
            Accueil
          </button>
        </div>
      </div>
    );
  }

  const level: AiLevel =
    game.aiLevel === 'easy' || game.aiLevel === 'medium' || game.aiLevel === 'hard'
      ? game.aiLevel
      : 'hard';
  const isFinished = game.status === 'finished';
  const isBusy = isHumanSubmitting || isAiRunning || Boolean(pendingMessage);
  const playerXFlag = countryCodeToFlag(game.playerXCountry);
  const showBigCountdownDigit =
    !isFinished &&
    clock.enabled &&
    !clock.expired &&
    clock.remainingSeconds >= 1 &&
    clock.remainingSeconds <= 3;

  const outcomeTitle =
    game.endReason === 'timeout'
      ? 'Temps écoulé'
      : game.endReason === 'abandon'
      ? 'Abandonné'
      : game.winner === 'X'
      ? 'Gagné'
      : game.winner === 'O'
      ? 'Perdu'
      : 'Égalité';

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex flex-col">
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <header className="sticky top-0 z-30 bg-[var(--ios-bg)]/85 ios-blur border-b border-[var(--ios-separator)] safe-top">
        <div className="max-w-lg mx-auto px-3 h-12 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              (onReturnToTournament || onBackHome)();
            }}
            aria-label={onReturnToTournament ? 'Retour au tableau' : 'Retour à l’accueil'}
            className="min-h-[44px] px-2 rounded-full text-[var(--ios-accent)] font-semibold text-sm flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
            <span>{onReturnToTournament ? 'Tableau' : 'Accueil'}</span>
          </button>

          <span className="font-display text-sm font-semibold truncate">
            {tournamentLabel ? tournamentLabel : `IA · ${LEVEL_LABELS[level]}`}
            {turnSeconds > 0 ? ` · ${getTurnModeLabel(turnSeconds)}` : ''}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onToggleSound();
              }}
              aria-label={soundEnabled ? 'Couper le son' : 'Activer le son'}
              className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-card)] border border-[var(--ios-separator)] text-[var(--ios-label)] flex items-center justify-center cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-4 pb-10 flex flex-col items-center gap-4">
        <span className="sr-only" aria-live="polite">
          {isFinished
            ? outcomeTitle
            : game.turn === 'X'
            ? 'Tour de X'
            : 'Tour de l’IA'}
        </span>

        {/* Deux cartes joueur avec anneau actif (pas de texte "C'est votre tour") */}
        <div className="w-full max-w-[380px] grid grid-cols-2 gap-2.5">
          <div
            aria-label={`Joueur X, ${game.playerXName}${
              !isFinished && game.turn === 'X' ? ', tour actif' : ''
            }`}
            className={`rounded-[20px] p-2.5 border flex items-center gap-2.5 transition-all ${
              !isFinished && game.turn === 'X'
                ? 'bg-[var(--ios-card)] border-[var(--ios-accent)] ring-2 ring-[var(--ios-accent)]/25 shadow-xs'
                : 'bg-[var(--ios-card)]/75 border-[var(--ios-separator)] opacity-80'
            }`}
          >
            <CountdownAvatarRing
              active={!isFinished && clock.enabled && game.turn === 'X'}
              progress={clock.progress}
              remainingSeconds={clock.remainingSeconds}
              defaultColor="#007AFF"
            >
              <Avatar src={game.playerXPhoto} name={game.playerXName} size="sm" accent="blue" />
            </CountdownAvatarRing>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[var(--ios-accent)] font-mono tabular-nums">
                X{!isFinished && clock.enabled && game.turn === 'X' ? ` · ${clock.remainingSeconds}s` : ''}
              </p>
              <p className="text-sm font-semibold truncate">
                {playerXFlag ? `${playerXFlag} ` : ''}
                {game.playerXName}
              </p>
            </div>
          </div>

          <div
            aria-label={`Joueur O, IA ${LEVEL_LABELS[level]}${
              !isFinished && game.turn === 'O' ? ', tour actif' : ''
            }`}
            className={`rounded-[20px] p-2.5 border flex items-center gap-2.5 transition-all ${
              !isFinished && game.turn === 'O'
                ? 'bg-[var(--ios-card)] border-[var(--ios-danger)] ring-2 ring-[var(--ios-danger)]/25 shadow-xs'
                : 'bg-[var(--ios-card)]/75 border-[var(--ios-separator)] opacity-80'
            }`}
          >
            <CountdownAvatarRing
              active={!isFinished && clock.enabled && game.turn === 'O'}
              progress={clock.progress}
              remainingSeconds={clock.remainingSeconds}
              defaultColor="#FF3B30"
            >
              <div className="w-9 h-9 rounded-full bg-[#FF3B30]/12 text-[var(--ios-danger)] border border-[#FF3B30]/25 flex items-center justify-center shrink-0">
                <Cpu className="w-4 h-4" />
              </div>
            </CountdownAvatarRing>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[var(--ios-danger)] font-mono tabular-nums">
                O{!isFinished && clock.enabled && game.turn === 'O' ? ` · ${clock.remainingSeconds}s` : ''}
              </p>
              <p className="text-sm font-semibold truncate">IA · {LEVEL_LABELS[level]}</p>
            </div>
          </div>
        </div>

        {/* Compteur discret */}
        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[var(--ios-label-secondary)]">
          <span>{game.moveCount} / 9</span>
          {game.branchOfGameId && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--ios-accent)] font-sans font-semibold">
                Branche #{game.branchFromIndex ?? 0}
              </span>
            </>
          )}
        </div>

        {/* Plateau centré */}
        <div className="relative w-full max-w-[380px]">
          <Board3x3
            board={game.board}
            onCellClick={handleHumanMove}
            disabled={isFinished || isBusy || game.turn !== 'X'}
            winningLine={game.winningLine}
            winner={game.winner}
          />
          {showBigCountdownDigit && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center z-20"
            >
              <span
                className={`font-mono text-7xl font-black tabular-nums select-none ${
                  clock.remainingSeconds <= 1
                    ? 'text-[var(--ios-danger)]/80'
                    : 'text-[#FF9500]/80'
                }`}
              >
                {clock.remainingSeconds}
              </span>
            </div>
          )}
        </div>

        <div className="w-full max-w-[380px] space-y-2.5">
          <ConnectivityBanner fromCache={fromCache} hasPendingWrites={hasPendingWrites} />
          <PendingBanner message={pendingMessage} onCancel={onBackHome} />

          {!isFinished ? (
            confirmAbandon ? (
              <div className="ios-card p-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmAbandon(false)}
                  className="min-h-[44px] rounded-[14px] bg-[var(--ios-card-secondary)] font-semibold text-sm cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleAbandon()}
                  className="min-h-[44px] rounded-[14px] bg-[var(--ios-danger)] text-white font-semibold text-sm cursor-pointer"
                >
                  Abandonner
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    triggerHaptic(10);
                    onOpenDetail(game.code);
                  }}
                  aria-label="Ouvrir le journal et la restauration"
                  className="min-h-[48px] ios-card px-4 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <History className="w-4 h-4 text-[var(--ios-accent)]" />
                  <span>Journal</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    triggerHaptic(10);
                    setConfirmAbandon(true);
                  }}
                  aria-label="Abandonner la partie"
                  className="min-h-[48px] ios-card px-4 text-[var(--ios-danger)] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Flag className="w-4 h-4" />
                  <span>Abandonner</span>
                </button>
              </div>
            )
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setResultSheetOpen(true);
                }}
                className="min-h-[48px] rounded-[18px] bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trophy className="w-4 h-4" />
                <span>{outcomeTitle}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onOpenDetail(game.code);
                }}
                className="min-h-[48px] ios-card font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <History className="w-4 h-4 text-[var(--ios-accent)]" />
                <span>Journal</span>
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Fin de partie en feuille */}
      <BottomSheet
        open={isFinished && resultSheetOpen}
        onClose={() => setResultSheetOpen(false)}
      >
        <div className="text-center space-y-5 pt-1">
          <div
            className={`w-14 h-14 rounded-[18px] mx-auto flex items-center justify-center ${
              game.winner === 'X'
                ? 'bg-[#34C759]/15 text-[var(--ios-success)]'
                : game.winner === 'O'
                ? 'bg-[#FF3B30]/15 text-[var(--ios-danger)]'
                : 'bg-[#FF9500]/15 text-[#FF9500]'
            }`}
          >
            {game.endReason === 'timeout' ? (
              <Hourglass className="w-7 h-7" />
            ) : game.winner === 'draw' ? (
              <Handshake className="w-7 h-7" />
            ) : (
              <Trophy className="w-7 h-7" />
            )}
          </div>

          <h2 className="font-display text-3xl font-extrabold tracking-tight">
            {outcomeTitle}
          </h2>

          <div className="space-y-2.5">
            {onReturnToTournament ? (
              <button
                type="button"
                onClick={onReturnToTournament}
                className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trophy className="w-4 h-4" />
                <span>Tableau</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRematchClick()}
                className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] disabled:opacity-50 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Revanche</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setResultSheetOpen(false);
                  onOpenDetail(game.code);
                }}
                className="min-h-[48px] rounded-[16px] bg-[var(--ios-card-secondary)]/80 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <History className="w-4 h-4" />
                <span>Journal</span>
              </button>
              <button
                type="button"
                onClick={onReturnToTournament || onBackHome}
                className="min-h-[48px] rounded-[16px] bg-[var(--ios-card-secondary)]/80 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>{onReturnToTournament ? 'Tableau' : 'Accueil'}</span>
              </button>
            </div>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
