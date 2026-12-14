import { describe, expect, it } from 'vitest';
import { computeInactivityTimeout, evaluateBoard, getBestAiMove } from './gameLogic';
import {
  analyzeGameEvents,
  analyzeSingleMove,
  computeAverageAccuracy,
  computePlayerStats,
} from './analysis';
import {
  computeEventHash,
  extractActiveMovesUpTo,
  replay,
  verifyEventHashChain,
  type ReplayInputEvent,
} from './replay';
import { validateChatMessage } from './chat';
import { countryCodeToFlag, validateWhatsAppNumber } from './countries';
import { computeTurnClock, evaluateTurnTimeoutEligibility } from './timer';
import type { CellValue, GameDocument, GameEvent } from '../types/game';

describe('replay (Event Sourcing pur)', () => {
  it('rejoue une partie normale en cours', () => {
    const events: ReplayInputEvent[] = [
      { index: 1, type: 'move', player: 'X', cell: 4, restoreToIndex: -1 },
      { index: 2, type: 'move', player: 'O', cell: 0, restoreToIndex: -1 },
      { index: 3, type: 'move', player: 'X', cell: 2, restoreToIndex: -1 },
    ];
    const res = replay(events);
    expect(res.board).toEqual(['O', '', 'X', '', 'X', '', '', '', '']);
    expect(res.turn).toBe('O');
    expect(res.moveCount).toBe(3);
    expect(res.status).toBe('playing');
    expect(res.winner).toBe('');
    expect(res.history).toHaveLength(3);
  });

  it('détecte une victoire et la ligne gagnante', () => {
    const events: ReplayInputEvent[] = [
      { index: 1, type: 'move', player: 'X', cell: 0, restoreToIndex: -1 },
      { index: 2, type: 'move', player: 'O', cell: 3, restoreToIndex: -1 },
      { index: 3, type: 'move', player: 'X', cell: 1, restoreToIndex: -1 },
      { index: 4, type: 'move', player: 'O', cell: 4, restoreToIndex: -1 },
      { index: 5, type: 'move', player: 'X', cell: 2, restoreToIndex: -1 },
    ];
    const res = replay(events);
    expect(res.status).toBe('finished');
    expect(res.winner).toBe('X');
    expect(res.winningLine).toEqual([0, 1, 2]);
    expect(res.moveCount).toBe(5);
  });

  it('détecte une égalité sur plateau plein', () => {
    // X O X / X O O / O X X
    const events: ReplayInputEvent[] = [
      { index: 1, type: 'move', player: 'X', cell: 0, restoreToIndex: -1 },
      { index: 2, type: 'move', player: 'O', cell: 1, restoreToIndex: -1 },
      { index: 3, type: 'move', player: 'X', cell: 2, restoreToIndex: -1 },
      { index: 4, type: 'move', player: 'O', cell: 4, restoreToIndex: -1 },
      { index: 5, type: 'move', player: 'X', cell: 3, restoreToIndex: -1 },
      { index: 6, type: 'move', player: 'O', cell: 5, restoreToIndex: -1 },
      { index: 7, type: 'move', player: 'X', cell: 7, restoreToIndex: -1 },
      { index: 8, type: 'move', player: 'O', cell: 6, restoreToIndex: -1 },
      { index: 9, type: 'move', player: 'X', cell: 8, restoreToIndex: -1 },
    ];
    const res = replay(events);
    expect(res.status).toBe('finished');
    expect(res.winner).toBe('draw');
    expect(res.winningLine).toEqual([]);
    expect(res.moveCount).toBe(9);
  });

  it('gère une restauration simple puis de nouveaux coups', () => {
    const events: ReplayInputEvent[] = [
      { index: 1, type: 'move', player: 'X', cell: 0, restoreToIndex: -1 },
      { index: 2, type: 'move', player: 'O', cell: 4, restoreToIndex: -1 },
      { index: 3, type: 'move', player: 'X', cell: 1, restoreToIndex: -1 },
      { index: 4, type: 'restore', player: 'X', cell: -1, restoreToIndex: 2 },
      { index: 5, type: 'move', player: 'X', cell: 8, restoreToIndex: -1 },
    ];
    const res = replay(events);
    expect(res.board).toEqual(['X', '', '', '', 'O', '', '', '', 'X']);
    expect(res.turn).toBe('O');
    expect(res.moveCount).toBe(3);
    expect(res.status).toBe('playing');
  });

  it('gère une restauration après une autre restauration (en tenant compte des restore antérieurs)', () => {
    const events: ReplayInputEvent[] = [
      { index: 1, type: 'move', player: 'X', cell: 0, restoreToIndex: -1 },
      { index: 2, type: 'move', player: 'O', cell: 4, restoreToIndex: -1 },
      { index: 3, type: 'restore', player: 'X', cell: -1, restoreToIndex: 1 }, // board: X à 0, tour O
      { index: 4, type: 'move', player: 'O', cell: 8, restoreToIndex: -1 }, // board: X à 0, O à 8, tour X
      { index: 5, type: 'restore', player: 'X', cell: -1, restoreToIndex: 3 }, // revient à l'état après index 3 (X à 0, tour O)
      { index: 6, type: 'move', player: 'O', cell: 2, restoreToIndex: -1 },
    ];
    const res = replay(events);
    expect(res.board).toEqual(['X', '', 'O', '', '', '', '', '', '']);
    expect(res.turn).toBe('X');
    expect(res.moveCount).toBe(2);
  });

  it('lève une erreur explicite sur case occupée ou mauvais tour', () => {
    expect(() =>
      replay([
        { index: 1, type: 'move', player: 'X', cell: 4, restoreToIndex: -1 },
        { index: 2, type: 'move', player: 'O', cell: 4, restoreToIndex: -1 },
      ])
    ).toThrow(/occupée/i);

    expect(() =>
      replay([
        { index: 1, type: 'move', player: 'X', cell: 4, restoreToIndex: -1 },
        { index: 2, type: 'move', player: 'X', cell: 0, restoreToIndex: -1 },
      ])
    ).toThrow(/Tour invalide/i);
  });

  it('extrait correctement les coups actifs pour créer une branche après des restore et replay donne le plateau et moveCount exacts', () => {
    const events: ReplayInputEvent[] = [
      { index: 1, type: 'move', player: 'X', cell: 0, restoreToIndex: -1, actor: 'human' },
      { index: 2, type: 'move', player: 'O', cell: 4, restoreToIndex: -1, actor: 'ai' },
      { index: 3, type: 'move', player: 'X', cell: 1, restoreToIndex: -1, actor: 'human' },
      { index: 4, type: 'restore', player: 'X', cell: -1, restoreToIndex: 2, actor: 'human' },
      { index: 5, type: 'move', player: 'X', cell: 8, restoreToIndex: -1, actor: 'human' },
    ];

    expect(extractActiveMovesUpTo(events, 0)).toEqual([]);
    const at4 = extractActiveMovesUpTo(events, 4);
    expect(at4).toEqual([
      { player: 'X', cell: 0, actor: 'human' },
      { player: 'O', cell: 4, actor: 'ai' },
    ]);

    const at5 = extractActiveMovesUpTo(events, 5);
    expect(at5).toEqual([
      { player: 'X', cell: 0, actor: 'human' },
      { player: 'O', cell: 4, actor: 'ai' },
      { player: 'X', cell: 8, actor: 'human' },
    ]);

    // Construit la séquence d'événements de la branche (uniquement des move, sans restore) et vérifie replay()
    const branchEvents: ReplayInputEvent[] = at5.map((step, i) => ({
      index: i + 1,
      type: 'move',
      player: step.player,
      cell: step.cell,
      restoreToIndex: -1,
      actor: step.player === 'X' ? 'human' : 'ai',
    }));
    const branchReplay = replay(branchEvents);
    expect(branchReplay.board).toEqual(['X', '', '', '', 'O', '', '', '', 'X']);
    expect(branchReplay.moveCount).toBe(3);
    expect(branchReplay.turn).toBe('O');
  });
});

describe('Minimax niveau difficile', () => {
  it('ne perd jamais sur 1000 parties contre un adversaire aléatoire', () => {
    for (let gameIdx = 0; gameIdx < 1000; gameIdx++) {
      const board: CellValue[] = ['', '', '', '', '', '', '', '', ''];
      let turn: 'X' | 'O' = 'X';

      while (true) {
        if (turn === 'X') {
          const free: number[] = [];
          for (let i = 0; i < 9; i++) {
            if (board[i] === '') free.push(i);
          }
          const choice = free[Math.floor(Math.random() * free.length)];
          board[choice] = 'X';
        } else {
          const aiChoice = getBestAiMove(board);
          expect(aiChoice).toBeGreaterThanOrEqual(0);
          expect(board[aiChoice]).toBe('');
          board[aiChoice] = 'O';
        }

        const evalResult = evaluateBoard(board);
        if (evalResult.isFinished) {
          expect(evalResult.winner).not.toBe('X');
          expect(['O', 'draw']).toContain(evalResult.winner);
          break;
        }
        turn = turn === 'X' ? 'O' : 'X';
      }
    }
  });
});

describe('Chaîne de hash SHA-256', () => {
  it('est déterministe et sensible à la modification d’un seul champ', async () => {
    const baseInput = {
      gameId: 'ABC123',
      index: 1,
      type: 'move' as const,
      player: 'X' as const,
      cell: 4,
      restoreToIndex: -1,
      uid: 'user_1',
      actor: 'human' as const,
      prevHash: 'GENESIS',
    };

    const h1 = await computeEventHash(baseInput);
    const h2 = await computeEventHash({ ...baseInput });
    const hDiff = await computeEventHash({ ...baseInput, cell: 5 });

    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hDiff);
  });

  it('valide une chaîne intacte et détecte une rupture', async () => {
    const hash1 = await computeEventHash({
      gameId: 'ROOM99',
      index: 1,
      type: 'move',
      player: 'X',
      cell: 0,
      restoreToIndex: -1,
      uid: 'u1',
      actor: 'human',
      prevHash: 'GENESIS',
    });
    const hash2 = await computeEventHash({
      gameId: 'ROOM99',
      index: 2,
      type: 'move',
      player: 'O',
      cell: 4,
      restoreToIndex: -1,
      uid: 'u1',
      actor: 'ai',
      prevHash: hash1,
    });

    const validChain: GameEvent[] = [
      {
        index: 1,
        type: 'move',
        player: 'X',
        cell: 0,
        restoreToIndex: -1,
        uid: 'u1',
        actor: 'human',
        prevHash: 'GENESIS',
        hash: hash1,
      },
      {
        index: 2,
        type: 'move',
        player: 'O',
        cell: 4,
        restoreToIndex: -1,
        uid: 'u1',
        actor: 'ai',
        prevHash: hash1,
        hash: hash2,
      },
    ];

    const ok = await verifyEventHashChain('ROOM99', validChain);
    expect(ok.valid).toBe(true);
    expect(ok.total).toBe(2);

    const tampered: GameEvent[] = [
      validChain[0],
      { ...validChain[1], cell: 8 },
    ];
    const broken = await verifyEventHashChain('ROOM99', tampered);
    expect(broken.valid).toBe(false);
    expect(broken.brokenAtIndex).toBe(2);
  });
});

describe('Analyse Minimax post-partie', () => {
  it('classe un coup perdant évitable comme Erreur et indique bestMissedCell', () => {
    // X a 0 et 8, O a 4. O doit jouer un bord (ex: 1 -> valeur 0). Jouer le coin 2 permet la fourchette X en 6 (-1).
    const board: CellValue[] = ['X', '', '', '', 'O', '', '', '', 'X'];
    const errMove = analyzeSingleMove(board, 'O', 2, 4);
    expect(errMove.quality).toBe('Erreur');
    expect(errMove.playedValue).toBe(-1);
    expect(errMove.bestValue).toBe(0);
    expect(errMove.bestMissedCell).not.toBeNull();

    const optMove = analyzeSingleMove(board, 'O', 1, 4);
    expect(optMove.quality).toBe('Excellent');
    expect(optMove.playedValue).toBe(0);
    expect(optMove.bestMissedCell).toBeNull();
  });

  it('classe une victoire forcée manquée (0 au lieu de +1) comme Imprécision', () => {
    // Position du défi #1 : X O X / O . . / . . . -> case 4 (centre) ou 6/8 force la victoire (+1), alors qu'un coup faible donne 0
    const board: CellValue[] = ['X', 'O', 'X', 'O', '', '', '', '', ''];
    const bestCheck = analyzeSingleMove(board, 'X', 4, 5);
    expect(bestCheck.bestValue).toBe(1);

    const drawOption = bestCheck.allOptions.find((o) => o.value === 0);
    expect(drawOption).toBeDefined();
    if (drawOption) {
      const impMove = analyzeSingleMove(board, 'X', drawOption.cell, 5);
      expect(impMove.quality).toBe('Imprécision');
      expect(impMove.playedValue).toBe(0);
      expect(impMove.bestValue).toBe(1);
      expect(impMove.bestMissedCell).not.toBeNull();
    }
  });

  it('calcule correctement la précision par joueur sur une partie complète', () => {
    const events: ReplayInputEvent[] = [
      { index: 1, type: 'move', player: 'X', cell: 0, restoreToIndex: -1 },
      { index: 2, type: 'move', player: 'O', cell: 1, restoreToIndex: -1 }, // Erreur car permet fourchette à X
      { index: 3, type: 'move', player: 'X', cell: 4, restoreToIndex: -1 }, // Excellent
      { index: 4, type: 'move', player: 'O', cell: 8, restoreToIndex: -1 },
      { index: 5, type: 'move', player: 'X', cell: 3, restoreToIndex: -1 },
      { index: 6, type: 'move', player: 'O', cell: 6, restoreToIndex: -1 },
      { index: 7, type: 'move', player: 'X', cell: 5, restoreToIndex: -1 }, // X gagne en ligne du milieu (3,4,5)
    ];

    const summary = analyzeGameEvents(events);
    expect(summary.moves).toHaveLength(7);
    expect(summary.accuracyX).toBe(100);
    expect(summary.accuracyO).not.toBeNull();
    expect(summary.accuracyO!).toBeLessThan(100);

    const mockGame: GameDocument = {
      code: 'TST123',
      mode: 'ai',
      status: 'finished',
      board: ['X', 'O', '', 'X', 'X', 'X', 'O', '', 'O'],
      turn: 'O',
      winner: 'X',
      winningLine: [3, 4, 5],
      moveCount: 7,
      eventCount: 7,
      endReason: 'win',
      aiLevel: 'easy',
      branchOfGameId: '',
      branchFromIndex: 0,
      playerXId: 'u1',
      playerXName: 'Joueur',
      playerXPhoto: '',
      playerOId: 'AI',
      playerOName: 'IA',
      playerOPhoto: '',
      participants: ['u1'],
    };
    expect(computeAverageAccuracy([{ game: mockGame, events }], 'u1')).toBe(100);

    const stats = computePlayerStats([mockGame], 'u1');
    expect(stats.wins).toBe(1);
    expect(stats.draws).toBe(0);
    expect(stats.losses).toBe(0);
    expect(stats.winRate).toBe(100);
    expect(stats.bestStreak).toBe(1);
  });
});

describe('Décompte d’inactivité multijoueur', () => {
  it('décompte 60 s pendant le tour adverse et autorise la réclamation uniquement après 60 s', () => {
    const baseTime = 1_700_000_000_000;

    // À 25 s d'attente pendant le tour de O (je suis X) -> reste 35 s, pas encore réclamable
    const at25 = computeInactivityTimeout({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'O',
      mySymbol: 'X',
      updatedAtMs: baseTime,
      nowMs: baseTime + 25_000,
    });
    expect(at25.elapsedSeconds).toBe(25);
    expect(at25.remainingSeconds).toBe(35);
    expect(at25.canClaimTimeout).toBe(false);

    // À exactement 60 s -> règle Firestore impose strictement > 60 s
    const at60 = computeInactivityTimeout({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'O',
      mySymbol: 'X',
      updatedAtMs: baseTime,
      nowMs: baseTime + 60_000,
    });
    expect(at60.elapsedSeconds).toBe(60);
    expect(at60.remainingSeconds).toBe(0);
    expect(at60.canClaimTimeout).toBe(false);

    // À 61 s -> réclamable
    const at61 = computeInactivityTimeout({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'O',
      mySymbol: 'X',
      updatedAtMs: baseTime,
      nowMs: baseTime + 61_000,
    });
    expect(at61.elapsedSeconds).toBe(61);
    expect(at61.remainingSeconds).toBe(0);
    expect(at61.canClaimTimeout).toBe(true);
  });

  it('refuse la réclamation pendant mon tour, en mode IA ou si la partie est terminée', () => {
    const baseTime = 1_700_000_000_000;

    expect(
      computeInactivityTimeout({
        mode: 'multiplayer',
        status: 'playing',
        turn: 'X',
        mySymbol: 'X',
        updatedAtMs: baseTime,
        nowMs: baseTime + 90_000,
      }).canClaimTimeout
    ).toBe(false);

    expect(
      computeInactivityTimeout({
        mode: 'ai',
        status: 'playing',
        turn: 'O',
        mySymbol: 'X',
        updatedAtMs: baseTime,
        nowMs: baseTime + 90_000,
      }).canClaimTimeout
    ).toBe(false);

    expect(
      computeInactivityTimeout({
        mode: 'multiplayer',
        status: 'finished',
        turn: 'O',
        mySymbol: 'X',
        updatedAtMs: baseTime,
        nowMs: baseTime + 90_000,
      }).canClaimTimeout
    ).toBe(false);
  });
});

describe('Phase B : Validation du chat court', () => {
  it('accepte un texte entre 1 et 140 caractères sans lien', () => {
    const ok = validateChatMessage('text', '  Bien joué !  ');
    expect(ok.valid).toBe(true);
    expect(ok.text).toBe('Bien joué !');
  });

  it('refuse un message vide ou dépassant 140 caractères', () => {
    expect(validateChatMessage('text', '   ').valid).toBe(false);
    expect(validateChatMessage('text', 'a'.repeat(141)).valid).toBe(false);
  });

  it('refuse les liens (http, www., .com) quelle que soit la casse', () => {
    expect(validateChatMessage('text', 'Va sur http://exemple.fr').valid).toBe(false);
    expect(validateChatMessage('text', 'Regarde HTTPS://site.org').valid).toBe(false);
    expect(validateChatMessage('text', 'Visite WWW.monjeu.fr').valid).toBe(false);
    expect(validateChatMessage('text', 'Mon site exemple.COM').valid).toBe(false);
  });

  it('valide strictement la liste des 5 réactions autorisées', () => {
    expect(validateChatMessage('reaction', '👏').valid).toBe(true);
    expect(validateChatMessage('reaction', '🔥').valid).toBe(true);
    expect(validateChatMessage('reaction', '❤️').valid).toBe(false);
    expect(validateChatMessage('reaction', 'bravo').valid).toBe(false);
  });
});

describe('Phase B : Drapeau pays et numéro WhatsApp E.164', () => {
  it('construit le drapeau emoji depuis le code pays ISO 2 lettres', () => {
    expect(countryCodeToFlag('FR')).toBe('🇫🇷');
    expect(countryCodeToFlag('sn')).toBe('🇸🇳');
    expect(countryCodeToFlag('US')).toBe('🇺🇸');
    expect(countryCodeToFlag('')).toBe('');
    expect(countryCodeToFlag('FRA')).toBe('');
    expect(countryCodeToFlag('12')).toBe('');
  });

  it('valide le format E.164 (^\\+[0-9]{7,15}$) après nettoyage des séparateurs', () => {
    const ok = validateWhatsAppNumber('+33 6 12-34-56-78');
    expect(ok.valid).toBe(true);
    expect(ok.formatted).toBe('+33612345678');

    expect(validateWhatsAppNumber('0612345678').valid).toBe(false);
    expect(validateWhatsAppNumber('+123456').valid).toBe(false);
    expect(validateWhatsAppNumber('+1234567890123456').valid).toBe(false);
    expect(validateWhatsAppNumber('+33abc1234').valid).toBe(false);
  });
});

describe('Phase B : Chrono, serverOffset et éligibilité fin par temps', () => {
  it('calcule le temps restant en tenant compte de serverOffset', () => {
    const updatedAtMs = 1_700_000_000_000;
    // Horloge locale en retard de 2000 ms (serverOffsetMs = +2000) -> 6000 ms écoulées sur 10 s
    const state = computeTurnClock({
      updatedAtMs,
      turnSeconds: 10,
      serverOffsetMs: 2_000,
      nowMs: updatedAtMs + 4_000,
    });
    expect(state.enabled).toBe(true);
    expect(state.elapsedMs).toBe(6_000);
    expect(state.remainingMs).toBe(4_000);
    expect(state.remainingSeconds).toBe(4);
    expect(state.expired).toBe(false);

    const disabled = computeTurnClock({
      updatedAtMs,
      turnSeconds: 0,
      serverOffsetMs: 0,
      nowMs: updatedAtMs + 5_000,
    });
    expect(disabled.enabled).toBe(false);
  });

  it('autorise le joueur actif à déclarer forfait à turnSeconds et l’adversaire après turnSeconds + 2 s', () => {
    const base = 1_700_000_000_000;

    // Avant turnSeconds (9.5 s sur 10 s) : personne ne peut clore par temps
    const before = evaluateTurnTimeoutEligibility({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'X',
      mySymbol: 'X',
      turnSeconds: 10,
      updatedAtMs: base,
      serverOffsetMs: 0,
      nowMs: base + 9_500,
    });
    expect(before.activePlayerCanForfeit).toBe(false);

    // À exactement 10 s : le joueur actif X peut écrire sa défaite
    const atTurnSeconds = evaluateTurnTimeoutEligibility({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'X',
      mySymbol: 'X',
      turnSeconds: 10,
      updatedAtMs: base,
      serverOffsetMs: 0,
      nowMs: base + 10_000,
    });
    expect(atTurnSeconds.activePlayerCanForfeit).toBe(true);

    // À 10 s et à 12 s exactement, l'adversaire O NE PEUT PAS encore réclamer (grâce > 2 s)
    const oppAt10 = evaluateTurnTimeoutEligibility({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'X',
      mySymbol: 'O',
      turnSeconds: 10,
      updatedAtMs: base,
      serverOffsetMs: 0,
      nowMs: base + 10_000,
    });
    expect(oppAt10.opponentCanClaim).toBe(false);

    const oppAt12Exact = evaluateTurnTimeoutEligibility({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'X',
      mySymbol: 'O',
      turnSeconds: 10,
      updatedAtMs: base,
      serverOffsetMs: 0,
      nowMs: base + 12_000,
    });
    expect(oppAt12Exact.opponentCanClaim).toBe(false);

    // Strictement après 12 s (12 001 ms) : l'adversaire O peut réclamer
    const oppAfterGrace = evaluateTurnTimeoutEligibility({
      mode: 'multiplayer',
      status: 'playing',
      turn: 'X',
      mySymbol: 'O',
      turnSeconds: 10,
      updatedAtMs: base,
      serverOffsetMs: 0,
      nowMs: base + 12_001,
    });
    expect(oppAfterGrace.opponentCanClaim).toBe(true);
  });

  it('applique défaite stricte en IA 5/10/15 s et coup aléatoire en IA >= 20 s', () => {
    const base = 1_700_000_000_000;

    for (const sec of [5, 10, 15]) {
      const res = evaluateTurnTimeoutEligibility({
        mode: 'ai',
        status: 'playing',
        turn: 'X',
        mySymbol: 'X',
        turnSeconds: sec,
        updatedAtMs: base,
        serverOffsetMs: 0,
        nowMs: base + sec * 1000,
      });
      expect(res.aiShouldForfeit).toBe(true);
      expect(res.aiShouldRandomMove).toBe(false);
    }

    for (const sec of [20, 30, 45, 60]) {
      const res = evaluateTurnTimeoutEligibility({
        mode: 'ai',
        status: 'playing',
        turn: 'X',
        mySymbol: 'X',
        turnSeconds: sec,
        updatedAtMs: base,
        serverOffsetMs: 0,
        nowMs: base + sec * 1000,
      });
      expect(res.aiShouldForfeit).toBe(false);
      expect(res.aiShouldRandomMove).toBe(true);
    }
  });
});

