import { useEffect, useState } from 'react';
import { Avatar } from './Avatar';
import { Board3x3 } from './Board3x3';
import { BottomSheet } from './BottomSheet';
import { CountdownAvatarRing } from './CountdownAvatarRing';
import { SkeletonBoard } from './Skeleton';
import { countryCodeToFlag } from '../lib/countries';
import { computeTurnClock, getTurnModeLabel } from '../lib/timer';
import { getTimestampMillis } from '../lib/tournament';
import { subscribeSpectateGame } from '../services/tournamentService';
import type { GameDocument } from '../types/game';

interface TournamentSpectateModalProps {
  gameCode: string | null;
  onClose: () => void;
}

export function TournamentSpectateModal({
  gameCode,
  onClose,
}: TournamentSpectateModalProps) {
  const [game, setGame] = useState<GameDocument | null>(null);
  const [loading, setLoading] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!gameCode) {
      setGame(null);
      return;
    }
    setLoading(true);
    const unsubscribe = subscribeSpectateGame(
      gameCode,
      (docData) => {
        setGame(docData);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return unsubscribe;
  }, [gameCode]);

  useEffect(() => {
    if (!gameCode || !game || game.status !== 'playing') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [gameCode, game?.status]);

  const updatedAtMs = game ? getTimestampMillis(game.updatedAt) || null : null;
  const clock = game
    ? computeTurnClock({
        updatedAtMs,
        turnSeconds: game.turnSeconds ?? 0,
        serverOffsetMs: 0,
        nowMs,
      })
    : null;

  const flagX = game?.playerXCountry ? countryCodeToFlag(game.playerXCountry) : '';
  const flagO = game?.playerOCountry ? countryCodeToFlag(game.playerOCountry) : '';

  return (
    <BottomSheet
      open={Boolean(gameCode)}
      onClose={onClose}
      title="Match en direct"
      subtitle={game ? getTurnModeLabel(game.turnSeconds) : undefined}
    >
      {loading ? (
        <div className="py-4">
          <SkeletonBoard />
        </div>
      ) : !game ? (
        <div className="py-8 text-center">
          <p className="text-sm font-medium text-[var(--ios-label-secondary)]">
            La partie n&apos;a pas encore démarré ou est inaccessible.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className={`ios-card-secondary p-2.5 flex items-center gap-2.5 border transition-colors ${
                game.status === 'playing' && game.turn === 'X'
                  ? 'border-[var(--ios-accent)] bg-[var(--ios-accent)]/8'
                  : 'border-[var(--ios-separator)]'
              }`}
            >
              <CountdownAvatarRing
                active={game.status === 'playing' && game.turn === 'X' && Boolean(clock?.enabled)}
                progress={clock?.progress ?? 1}
                remainingSeconds={clock?.remainingSeconds ?? 0}
              >
                <Avatar src={game.playerXPhoto} name={game.playerXName} size="sm" />
              </CountdownAvatarRing>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[var(--ios-accent)]">Joueur X</p>
                <p className="text-xs font-semibold truncate">
                  {flagX ? `${flagX} ` : ''}
                  {game.playerXName}
                </p>
              </div>
            </div>

            <div
              className={`ios-card-secondary p-2.5 flex items-center gap-2.5 border transition-colors ${
                game.status === 'playing' && game.turn === 'O'
                  ? 'border-[var(--ios-danger)] bg-[var(--ios-danger)]/8'
                  : 'border-[var(--ios-separator)]'
              }`}
            >
              <CountdownAvatarRing
                active={game.status === 'playing' && game.turn === 'O' && Boolean(clock?.enabled)}
                progress={clock?.progress ?? 1}
                remainingSeconds={clock?.remainingSeconds ?? 0}
                defaultColor="#FF3B30"
              >
                <Avatar src={game.playerOPhoto} name={game.playerOName || 'En attente'} size="sm" />
              </CountdownAvatarRing>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[var(--ios-danger)]">Joueur O</p>
                <p className="text-xs font-semibold truncate">
                  {flagO ? `${flagO} ` : ''}
                  {game.playerOName || 'En attente…'}
                </p>
              </div>
            </div>
          </div>

          <Board3x3
            board={game.board}
            onCellClick={() => {}}
            disabled
            winningLine={game.winningLine}
            winner={game.winner}
          />

          <div className="text-center text-sm font-semibold text-[var(--ios-label-secondary)]">
            {game.status === 'waiting'
              ? 'En attente du second joueur…'
              : game.status === 'finished'
              ? game.winner === 'draw'
                ? 'Égalité'
                : `Victoire de ${game.winner === 'X' ? game.playerXName : game.playerOName}`
              : `Tour de ${game.turn === 'X' ? game.playerXName : game.playerOName}`}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
