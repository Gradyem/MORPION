import { describe, expect, it } from 'vitest';
import {
  advance,
  buildBotEntrant,
  computeLeagueStandings,
  estimateDuration,
  generateTournamentMatches,
  recommendTurnSeconds,
  resolveBotVsBotWinner,
  shufflePlayers,
  verifyTournamentIntegrity,
} from './tournament';
import type {
  GameDocument,
  TournamentDocument,
  TournamentEntrant,
  TournamentFormat,
  TournamentMatch,
} from '../types/game';

function makeEntrants(count: number, bots = true): TournamentEntrant[] {
  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    if (bots) {
      return {
        ...buildBotEntrant(num),
        joinedAt: new Date(1_700_000_000_000),
      };
    }
    return {
      uid: `u${num}`,
      name: `Joueur ${num}`,
      photo: '',
      country: 'FR',
      isBot: false,
      ready: true,
      seed: 0,
      joinedAt: new Date(1_700_000_000_000),
    };
  });
}

function makeRunningTournament(params: {
  code?: string;
  format: TournamentFormat;
  entrants: TournamentEntrant[];
  shuffleSeed: number;
  turnSeconds?: 10;
}): {
  tournament: TournamentDocument;
  entrants: TournamentEntrant[];
  matches: TournamentMatch[];
} {
  const code = params.code ?? 'TRP999';
  const uids = params.entrants.map((e) => e.uid);
  const seedOrder = shufflePlayers(uids, params.shuffleSeed);
  const generated = generateTournamentMatches(seedOrder, params.format);

  const seedByUid = new Map(seedOrder.map((u, i) => [u, i + 1]));
  const seededEntrants = params.entrants.map((e) => ({
    ...e,
    seed: seedByUid.get(e.uid) ?? 0,
  }));

  const tournament: TournamentDocument = {
    code,
    name: 'Test Champ',
    creatorId: params.entrants[0].uid,
    creatorName: params.entrants[0].name,
    format: params.format,
    maxPlayers: params.entrants.length,
    turnSeconds: params.turnSeconds ?? 10,
    openSpectate: true,
    status: 'running',
    players: uids,
    readyCount: uids.length,
    shuffleSeed: params.shuffleSeed,
    seedOrder,
    currentRound: 1,
    totalRounds: generated.totalRounds,
    totalMatches: generated.totalMatches,
    matchesFinished: 0,
    points: {},
    wins: {},
    championId: '',
    championName: '',
  };

  return {
    tournament,
    entrants: seededEntrants,
    matches: generated.matches.map((m) => ({ ...m })),
  };
}

function simulateTournamentToCompletion(params: {
  n: number;
  format: TournamentFormat;
  shuffleSeed: number;
  allBots?: boolean;
}): {
  tournament: TournamentDocument;
  matches: TournamentMatch[];
  steps: number;
} {
  const entrants = makeEntrants(params.n, params.allBots ?? false);
  // Premier joueur toujours humain pour pouvoir agir en tant qu'arbitre
  entrants[0] = {
    uid: 'human_1',
    name: 'Alice',
    photo: '',
    country: 'FR',
    isBot: false,
    ready: true,
    seed: 0,
    joinedAt: new Date(1_700_000_000_000),
  };

  const state = makeRunningTournament({
    format: params.format,
    entrants,
    shuffleSeed: params.shuffleSeed,
  });

  const tournament = state.tournament;
  const seededEntrants = state.entrants;
  let matches = state.matches;
  const gamesByCode: Record<string, GameDocument | null> = {};
  let nowMs = 1_700_000_000_000;
  let steps = 0;

  while (tournament.status === 'running' && steps < 500) {
    steps++;
    const actions = advance({
      currentUid: 'human_1',
      tournament,
      entrants: seededEntrants,
      matches,
      gamesByCode,
      nowMs,
    });

    if (actions.length === 0) {
      // S'il reste des matchs 'playing', on simule leur résolution déterministe en jeu terminé
      let progressed = false;
      for (const m of matches) {
        if (m.status === 'playing' && m.gameCode) {
          progressed = true;
          const drawLeague = params.format === 'league' && (m.round + m.slot) % 3 === 0;
          const winnerSymbol = drawLeague ? 'draw' : (m.slot + m.attempt) % 2 === 0 ? 'X' : 'O';
          gamesByCode[m.gameCode] = {
            code: m.gameCode,
            mode: 'multiplayer',
            status: 'finished',
            board: ['X', 'X', 'X', 'O', 'O', '', '', '', ''],
            turn: 'O',
            winner: winnerSymbol,
            winningLine: drawLeague ? [] : [0, 1, 2],
            moveCount: 5,
            eventCount: 5,
            endReason: drawLeague ? 'draw' : 'win',
            aiLevel: '',
            branchOfGameId: '',
            branchFromIndex: 0,
            turnSeconds: 10,
            tournamentId: tournament.code,
            matchId: m.id,
            playerXId: m.xId,
            playerXName: 'X',
            playerXPhoto: '',
            playerXCountry: 'FR',
            playerOId: m.oId,
            playerOName: 'O',
            playerOPhoto: '',
            playerOCountry: 'FR',
            participants: [m.xId, m.oId],
          };
        }
      }
      if (!progressed) {
        throw new Error(`Blocage de la simulation à l'étape ${steps}`);
      }
      nowMs += 1000;
      continue;
    }

    for (const action of actions) {
      if (action.type === 'fill_feeders') {
        matches = matches.map((m) =>
          m.id === action.matchId
            ? {
                ...m,
                playerAId: action.playerAId,
                seedA: action.seedA,
                playerBId: action.playerBId,
                seedB: action.seedB,
              }
            : m
        );
      } else if (action.type === 'resolve_bot_match') {
        matches = matches.map((m) =>
          m.id === action.matchId
            ? { ...m, status: 'finished', winnerId: action.winnerId, resultType: 'auto' }
            : m
        );
        tournament.matchesFinished += 1;
      } else if (action.type === 'start_match') {
        matches = matches.map((m) =>
          m.id === action.matchId
            ? {
                ...m,
                xId: action.xId,
                oId: action.oId,
                gameCode: action.gameCode,
                status: 'playing',
                startedAt: new Date(nowMs),
              }
            : m
        );
        gamesByCode[action.gameCode] = {
          code: action.gameCode,
          mode: 'multiplayer',
          status: 'playing',
          board: ['', '', '', '', '', '', '', '', ''],
          turn: 'X',
          winner: '',
          winningLine: [],
          moveCount: 0,
          eventCount: 0,
          endReason: '',
          aiLevel: '',
          branchOfGameId: '',
          branchFromIndex: 0,
          turnSeconds: 10,
          tournamentId: tournament.code,
          matchId: action.matchId,
          playerXId: action.xId,
          playerXName: 'X',
          playerXPhoto: '',
          playerXCountry: 'FR',
          playerOId: action.oId,
          playerOName: 'O',
          playerOPhoto: '',
          playerOCountry: 'FR',
          participants: [action.xId, action.oId],
        };
      } else if (action.type === 'replay_draw') {
        matches = matches.map((m) =>
          m.id === action.matchId
            ? {
                ...m,
                attempt: action.attempt,
                xId: action.xId,
                oId: action.oId,
                gameCode: action.gameCode,
                startedAt: new Date(nowMs),
              }
            : m
        );
      } else if (action.type === 'finish_match') {
        const target = matches.find((m) => m.id === action.matchId)!;
        matches = matches.map((m) =>
          m.id === action.matchId
            ? { ...m, status: 'finished', winnerId: action.winnerId, resultType: action.resultType }
            : m
        );
        tournament.matchesFinished += 1;
        if (tournament.format === 'league') {
          if (action.resultType === 'draw' || action.winnerId === '') {
            tournament.points[target.playerAId] = (tournament.points[target.playerAId] ?? 0) + 1;
            tournament.points[target.playerBId] = (tournament.points[target.playerBId] ?? 0) + 1;
          } else {
            tournament.points[action.winnerId] = (tournament.points[action.winnerId] ?? 0) + 3;
            tournament.wins[action.winnerId] = (tournament.wins[action.winnerId] ?? 0) + 1;
          }
        }
      } else if (action.type === 'advance_round') {
        tournament.currentRound = action.nextRound;
      } else if (action.type === 'finish_tournament') {
        tournament.status = 'finished';
        tournament.championId = action.championId;
        tournament.championName = action.championName;
      }
    }
  }

  return { tournament, matches, steps };
}

describe('Phase C : Tirage reproductible et intégrité', () => {
  it('reproduit exactement le même mélange pour une graine donnée et détecte toute altération', () => {
    const uids = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
    const s1 = shufflePlayers(uids, 424242);
    const s2 = shufflePlayers(uids, 424242);
    const sDiff = shufflePlayers(uids, 999999);

    expect(s1).toEqual(s2);
    expect(s1).toHaveLength(6);
    expect(new Set(s1)).toEqual(new Set(uids));
    expect(s1).not.toEqual(sDiff);

    const entrants = makeEntrants(6, false);
    const { tournament, matches } = makeRunningTournament({
      format: 'league',
      entrants,
      shuffleSeed: 424242,
    });
    expect(verifyTournamentIntegrity(tournament, matches).valid).toBe(true);

    // Altération de l'ordre des seeds
    const tamperedTournament: TournamentDocument = {
      ...tournament,
      seedOrder: [...tournament.seedOrder].reverse(),
    };
    expect(verifyTournamentIntegrity(tamperedTournament, matches).valid).toBe(false);

    // Altération d'un appariement
    const tamperedMatches = matches.map((m, idx) =>
      idx === 0 ? { ...m, playerAId: 'hacker_uid' } : m
    );
    expect(verifyTournamentIntegrity(tournament, tamperedMatches).valid).toBe(false);
  });
});

describe('Phase C : Ligue (méthode du cercle, 3 à 6 joueurs) et classement', () => {
  it('planifie chaque paire exactement une fois et aucun joueur deux fois dans le même tour (3 à 6)', () => {
    for (let n = 3; n <= 6; n++) {
      const uids = Array.from({ length: n }, (_, i) => `p${i + 1}`);
      const gen = generateTournamentMatches(uids, 'league');
      const expectedPairs = (n * (n - 1)) / 2;
      expect(gen.totalMatches).toBe(expectedPairs);
      expect(gen.matches).toHaveLength(expectedPairs);

      const seenPairs = new Set<string>();
      const roundPlayers = new Map<number, Set<string>>();

      for (const m of gen.matches) {
        expect(m.playerAId).not.toBe(m.playerBId);
        const pairKey = [m.playerAId, m.playerBId].sort().join(':');
        expect(seenPairs.has(pairKey)).toBe(false);
        seenPairs.add(pairKey);

        const set = roundPlayers.get(m.round) ?? new Set<string>();
        expect(set.has(m.playerAId)).toBe(false);
        expect(set.has(m.playerBId)).toBe(false);
        set.add(m.playerAId);
        set.add(m.playerBId);
        roundPlayers.set(m.round, set);
      }

      expect(seenPairs.size).toBe(expectedPairs);
    }
  });

  it('classe par points (3/1/0), victoires, confrontation directe puis seed', () => {
    const entrants: TournamentEntrant[] = [
      { uid: 'A', name: 'Alice', photo: '', country: 'FR', isBot: false, ready: true, seed: 2 },
      { uid: 'B', name: 'Bob', photo: '', country: 'FR', isBot: false, ready: true, seed: 1 },
      { uid: 'C', name: 'Chloé', photo: '', country: 'FR', isBot: false, ready: true, seed: 3 },
      { uid: 'D', name: 'Dan', photo: '', country: 'FR', isBot: false, ready: true, seed: 4 },
    ];

    // A et B ont chacun 4 points (1V, 1N, 1D) -> B a battu A en confrontation directe => B devant A
    const matches: TournamentMatch[] = [
      {
        id: 'r1_m1',
        round: 1,
        slot: 1,
        playerAId: 'A',
        playerBId: 'B',
        seedA: 2,
        seedB: 1,
        feederA: '',
        feederB: '',
        xId: 'A',
        oId: 'B',
        gameCode: 'G1',
        attempt: 0,
        status: 'finished',
        winnerId: 'B', // B bat A (3 pts h2h pour B)
        resultType: 'win',
      },
      {
        id: 'r1_m2',
        round: 1,
        slot: 2,
        playerAId: 'C',
        playerBId: 'D',
        seedA: 3,
        seedB: 4,
        feederA: '',
        feederB: '',
        xId: 'C',
        oId: 'D',
        gameCode: 'G2',
        attempt: 0,
        status: 'finished',
        winnerId: 'C', // C bat D
        resultType: 'win',
      },
      {
        id: 'r2_m1',
        round: 2,
        slot: 1,
        playerAId: 'A',
        playerBId: 'C',
        seedA: 2,
        seedB: 3,
        feederA: '',
        feederB: '',
        xId: 'A',
        oId: 'C',
        gameCode: 'G3',
        attempt: 0,
        status: 'finished',
        winnerId: 'A', // A bat C
        resultType: 'win',
      },
      {
        id: 'r2_m2',
        round: 2,
        slot: 2,
        playerAId: 'B',
        playerBId: 'D',
        seedA: 1,
        seedB: 4,
        feederA: '',
        feederB: '',
        xId: 'B',
        oId: 'D',
        gameCode: 'G4',
        attempt: 0,
        status: 'finished',
        winnerId: '', // B nul contre D -> B=4 pts (1V,1N), D=1 pt
        resultType: 'draw',
      },
      {
        id: 'r3_m1',
        round: 3,
        slot: 1,
        playerAId: 'A',
        playerBId: 'D',
        seedA: 2,
        seedB: 4,
        feederA: '',
        feederB: '',
        xId: 'A',
        oId: 'D',
        gameCode: 'G5',
        attempt: 0,
        status: 'finished',
        winnerId: '', // A nul contre D -> A=4 pts (1V,1N), D=2 pts
        resultType: 'draw',
      },
      {
        id: 'r3_m2',
        round: 3,
        slot: 2,
        playerAId: 'B',
        playerBId: 'C',
        seedA: 1,
        seedB: 3,
        feederA: '',
        feederB: '',
        xId: 'B',
        oId: 'C',
        gameCode: 'G6',
        attempt: 0,
        status: 'finished',
        winnerId: 'C', // C bat B -> C=6 pts (2V)
        resultType: 'win',
      },
    ];

    const standings = computeLeagueStandings(entrants, matches);
    expect(standings.map((r) => r.uid)).toEqual(['C', 'B', 'A', 'D']);
    expect(standings[0].points).toBe(6);
    expect(standings[1].points).toBe(4);
    expect(standings[2].points).toBe(4);
    expect(standings[3].points).toBe(2);
  });
});

describe('Phase C : Moteur advance() et simulations complètes', () => {
  it('est idempotent et ne démarre jamais un match dont les feeders ne sont pas terminés', () => {
    const entrants = makeEntrants(4, false);
    const { tournament, matches } = makeRunningTournament({
      format: 'knockout',
      entrants,
      shuffleSeed: 12345,
    });

    const a1 = advance({
      currentUid: entrants[0].uid,
      tournament,
      entrants,
      matches,
      gamesByCode: {},
      nowMs: 1_700_000_000_000,
    });
    const a2 = advance({
      currentUid: entrants[0].uid,
      tournament,
      entrants,
      matches,
      gamesByCode: {},
      nowMs: 1_700_000_000_000,
    });
    expect(a1).toEqual(a2);

    // La finale r2_m1 ne doit JAMAIS apparaître dans start_match ni fill_feeders tant que r1_m1 / r1_m2 sont pending
    expect(a1.some((act) => act.type === 'start_match' && act.matchId === 'r2_m1')).toBe(false);
    expect(a1.some((act) => act.type === 'fill_feeders' && act.matchId === 'r2_m1')).toBe(false);
    expect(a1.filter((act) => act.type === 'start_match').map((act) => act.matchId)).toEqual([
      'r1_m1',
      'r1_m2',
    ]);
  });

  it('simule jusqu’au bout tous les championnats à élimination directe (3 à 20 joueurs)', () => {
    for (let n = 3; n <= 20; n++) {
      const res = simulateTournamentToCompletion({
        n,
        format: 'knockout',
        shuffleSeed: 1000 + n,
        allBots: true,
      });
      expect(res.tournament.status).toBe('finished');
      expect(res.tournament.championId).not.toBe('');
      expect(res.tournament.players).toContain(res.tournament.championId);
      expect(res.matches.every((m) => m.status === 'finished')).toBe(true);
      expect(res.tournament.matchesFinished).toBe(res.tournament.totalMatches);
    }
  });

  it('simule jusqu’au bout tous les championnats de ligue (3 à 6 joueurs)', () => {
    for (let n = 3; n <= 6; n++) {
      const res = simulateTournamentToCompletion({
        n,
        format: 'league',
        shuffleSeed: 5000 + n,
        allBots: false,
      });
      expect(res.tournament.status).toBe('finished');
      expect(res.tournament.championId).not.toBe('');
      expect(res.tournament.players).toContain(res.tournament.championId);
      expect(res.matches.every((m) => m.status === 'finished')).toBe(true);
      expect(res.tournament.matchesFinished).toBe(res.tournament.totalMatches);
    }
  });

  it('gère les nuls en élimination (rejeu en inversant X/O puis tiebreak après 3 nuls)', () => {
    const entrants = makeEntrants(4, false);
    const { tournament, matches } = makeRunningTournament({
      code: 'DRAW01',
      format: 'knockout',
      entrants,
      shuffleSeed: 777,
    });

    const m1 = matches[0];
    const playingMatch: TournamentMatch = {
      ...m1,
      xId: m1.playerAId,
      oId: m1.playerBId,
      gameCode: 'TDRAW01_r1_m1_0',
      attempt: 0,
      status: 'playing',
      startedAt: new Date(1_700_000_000_000),
    };
    const updatedMatches = [playingMatch, ...matches.slice(1)];

    const drawGame: GameDocument = {
      code: 'TDRAW01_r1_m1_0',
      mode: 'multiplayer',
      status: 'finished',
      board: ['X', 'O', 'X', 'O', 'X', 'X', 'O', 'X', 'O'],
      turn: 'O',
      winner: 'draw',
      winningLine: [],
      moveCount: 9,
      playerXId: playingMatch.xId,
      playerXName: 'A',
      playerXPhoto: '',
      playerOId: playingMatch.oId,
      playerOName: 'B',
      playerOPhoto: '',
      participants: [playingMatch.xId, playingMatch.oId],
    };

    // Tentative 0 -> replay_draw avec attempt=1 et X/O inversés
    const act0 = advance({
      currentUid: entrants[0].uid,
      tournament,
      entrants,
      matches: updatedMatches,
      gamesByCode: { TDRAW01_r1_m1_0: drawGame },
      nowMs: 1_700_000_010_000,
    });
    const replay1 = act0.find((a) => a.type === 'replay_draw');
    expect(replay1).toEqual({
      type: 'replay_draw',
      matchId: 'r1_m1',
      attempt: 1,
      xId: playingMatch.oId,
      oId: playingMatch.xId,
      gameCode: 'TDRAW01_r1_m1_1',
    });

    // Tentative 2 (3e match nul) -> tiebreak au plus petit seed
    const attempt2Match: TournamentMatch = {
      ...playingMatch,
      attempt: 2,
      gameCode: 'TDRAW01_r1_m1_2',
    };
    const expectedSeedWinner =
      attempt2Match.seedA <= attempt2Match.seedB ? attempt2Match.playerAId : attempt2Match.playerBId;

    const act2 = advance({
      currentUid: entrants[0].uid,
      tournament,
      entrants,
      matches: [attempt2Match, ...matches.slice(1)],
      gamesByCode: { TDRAW01_r1_m1_2: { ...drawGame, code: 'TDRAW01_r1_m1_2' } },
      nowMs: 1_700_000_010_000,
    });
    const tiebreak = act2.find((a) => a.type === 'finish_match' && a.matchId === 'r1_m1');
    expect(tiebreak).toEqual({
      type: 'finish_match',
      matchId: 'r1_m1',
      winnerId: expectedSeedWinner,
      resultType: 'tiebreak',
    });
  });

  it('applique les forfaits de départ (> 60 s) si la partie n’existe pas ou reste en waiting', () => {
    const entrants = makeEntrants(4, false);
    const { tournament, matches } = makeRunningTournament({
      code: 'WLK001',
      format: 'knockout',
      entrants,
      shuffleSeed: 321,
    });

    const baseStarted = 1_700_000_000_000;
    const m1: TournamentMatch = {
      ...matches[0],
      xId: matches[0].playerBId,
      oId: matches[0].playerAId,
      gameCode: 'TWLK001_r1_m1_0',
      status: 'playing',
      startedAt: new Date(baseStarted),
    };

    // À 60 s exactement : pas de forfait
    const at60 = advance({
      currentUid: entrants[0].uid,
      tournament,
      entrants,
      matches: [m1, ...matches.slice(1)],
      gamesByCode: { TWLK001_r1_m1_0: null },
      nowMs: baseStarted + 60_000,
    });
    expect(at60.some((a) => a.type === 'finish_match' && a.matchId === 'r1_m1')).toBe(false);

    // À 61 s sans document de partie -> plus petit seed gagne ('walkover')
    const smallerSeedUid = m1.seedA <= m1.seedB ? m1.playerAId : m1.playerBId;
    const missingGameWalkover = advance({
      currentUid: entrants[0].uid,
      tournament,
      entrants,
      matches: [m1, ...matches.slice(1)],
      gamesByCode: { TWLK001_r1_m1_0: null },
      nowMs: baseStarted + 61_000,
    });
    expect(
      missingGameWalkover.find((a) => a.type === 'finish_match' && a.matchId === 'r1_m1')
    ).toEqual({
      type: 'finish_match',
      matchId: 'r1_m1',
      winnerId: smallerSeedUid,
      resultType: 'walkover',
    });

    // À 61 s avec partie toujours en 'waiting' -> xId gagne ('walkover')
    const waitingGame: GameDocument = {
      code: 'TWLK001_r1_m1_0',
      mode: 'multiplayer',
      status: 'waiting',
      board: ['', '', '', '', '', '', '', '', ''],
      turn: 'X',
      winner: '',
      winningLine: [],
      moveCount: 0,
      playerXId: m1.xId,
      playerXName: 'X',
      playerXPhoto: '',
      playerOId: '',
      playerOName: '',
      playerOPhoto: '',
      participants: [m1.xId],
    };
    const waitingWalkover = advance({
      currentUid: entrants[0].uid,
      tournament,
      entrants,
      matches: [m1, ...matches.slice(1)],
      gamesByCode: { TWLK001_r1_m1_0: waitingGame },
      nowMs: baseStarted + 61_000,
    });
    expect(
      waitingWalkover.find((a) => a.type === 'finish_match' && a.matchId === 'r1_m1')
    ).toEqual({
      type: 'finish_match',
      matchId: 'r1_m1',
      winnerId: m1.xId,
      resultType: 'walkover',
    });
  });

  it('résout déterministement Bot vs Bot par parité de hash', () => {
    const w1 = resolveBotVsBotWinner(1234, 'r1_m1', 'BOT_1', 'BOT_2');
    const w2 = resolveBotVsBotWinner(1234, 'r1_m1', 'BOT_1', 'BOT_2');
    expect(w1).toBe(w2);
    expect(['BOT_1', 'BOT_2']).toContain(w1);
  });
});

describe('Phase C : estimateDuration et recommendTurnSeconds', () => {
  it('calcule les tours, durée max, durée typique et matchs simultanés', () => {
    // Élimination à 8 joueurs, 10 s/coup : 3 tours, max/tour = (90+60)*3 = 450 s -> total max 1350 s (23 min)
    const ko = estimateDuration(8, 'knockout', 10);
    expect(ko.rounds).toBe(3);
    expect(ko.maxRoundSeconds).toBe(450);
    expect(ko.maxTotalSeconds).toBe(1350);
    expect(ko.concurrentMatches).toBe(4);
    expect(ko.typicalTotalSeconds).toBe(Math.round(1350 * 0.4 + 3 * 20));

    // Ligue impaire à 5 joueurs, 10 s/coup : 5 tours, max/tour = 150 s -> total max 750 s (13 min)
    const lg5 = estimateDuration(5, 'league', 10);
    expect(lg5.rounds).toBe(5);
    expect(lg5.maxRoundSeconds).toBe(150);
    expect(lg5.maxTotalSeconds).toBe(750);
    expect(lg5.concurrentMatches).toBe(2);
  });

  it('recommande le plus grand turnSeconds tenant dans la durée cible ou retourne null', () => {
    // Ligue 4 joueurs (3 tours), cible 10 min (600 s) :
    // maxRoundSeconds <= 200 s => 9*turn + 60 <= 200 => turn <= 15.5 -> doit choisir 15 s
    expect(recommendTurnSeconds(4, 'league', 10)).toBe(15);

    // Élimination 16 joueurs (4 tours), cible 5 min (300 s) -> impossible même à 5 s
    expect(recommendTurnSeconds(16, 'knockout', 5)).toBeNull();
  });
});
