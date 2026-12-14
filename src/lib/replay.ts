import { evaluateBoard } from './gameLogic';
import type {
  CellValue,
  EventActor,
  EventType,
  GameEvent,
  GameStatus,
  GameWinner,
  PlayerSymbol,
} from '../types/game';

export interface ReplayInputEvent {
  index: number;
  type: EventType;
  player: PlayerSymbol;
  cell: number;
  restoreToIndex: number;
  uid?: string;
  actor?: EventActor;
  prevHash?: string;
  hash?: string;
  createdAt?: GameEvent['createdAt'];
}

export interface ReplayHistoryEntry {
  index: number;
  board: CellValue[];
  turn: PlayerSymbol;
  winner: GameWinner;
  winningLine: number[];
  moveCount: number;
  status: GameStatus;
  event: ReplayInputEvent;
}

export interface ReplayResult {
  board: CellValue[];
  turn: PlayerSymbol;
  winner: GameWinner;
  winningLine: number[];
  moveCount: number;
  status: GameStatus;
  history: ReplayHistoryEntry[];
}

export function createInitialBoard(): CellValue[] {
  return ['', '', '', '', '', '', '', '', ''];
}

/**
 * Module pur sans dépendance Firebase :
 * Reconstruit l'état du plateau et l'historique pas à pas à partir de la liste des événements.
 */
export function replay(events: readonly ReplayInputEvent[]): ReplayResult {
  const sorted = [...events].sort((a, b) => a.index - b.index);

  let board: CellValue[] = createInitialBoard();
  let turn: PlayerSymbol = 'X';
  let winner: GameWinner = '';
  let winningLine: number[] = [];
  let moveCount = 0;
  let status: GameStatus = 'playing';

  const history: ReplayHistoryEntry[] = [];
  const seenIndices = new Set<number>();

  for (const evt of sorted) {
    if (!Number.isInteger(evt.index) || evt.index < 1) {
      throw new Error(`Index d'événement invalide : ${evt.index}`);
    }
    if (seenIndices.has(evt.index)) {
      throw new Error(`Index d'événement en double : ${evt.index}`);
    }
    seenIndices.add(evt.index);

    if (evt.type === 'move') {
      if (status === 'finished') {
        throw new Error(
          `Coup invalide à l'événement ${evt.index} : la partie est déjà terminée.`
        );
      }
      if (!Number.isInteger(evt.cell) || evt.cell < 0 || evt.cell > 8) {
        throw new Error(
          `Case invalide à l'événement ${evt.index} : ${evt.cell}`
        );
      }
      if (evt.player !== turn) {
        throw new Error(
          `Tour invalide à l'événement ${evt.index} : attendu ${turn}, reçu ${evt.player}.`
        );
      }
      if (board[evt.cell] !== '') {
        throw new Error(
          `Case déjà occupée à l'événement ${evt.index} : case ${evt.cell}.`
        );
      }

      const nextBoard = [...board] as CellValue[];
      nextBoard[evt.cell] = evt.player;
      board = nextBoard;
      moveCount = board.filter((c) => c !== '').length;

      const evaluation = evaluateBoard(board);
      if (evaluation.isFinished) {
        status = 'finished';
        winner = evaluation.winner;
        winningLine = [...evaluation.winningLine];
      } else {
        status = 'playing';
        winner = '';
        winningLine = [];
        turn = evt.player === 'X' ? 'O' : 'X';
      }
    } else if (evt.type === 'restore') {
      const target = evt.restoreToIndex;
      if (!Number.isInteger(target) || target < 0 || target >= evt.index) {
        throw new Error(
          `Index de restauration invalide à l'événement ${evt.index} : ${target}`
        );
      }

      if (target === 0) {
        board = createInitialBoard();
        turn = 'X';
        winner = '';
        winningLine = [];
        moveCount = 0;
        status = 'playing';
      } else {
        const snapshot = history.find((item) => item.index === target);
        if (!snapshot) {
          throw new Error(
            `État cible introuvable pour la restauration à l'événement ${evt.index} : tour ${target}`
          );
        }
        board = [...snapshot.board] as CellValue[];
        turn = snapshot.turn;
        winner = snapshot.winner;
        winningLine = [...snapshot.winningLine];
        moveCount = snapshot.moveCount;
        status = snapshot.status;
      }
    } else {
      throw new Error(`Type d'événement inconnu : ${String((evt as { type: unknown }).type)}`);
    }

    history.push({
      index: evt.index,
      board: [...board] as CellValue[],
      turn,
      winner,
      winningLine: [...winningLine],
      moveCount,
      status,
      event: evt,
    });
  }

  return {
    board,
    turn,
    winner,
    winningLine,
    moveCount,
    status,
    history,
  };
}

export interface ActiveMoveStep {
  player: PlayerSymbol;
  cell: number;
  actor: EventActor;
}

/**
 * Extrait la séquence minimale des coups actifs sur le plateau à l'issue de l'événement `targetIndex`
 * (en tenant compte des événements 'restore'). Utile pour créer une branche « Et si ? ».
 */
export function extractActiveMovesUpTo(
  events: readonly ReplayInputEvent[],
  targetIndex: number
): ActiveMoveStep[] {
  if (targetIndex <= 0) return [];
  const sorted = [...events]
    .filter((e) => e.index <= targetIndex)
    .sort((a, b) => a.index - b.index);

  let activeMoves: ActiveMoveStep[] = [];
  const lengthAtEvent = new Map<number, number>();
  lengthAtEvent.set(0, 0);

  for (const evt of sorted) {
    if (evt.type === 'move') {
      activeMoves.push({
        player: evt.player,
        cell: evt.cell,
        actor: evt.actor ?? 'human',
      });
    } else if (evt.type === 'restore') {
      const targetLen = lengthAtEvent.get(evt.restoreToIndex) ?? 0;
      activeMoves = activeMoves.slice(0, targetLen);
    }
    lengthAtEvent.set(evt.index, activeMoves.length);
  }

  return activeMoves;
}

export interface CanonicalHashInput {
  gameId: string;
  index: number;
  type: EventType;
  player: PlayerSymbol;
  cell: number;
  restoreToIndex: number;
  uid: string;
  actor: EventActor;
  prevHash: string;
}

export function buildCanonicalEventString(input: CanonicalHashInput): string {
  return `${input.gameId}|${input.index}|${input.type}|${input.player}|${input.cell}|${input.restoreToIndex}|${input.uid}|${input.actor}|${input.prevHash}`;
}

export async function computeEventHash(input: CanonicalHashInput): Promise<string> {
  const canonical = buildCanonicalEventString(input);
  const encoded = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export interface IntegrityCheckResult {
  valid: boolean;
  total: number;
  brokenAtIndex: number | null;
  reason?: string;
}

export async function verifyEventHashChain(
  gameId: string,
  events: readonly GameEvent[]
): Promise<IntegrityCheckResult> {
  const sorted = [...events].sort((a, b) => a.index - b.index);
  let expectedPrevHash = 'GENESIS';

  for (let i = 0; i < sorted.length; i++) {
    const evt = sorted[i];
    const expectedIndex = i + 1;
    if (evt.index !== expectedIndex) {
      return {
        valid: false,
        total: sorted.length,
        brokenAtIndex: evt.index,
        reason: `Séquence interrompue : attendu ${expectedIndex}, trouvé ${evt.index}.`,
      };
    }

    if (evt.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        total: sorted.length,
        brokenAtIndex: evt.index,
        reason: 'Le chaînage prevHash ne correspond pas à l’événement précédent.',
      };
    }

    const recomputed = await computeEventHash({
      gameId,
      index: evt.index,
      type: evt.type,
      player: evt.player,
      cell: evt.cell,
      restoreToIndex: evt.restoreToIndex,
      uid: evt.uid,
      actor: evt.actor,
      prevHash: evt.prevHash,
    });

    if (recomputed !== evt.hash) {
      return {
        valid: false,
        total: sorted.length,
        brokenAtIndex: evt.index,
        reason: 'Le hash SHA-256 recalculé diffère du hash enregistré.',
      };
    }

    expectedPrevHash = evt.hash;
  }

  return {
    valid: true,
    total: sorted.length,
    brokenAtIndex: null,
  };
}
