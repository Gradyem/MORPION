import type { AiLevel, CellValue, GameWinner, PlayerSymbol } from '../types/game';

export const WINNING_COMBINATIONS: readonly [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export interface BoardEvaluation {
  winner: GameWinner;
  winningLine: number[];
  isFinished: boolean;
}

/**
 * Évalue l'état actuel du plateau 3x3.
 */
export function evaluateBoard(board: readonly CellValue[]): BoardEvaluation {
  for (const [a, b, c] of WINNING_COMBINATIONS) {
    if (board[a] !== '' && board[a] === board[b] && board[a] === board[c]) {
      return {
        winner: board[a] as PlayerSymbol,
        winningLine: [a, b, c],
        isFinished: true,
      };
    }
  }

  const isBoardFull = board.every((cell) => cell !== '');
  if (isBoardFull) {
    return {
      winner: 'draw',
      winningLine: [],
      isFinished: true,
    };
  }

  return {
    winner: '',
    winningLine: [],
    isFinished: false,
  };
}

/**
 * Algorithme Minimax pur en JavaScript pour l'IA (O) contre le joueur humain (X).
 * Maximise le score de O (+10 - depth) et minimise celui de X (depth - 10).
 */
function minimax(
  board: CellValue[],
  depth: number,
  isMaximizing: boolean,
  alpha: number,
  beta: number
): number {
  const evaluation = evaluateBoard(board);
  if (evaluation.winner === 'O') return 10 - depth;
  if (evaluation.winner === 'X') return depth - 10;
  if (evaluation.winner === 'draw') return 0;

  if (isMaximizing) {
    let bestScore = -Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] === '') {
        board[i] = 'O';
        const score = minimax(board, depth + 1, false, alpha, beta);
        board[i] = '';
        if (score > bestScore) {
          bestScore = score;
        }
        if (bestScore > alpha) {
          alpha = bestScore;
        }
        if (beta <= alpha) break;
      }
    }
    return bestScore;
  } else {
    let bestScore = Infinity;
    for (let i = 0; i < 9; i++) {
      if (board[i] === '') {
        board[i] = 'X';
        const score = minimax(board, depth + 1, true, alpha, beta);
        board[i] = '';
        if (score < bestScore) {
          bestScore = score;
        }
        if (bestScore < beta) {
          beta = bestScore;
        }
        if (beta <= alpha) break;
      }
    }
    return bestScore;
  }
}

/**
 * Calcule le meilleur coup pour l'IA ('O') via Minimax complet.
 * Retourne l'index (0..8) ou -1 si aucune case n'est disponible.
 */
export function getBestAiMove(board: readonly CellValue[]): number {
  const workingBoard: CellValue[] = [...board];
  let bestScore = -Infinity;
  const bestMoves: number[] = [];

  for (let i = 0; i < 9; i++) {
    if (workingBoard[i] === '') {
      workingBoard[i] = 'O';
      const score = minimax(workingBoard, 0, false, -Infinity, Infinity);
      workingBoard[i] = '';

      if (score > bestScore) {
        bestScore = score;
        bestMoves.length = 0;
        bestMoves.push(i);
      } else if (score === bestScore) {
        bestMoves.push(i);
      }
    }
  }

  if (bestMoves.length === 0) return -1;
  const chosenIndex = Math.floor(Math.random() * bestMoves.length);
  return bestMoves[chosenIndex];
}

/**
 * Calcule le meilleur coup pour un symbole quelconque ('X' ou 'O') via Minimax complet.
 */
export function getBestMoveForSymbol(
  board: readonly CellValue[],
  symbol: PlayerSymbol
): number {
  const opp: PlayerSymbol = symbol === 'X' ? 'O' : 'X';

  function search(
    state: CellValue[],
    depth: number,
    isMaximizing: boolean,
    alpha: number,
    beta: number
  ): number {
    const ev = evaluateBoard(state);
    if (ev.winner === symbol) return 10 - depth;
    if (ev.winner === opp) return depth - 10;
    if (ev.winner === 'draw') return 0;

    if (isMaximizing) {
      let best = -Infinity;
      for (let i = 0; i < 9; i++) {
        if (state[i] === '') {
          state[i] = symbol;
          const s = search(state, depth + 1, false, alpha, beta);
          state[i] = '';
          if (s > best) best = s;
          if (best > alpha) alpha = best;
          if (beta <= alpha) break;
        }
      }
      return best;
    } else {
      let best = Infinity;
      for (let i = 0; i < 9; i++) {
        if (state[i] === '') {
          state[i] = opp;
          const s = search(state, depth + 1, true, alpha, beta);
          state[i] = '';
          if (s < best) best = s;
          if (best < beta) beta = best;
          if (beta <= alpha) break;
        }
      }
      return best;
    }
  }

  const working: CellValue[] = [...board];
  let bestScore = -Infinity;
  const bestMoves: number[] = [];

  for (let i = 0; i < 9; i++) {
    if (working[i] === '') {
      working[i] = symbol;
      const score = search(working, 0, false, -Infinity, Infinity);
      working[i] = '';
      if (score > bestScore) {
        bestScore = score;
        bestMoves.length = 0;
        bestMoves.push(i);
      } else if (score === bestScore) {
        bestMoves.push(i);
      }
    }
  }

  if (bestMoves.length === 0) return -1;
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

/**
 * Choisit un coup pour l'IA selon la difficulté demandée :
 * - easy : 60 % aléatoire, 40 % Minimax
 * - medium : 25 % aléatoire, 75 % Minimax
 * - hard : 100 % Minimax (imbattable)
 */
export function getAiMoveByLevel(board: readonly CellValue[], level: AiLevel): number {
  const available: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (board[i] === '') available.push(i);
  }
  if (available.length === 0) return -1;

  const randomProbability = level === 'easy' ? 0.6 : level === 'medium' ? 0.25 : 0;
  if (randomProbability > 0 && Math.random() < randomProbability) {
    return available[Math.floor(Math.random() * available.length)];
  }
  return getBestAiMove(board);
}

/**
 * Génère un code de salle de 6 caractères sans caractères ambigus (0/O, 1/I/L).
 */
export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return code;
}

export const INACTIVITY_TIMEOUT_SECONDS = 60;

export interface InactivityTimeoutStatus {
  elapsedSeconds: number;
  remainingSeconds: number;
  canClaimTimeout: boolean;
}

/**
 * Calcule le décompte d'inactivité (60 s) et l'éligibilité à la victoire par forfait
 * en multijoueur pendant le tour de l'adversaire.
 */
export function computeInactivityTimeout(params: {
  mode: 'ai' | 'multiplayer';
  status: 'waiting' | 'playing' | 'finished';
  turn: PlayerSymbol;
  mySymbol: PlayerSymbol | null;
  updatedAtMs: number | null;
  nowMs: number;
  timeoutSeconds?: number;
}): InactivityTimeoutStatus {
  const limitSeconds = params.timeoutSeconds ?? INACTIVITY_TIMEOUT_SECONDS;
  if (params.updatedAtMs === null) {
    return {
      elapsedSeconds: 0,
      remainingSeconds: limitSeconds,
      canClaimTimeout: false,
    };
  }

  const elapsedSeconds = Math.max(0, Math.floor((params.nowMs - params.updatedAtMs) / 1000));
  const remainingSeconds = Math.max(0, limitSeconds - elapsedSeconds);
  const canClaimTimeout =
    params.mode === 'multiplayer' &&
    params.status === 'playing' &&
    params.mySymbol !== null &&
    params.turn !== params.mySymbol &&
    elapsedSeconds > limitSeconds;

  return {
    elapsedSeconds,
    remainingSeconds,
    canClaimTimeout,
  };
}

/**
 * Effets sonores synthétisés légers via Web Audio API (aucune ressource externe).
 */
let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function playMoveSound(symbol: PlayerSymbol, enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(symbol === 'X' ? 520 : 390, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(symbol === 'X' ? 640 : 320, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // Ignore audio restriction errors
  }
}

export function playOutcomeSound(outcome: 'win' | 'loss' | 'draw', enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const notes =
      outcome === 'win'
        ? [523.25, 659.25, 783.99]
        : outcome === 'draw'
        ? [440, 440]
        : [392, 311.13];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + idx * 0.09;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.08, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  } catch {
    // Ignore audio restriction errors
  }
}
