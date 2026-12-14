import type { GameMode, GameStatus, PlayerSymbol, TurnSeconds } from '../types/game';

export const ALLOWED_TURN_SECONDS: readonly TurnSeconds[] = [
  0, 5, 10, 15, 20, 30, 45, 60,
];

export interface TurnModePreset {
  seconds: TurnSeconds;
  label: string;
  shortLabel: string;
  hint?: string;
}

export const TURN_MODE_PRESETS: readonly TurnModePreset[] = [
  { seconds: 0, label: 'Normal', shortLabel: 'Normal' },
  { seconds: 15, label: 'Rapide 15 s', shortLabel: 'Rapide 15 s' },
  { seconds: 10, label: 'Blitz 10 s', shortLabel: 'Blitz 10 s' },
  {
    seconds: 5,
    label: 'Éclair 5 s',
    shortLabel: 'Éclair 5 s',
    hint: 'Bonne connexion conseillée',
  },
];

export const EXTRA_TURN_SECONDS: readonly TurnSeconds[] = [20, 30, 45, 60];

export function isAllowedTurnSeconds(value: number): value is TurnSeconds {
  return (ALLOWED_TURN_SECONDS as readonly number[]).includes(value);
}

export function getTurnModeLabel(turnSeconds?: number): string {
  switch (turnSeconds) {
    case 15:
      return 'Rapide 15 s';
    case 10:
      return 'Blitz 10 s';
    case 5:
      return 'Éclair 5 s';
    case 20:
      return '20 s';
    case 30:
      return '30 s';
    case 45:
      return '45 s';
    case 60:
      return '60 s';
    default:
      return 'Normal';
  }
}

export interface TurnClockState {
  enabled: boolean;
  totalSeconds: number;
  elapsedMs: number;
  remainingMs: number;
  remainingSeconds: number;
  progress: number;
  expired: boolean;
}

/**
 * Calcule le temps restant du tour en tenant compte de serverOffsetMs.
 */
export function computeTurnClock(params: {
  updatedAtMs: number | null;
  turnSeconds: number;
  serverOffsetMs: number;
  nowMs: number;
}): TurnClockState {
  const { updatedAtMs, turnSeconds, serverOffsetMs, nowMs } = params;
  if (turnSeconds <= 0 || updatedAtMs === null) {
    return {
      enabled: false,
      totalSeconds: 0,
      elapsedMs: 0,
      remainingMs: 0,
      remainingSeconds: 0,
      progress: 1,
      expired: false,
    };
  }

  const adjustedNow = nowMs + serverOffsetMs;
  const elapsedMs = Math.max(0, adjustedNow - updatedAtMs);
  const totalMs = turnSeconds * 1000;
  const remainingMs = Math.max(0, totalMs - elapsedMs);
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const progress = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;

  return {
    enabled: true,
    totalSeconds: turnSeconds,
    elapsedMs,
    remainingMs,
    remainingSeconds,
    progress,
    expired: remainingMs === 0,
  };
}

export interface TurnTimeoutEligibility {
  elapsedMs: number;
  remainingSeconds: number;
  activePlayerCanForfeit: boolean;
  opponentCanClaim: boolean;
  aiShouldForfeit: boolean;
  aiShouldRandomMove: boolean;
}

/**
 * Détermine l'action autorisée à l'expiration du temps selon le mode,
 * la durée (5/10/15 s vs >= 20 s vs 0 s) et le rôle du joueur.
 *
 * - Actif : peut enregistrer sa défaite à `elapsedMs >= turnSeconds * 1000`
 * - Adversaire : peut réclamer après grâce de 2 s (`elapsedMs > (turnSeconds + 2) * 1000`)
 * - Mode IA 5/10/15 s : temps dépassé = défaite (pas de coup aléatoire)
 * - Mode IA >= 20 s : temps dépassé = coup aléatoire pour X
 * - Mode multijoueur sans chrono (0 s) : réclamation d'inactivité après > 60 s
 */
export function evaluateTurnTimeoutEligibility(params: {
  mode: GameMode;
  status: GameStatus;
  turn: PlayerSymbol;
  mySymbol: PlayerSymbol | null;
  turnSeconds: number;
  updatedAtMs: number | null;
  serverOffsetMs: number;
  nowMs: number;
}): TurnTimeoutEligibility {
  const {
    mode,
    status,
    turn,
    mySymbol,
    turnSeconds,
    updatedAtMs,
    serverOffsetMs,
    nowMs,
  } = params;

  if (status !== 'playing' || updatedAtMs === null || mySymbol === null) {
    return {
      elapsedMs: 0,
      remainingSeconds: Math.max(0, turnSeconds),
      activePlayerCanForfeit: false,
      opponentCanClaim: false,
      aiShouldForfeit: false,
      aiShouldRandomMove: false,
    };
  }

  const adjustedNow = nowMs + serverOffsetMs;
  const elapsedMs = Math.max(0, adjustedNow - updatedAtMs);

  if (turnSeconds <= 0) {
    const remainingInactivity = Math.max(0, 60 - Math.floor(elapsedMs / 1000));
    const opponentCanClaim =
      mode === 'multiplayer' && turn !== mySymbol && elapsedMs > 60_000;
    return {
      elapsedMs,
      remainingSeconds: remainingInactivity,
      activePlayerCanForfeit: false,
      opponentCanClaim,
      aiShouldForfeit: false,
      aiShouldRandomMove: false,
    };
  }

  const clock = computeTurnClock({
    updatedAtMs,
    turnSeconds,
    serverOffsetMs,
    nowMs,
  });

  if (mode === 'ai') {
    const isHumanTurnExpired = turn === 'X' && elapsedMs >= turnSeconds * 1000;
    const isStrictLossMode = turnSeconds <= 15;
    return {
      elapsedMs,
      remainingSeconds: clock.remainingSeconds,
      activePlayerCanForfeit: isHumanTurnExpired && isStrictLossMode,
      opponentCanClaim: false,
      aiShouldForfeit: isHumanTurnExpired && isStrictLossMode,
      aiShouldRandomMove: isHumanTurnExpired && !isStrictLossMode,
    };
  }

  // Mode multijoueur chronométré
  const isMyTurn = turn === mySymbol;
  const activePlayerCanForfeit = isMyTurn && elapsedMs >= turnSeconds * 1000;
  const opponentCanClaim = !isMyTurn && elapsedMs > (turnSeconds + 2) * 1000;

  return {
    elapsedMs,
    remainingSeconds: clock.remainingSeconds,
    activePlayerCanForfeit,
    opponentCanClaim,
    aiShouldForfeit: false,
    aiShouldRandomMove: false,
  };
}
