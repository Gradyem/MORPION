import { evaluateBoard } from './gameLogic';
import { createInitialBoard, replay, type ReplayInputEvent } from './replay';
import type { CellValue, GameDocument, PlayerSymbol } from '../types/game';

export type MoveQuality = 'Excellent' | 'Imprécision' | 'Erreur';

export interface MoveAnalysis {
  eventIndex: number;
  player: PlayerSymbol;
  playedCell: number;
  playedValue: -1 | 0 | 1;
  bestCell: number;
  bestValue: -1 | 0 | 1;
  bestMissedCell: number | null;
  quality: MoveQuality;
  allOptions: { cell: number; value: -1 | 0 | 1 }[];
}

export interface GameAnalysisSummary {
  moves: MoveAnalysis[];
  accuracyX: number | null;
  accuracyO: number | null;
}

const minimaxMemo = new Map<string, -1 | 0 | 1>();

/**
 * Calcule la valeur exacte Minimax (+1 victoire forcée, 0 égalité, -1 défaite forcée)
 * du point de vue du joueur `currentTurn` sur le plateau donné.
 */
function solveOutcome(board: CellValue[], currentTurn: PlayerSymbol): -1 | 0 | 1 {
  const ev = evaluateBoard(board);
  if (ev.isFinished) {
    if (ev.winner === 'draw') return 0;
    return ev.winner === currentTurn ? 1 : -1;
  }

  const key = `${board.join(',')}|${currentTurn}`;
  const cached = minimaxMemo.get(key);
  if (cached !== undefined) return cached;

  const nextTurn: PlayerSymbol = currentTurn === 'X' ? 'O' : 'X';
  let best: -1 | 0 | 1 = -1;

  for (let i = 0; i < 9; i++) {
    if (board[i] === '') {
      board[i] = currentTurn;
      const childScore = solveOutcome(board, nextTurn);
      board[i] = '';
      const myScore: -1 | 0 | 1 = childScore === 0 ? 0 : ((-childScore) as -1 | 1);
      if (myScore > best) {
        best = myScore;
        if (best === 1) break;
      }
    }
  }

  minimaxMemo.set(key, best);
  return best;
}

/**
 * Analyse un coup individuel sur un plateau donné avant qu'il ne soit joué.
 */
export function analyzeSingleMove(
  boardBefore: readonly CellValue[],
  player: PlayerSymbol,
  playedCell: number,
  eventIndex = 1
): MoveAnalysis {
  const working: CellValue[] = [...boardBefore];
  const nextPlayer: PlayerSymbol = player === 'X' ? 'O' : 'X';
  const allOptions: { cell: number; value: -1 | 0 | 1 }[] = [];

  for (let i = 0; i < 9; i++) {
    if (working[i] === '') {
      working[i] = player;
      const oppValue = solveOutcome(working, nextPlayer);
      const myValue: -1 | 0 | 1 = oppValue === 0 ? 0 : ((-oppValue) as -1 | 1);
      working[i] = '';
      allOptions.push({ cell: i, value: myValue });
    }
  }

  let bestOption = allOptions[0];
  for (const opt of allOptions) {
    if (opt.value > bestOption.value) {
      bestOption = opt;
    }
  }

  const playedOption = allOptions.find((o) => o.cell === playedCell);
  if (!playedOption) {
    throw new Error(`Case invalide pour l'analyse : ${playedCell}`);
  }

  const playedValue = playedOption.value;
  const bestValue = bestOption.value;

  let quality: MoveQuality;
  if (playedValue === bestValue) {
    quality = 'Excellent';
  } else if (bestValue === 1 && playedValue === 0) {
    quality = 'Imprécision';
  } else {
    quality = 'Erreur';
  }

  return {
    eventIndex,
    player,
    playedCell,
    playedValue,
    bestCell: bestOption.cell,
    bestValue,
    bestMissedCell: playedValue < bestValue ? bestOption.cell : null,
    quality,
    allOptions,
  };
}

function qualityScore(q: MoveQuality): number {
  if (q === 'Excellent') return 100;
  if (q === 'Imprécision') return 50;
  return 0;
}

/**
 * Analyse tous les événements 'move' d'une partie et calcule la précision (%) par joueur.
 */
export function analyzeGameEvents(events: readonly ReplayInputEvent[]): GameAnalysisSummary {
  const sorted = [...events].sort((a, b) => a.index - b.index);
  const replayed = replay(sorted);
  const moves: MoveAnalysis[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const evt = sorted[i];
    if (evt.type !== 'move') continue;

    const boardBefore =
      i === 0 ? createInitialBoard() : replayed.history[i - 1].board;
    moves.push(analyzeSingleMove(boardBefore, evt.player, evt.cell, evt.index));
  }

  const xMoves = moves.filter((m) => m.player === 'X');
  const oMoves = moves.filter((m) => m.player === 'O');

  const accuracyX =
    xMoves.length > 0
      ? Math.round(xMoves.reduce((acc, m) => acc + qualityScore(m.quality), 0) / xMoves.length)
      : null;

  const accuracyO =
    oMoves.length > 0
      ? Math.round(oMoves.reduce((acc, m) => acc + qualityScore(m.quality), 0) / oMoves.length)
      : null;

  return {
    moves,
    accuracyX,
    accuracyO,
  };
}

export interface PlayerStats {
  totalFinished: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  bestStreak: number;
}

function getGameTimestamp(game: GameDocument): number {
  const ts = game.updatedAt || game.createdAt;
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

/**
 * Calcule les statistiques globales du joueur côté client à partir de ses parties terminées.
 */
export function computePlayerStats(games: readonly GameDocument[], uid: string): PlayerStats {
  const finished = games
    .filter((g) => g.status === 'finished')
    .sort((a, b) => getGameTimestamp(a) - getGameTimestamp(b));

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let currentStreak = 0;
  let bestStreak = 0;

  for (const g of finished) {
    const mySym: PlayerSymbol = g.playerXId === uid ? 'X' : 'O';
    const isWin = g.winner === mySym;
    const isDraw = g.winner === 'draw';

    if (isWin) {
      wins++;
      currentStreak++;
      if (currentStreak > bestStreak) bestStreak = currentStreak;
    } else {
      currentStreak = 0;
      if (isDraw) draws++;
      else losses++;
    }
  }

  const totalFinished = finished.length;
  const winRate = totalFinished > 0 ? Math.round((wins / totalFinished) * 100) : 0;

  return {
    totalFinished,
    wins,
    draws,
    losses,
    winRate,
    bestStreak,
  };
}

/**
 * Calcule la précision moyenne (%) d'un joueur sur un ensemble de parties avec leurs événements.
 */
export function computeAverageAccuracy(
  gamesWithEvents: readonly { game: GameDocument; events: readonly ReplayInputEvent[] }[],
  uid: string
): number | null {
  const accuracies: number[] = [];

  for (const { game, events } of gamesWithEvents) {
    if (game.status !== 'finished' || events.length === 0) continue;
    try {
      const summary = analyzeGameEvents(events);
      const mySym: PlayerSymbol = game.playerXId === uid ? 'X' : 'O';
      const acc = mySym === 'X' ? summary.accuracyX : summary.accuracyO;
      if (acc !== null) {
        accuracies.push(acc);
      }
    } catch {
      // Ignore les journaux d'événements corrompus
    }
  }

  if (accuracies.length === 0) return null;
  const sum = accuracies.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / accuracies.length);
}
