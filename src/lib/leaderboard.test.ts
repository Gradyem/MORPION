import { describe, expect, it } from 'vitest';
import {
  applyGameResultToEntry,
  computeEloDelta,
  computeNewRating,
  computeRecentTrend,
  countRecentPairGames24h,
  createDefaultLeaderboardEntry,
  evaluateTournamentPlacement,
  getEloBucket,
  getPlayerBadges,
  getPlayerTier,
  getTierProgress,
  getTournamentBonus,
  isGameEligibleForRating,
  roundToHundredSymmetric,
  TWENTY_FOUR_HOURS_MS,
  type EloBucket,
} from './leaderboard';
import { generateTournamentMatches } from './tournament';
import type {
  GameDocument,
  TournamentDocument,
  TournamentEntrant,
  TournamentMatch,
} from '../types/game';

function makeHumanGame(overrides: Partial<GameDocument> = {}): GameDocument {
  return {
    code: 'ABC123',
    mode: 'multiplayer',
    status: 'finished',
    board: ['X', 'X', 'X', 'O', 'O', '', '', '', ''],
    turn: 'O',
    winner: 'X',
    winningLine: [0, 1, 2],
    moveCount: 5,
    eventCount: 5,
    endReason: 'win',
    aiLevel: '',
    branchOfGameId: '',
    branchFromIndex: 0,
    turnSeconds: 0,
    tournamentId: '',
    matchId: '',
    playerXId: 'uid_alice',
    playerXName: 'Alice',
    playerXPhoto: '',
    playerXCountry: 'FR',
    playerOId: 'uid_bob',
    playerOName: 'Bob',
    playerOPhoto: '',
    playerOCountry: 'BE',
    participants: ['uid_alice', 'uid_bob'],
    ...overrides,
  };
}

function makeEntrant(uid: string, seed: number, isBot = false): TournamentEntrant {
  return {
    uid,
    name: isBot ? `Bot ${seed}` : `Joueur ${uid}`,
    photo: '',
    country: isBot ? '' : 'FR',
    isBot,
    ready: true,
    seed,
  };
}

function makeBaseTournament(
  format: 'knockout' | 'league',
  players: string[],
  championId: string,
  totalRounds: number,
  totalMatches: number
): TournamentDocument {
  return {
    code: 'TOUR01',
    name: 'Coupe Test',
    creatorId: players[0],
    creatorName: 'Organisateur',
    format,
    maxPlayers: players.length,
    turnSeconds: 15,
    openSpectate: true,
    status: 'finished',
    players,
    readyCount: players.length,
    shuffleSeed: 42,
    seedOrder: players,
    currentRound: totalRounds,
    totalRounds,
    totalMatches,
    matchesFinished: totalMatches,
    points: {},
    wins: {},
    championId,
    championName: `Joueur ${championId}`,
  };
}

/**
 * Simule un tournoi à élimination directe complet où le plus petit seed gagne toujours.
 */
function simulateKnockoutTournament(playerCount: number, withBotInFirstHalf = false) {
  const players = Array.from({ length: playerCount }, (_, idx) =>
    withBotInFirstHalf && idx === 1 ? `BOT_1` : `u${idx + 1}`
  );
  const entrants = players.map((uid, idx) => makeEntrant(uid, idx + 1, uid.startsWith('BOT_')));
  const generated = generateTournamentMatches(players, 'knockout');
  const matches: TournamentMatch[] = generated.matches.map((m) => ({ ...m }));
  const byId = new Map(matches.map((m) => [m.id, m]));

  for (let r = 1; r <= generated.totalRounds; r++) {
    const roundMatches = matches.filter((m) => m.round === r).sort((a, b) => a.slot - b.slot);
    for (const m of roundMatches) {
      if (r > 1) {
        const fA = byId.get(m.feederA);
        const fB = byId.get(m.feederB);
        m.playerAId = fA?.winnerId ?? '';
        m.playerBId = fB?.winnerId ?? '';
        m.seedA = entrants.find((e) => e.uid === m.playerAId)?.seed ?? 0;
        m.seedB = entrants.find((e) => e.uid === m.playerBId)?.seed ?? 0;
      }
      if (m.status === 'finished') continue;
      const isBotMatch = m.playerAId.startsWith('BOT_') || m.playerBId.startsWith('BOT_');
      // Le plus petit seed gagne toujours (u1 champion, u2 ou u3 finaliste, etc.)
      m.xId = m.playerAId;
      m.oId = m.playerBId;
      m.gameCode = isBotMatch ? `G_${m.id}` : `G_${m.id}`;
      m.winnerId = m.seedA <= m.seedB ? m.playerAId : m.playerBId;
      m.status = 'finished';
      m.resultType = 'win';
    }
  }

  const finalMatch = matches.find((m) => m.round === generated.totalRounds && m.slot === 1)!;
  const championId = finalMatch.winnerId;
  const tournament = makeBaseTournament(
    'knockout',
    players,
    championId,
    generated.totalRounds,
    generated.totalMatches
  );

  return { tournament, entrants, matches, players };
}

describe('Classement Elo - formule, arrondi et barème complet', () => {
  it('arrondit les écarts à la centaine de façon symétrique et borne à [-400, 400]', () => {
    expect(roundToHundredSymmetric(0)).toBe(0);
    expect(roundToHundredSymmetric(49)).toBe(0);
    expect(roundToHundredSymmetric(50)).toBe(100);
    expect(roundToHundredSymmetric(-49)).toBe(0);
    expect(roundToHundredSymmetric(-50)).toBe(-100);
    expect(roundToHundredSymmetric(249)).toBe(200);
    expect(roundToHundredSymmetric(-249)).toBe(-200);

    expect(getEloBucket(1000, 1650)).toBe(400);
    expect(getEloBucket(1650, 1000)).toBe(-400);
  });

  it('respecte chaque case du barème (victoire, nul, défaite sur -400..400)', () => {
    const expectedWin: Record<EloBucket, number> = {
      [-400]: 2,
      [-300]: 4,
      [-200]: 6,
      [-100]: 9,
      [0]: 12,
      [100]: 15,
      [200]: 18,
      [300]: 20,
      [400]: 22,
    };
    const expectedLoss: Record<EloBucket, number> = {
      [-400]: -22,
      [-300]: -20,
      [-200]: -18,
      [-100]: -15,
      [0]: -12,
      [100]: -9,
      [200]: -6,
      [300]: -4,
      [400]: -2,
    };
    const expectedDraw: Record<EloBucket, number> = {
      [-400]: -10,
      [-300]: -8,
      [-200]: -6,
      [-100]: -3,
      [0]: 0,
      [100]: 3,
      [200]: 6,
      [300]: 8,
      [400]: 10,
    };

    const buckets: EloBucket[] = [-400, -300, -200, -100, 0, 100, 200, 300, 400];
    for (const d of buckets) {
      const myRating = 1000;
      const oppRating = 1000 + d;
      expect(computeEloDelta(myRating, oppRating, 'win')).toBe(expectedWin[d]);
      expect(computeEloDelta(myRating, oppRating, 'loss')).toBe(expectedLoss[d]);
      expect(computeEloDelta(myRating, oppRating, 'draw')).toBe(expectedDraw[d]);
    }
  });

  it('garantit des deltas exactement opposés entre les deux joueurs', () => {
    const pairs: Array<[number, number]> = [
      [1000, 1000],
      [950, 1000],
      [1000, 1050],
      [812, 1187],
      [1425, 1175],
      [700, 1600],
    ];
    for (const [rA, rB] of pairs) {
      const dWinA = computeEloDelta(rA, rB, 'win');
      const dLossB = computeEloDelta(rB, rA, 'loss');
      expect(dWinA + dLossB).toBe(0);

      const dLossA = computeEloDelta(rA, rB, 'loss');
      const dWinB = computeEloDelta(rB, rA, 'win');
      expect(dLossA + dWinB).toBe(0);

      const dDrawA = computeEloDelta(rA, rB, 'draw');
      const dDrawB = computeEloDelta(rB, rA, 'draw');
      expect(dDrawA + dDrawB).toBe(0);
    }
  });

  it('plancher strict à 0 lors d’une défaite', () => {
    expect(computeNewRating(10, -22)).toBe(0);
    expect(computeNewRating(0, -12)).toBe(0);
    expect(computeNewRating(15, -15)).toBe(0);
    expect(computeNewRating(1000, 12)).toBe(1012);
  });
});

describe('Niveaux, statut Provisoire, badges et tendance', () => {
  it('classe correctement les 6 seuils de niveau', () => {
    expect(getPlayerTier(0).id).toBe('bronze');
    expect(getPlayerTier(899).id).toBe('bronze');
    expect(getPlayerTier(900).id).toBe('argent');
    expect(getPlayerTier(1099).id).toBe('argent');
    expect(getPlayerTier(1100).id).toBe('or');
    expect(getPlayerTier(1299).id).toBe('or');
    expect(getPlayerTier(1300).id).toBe('platine');
    expect(getPlayerTier(1499).id).toBe('platine');
    expect(getPlayerTier(1500).id).toBe('diamant');
    expect(getPlayerTier(1699).id).toBe('diamant');
    expect(getPlayerTier(1700).id).toBe('maitre');
    expect(getPlayerTier(2100).id).toBe('maitre');
  });

  it('calcule la progression vers le niveau suivant et passe listed à true à la 5e partie', () => {
    expect(getTierProgress(1000)).toMatchObject({
      progressPercent: 50,
      pointsToNext: 100,
    });
    expect(getTierProgress(1800)).toMatchObject({
      next: null,
      progressPercent: 100,
      pointsToNext: 0,
    });

    let entry = {
      ...createDefaultLeaderboardEntry('u1', { name: 'Alice', photoUrl: '', country: 'FR' }),
      updatedAt: new Date(),
    };
    for (let i = 0; i < 4; i++) {
      entry = { ...applyGameResultToEntry(entry, 'win', 12), updatedAt: new Date() };
      expect(entry.listed).toBe(false);
    }
    entry = { ...applyGameResultToEntry(entry, 'win', 12), updatedAt: new Date() };
    expect(entry.rated).toBe(5);
    expect(entry.listed).toBe(true);
    expect(entry.streak).toBe(5);
    expect(entry.bestStreak).toBe(5);

    const badges = getPlayerBadges(entry);
    expect(badges.find((b) => b.id === 'streak5')?.unlocked).toBe(true);
    expect(badges.find((b) => b.id === 'champion')?.unlocked).toBe(false);
    expect(badges.find((b) => b.id === 'wins10')?.unlocked).toBe(false);
    expect(badges.find((b) => b.id === 'games50')?.unlocked).toBe(false);
  });

  it('calcule la tendance sur les 5 derniers matchs classés', () => {
    const trend = computeRecentTrend([
      { delta: 15 },
      { delta: -9 },
      { delta: 12 },
      { delta: 3 },
      { delta: -12 },
      { delta: 22 }, // 6e ignoré
    ]);
    expect(trend).toBe(9);
  });
});

describe('Éligibilité et anti-farming 24 h', () => {
  it('accepte multijoueur humain terminé (win/draw/abandon/timeout) et rejette IA / bot', () => {
    expect(isGameEligibleForRating(makeHumanGame({ endReason: 'win' }))).toBe(true);
    expect(isGameEligibleForRating(makeHumanGame({ endReason: 'abandon', winner: 'O' }))).toBe(true);
    expect(isGameEligibleForRating(makeHumanGame({ endReason: 'timeout', winner: 'X' }))).toBe(true);
    expect(isGameEligibleForRating(makeHumanGame({ endReason: 'draw', winner: 'draw' }))).toBe(true);

    expect(isGameEligibleForRating(makeHumanGame({ mode: 'ai', playerOId: 'AI' }))).toBe(false);
    expect(isGameEligibleForRating(makeHumanGame({ playerOId: 'BOT_1' }))).toBe(false);
    expect(isGameEligibleForRating(makeHumanGame({ status: 'playing', endReason: '' }))).toBe(false);
  });

  it('limite à 3 parties classées par paire sur 24 heures', () => {
    const now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const records = [
      { opponentId: 'uid_bob', createdAt: new Date(now - 2 * 60 * 60 * 1000) },
      { opponentId: 'uid_bob', createdAt: new Date(now - 5 * 60 * 60 * 1000) },
      { opponentId: 'uid_bob', createdAt: new Date(now - 20 * 60 * 60 * 1000) },
      { opponentId: 'uid_charlie', createdAt: new Date(now - 1 * 60 * 60 * 1000) },
      // Hors fenêtre 24 h (25 h avant) : ne doit pas compter
      { opponentId: 'uid_bob', createdAt: new Date(now - TWENTY_FOUR_HOURS_MS - 3600_000) },
    ];

    expect(countRecentPairGames24h(records, 'uid_bob', now)).toBe(3);
    expect(countRecentPairGames24h(records, 'uid_charlie', now)).toBe(1);
  });
});

describe('Bonus de championnat (3, 4, 8 et 16 joueurs)', () => {
  it('attribue les bonus exacts en élimination directe pour 3, 4, 8 et 16 joueurs', () => {
    for (const count of [3, 4, 8, 16]) {
      const { tournament, entrants, matches } = simulateKnockoutTournament(count);
      const finalMatch = matches.find(
        (m) => m.round === tournament.totalRounds && m.slot === 1
      )!;
      const championUid = finalMatch.winnerId;
      const finalistUid =
        finalMatch.playerAId === championUid ? finalMatch.playerBId : finalMatch.playerAId;

      const champEval = evaluateTournamentPlacement(tournament, entrants, matches, championUid);
      expect(champEval).toMatchObject({
        eligibleHumanMatch: true,
        place: 1,
        bonus: 25,
        isTitle: true,
        isPodium: true,
      });

      const finalistEval = evaluateTournamentPlacement(tournament, entrants, matches, finalistUid);
      expect(finalistEval).toMatchObject({
        eligibleHumanMatch: true,
        place: 2,
        bonus: 12,
        isTitle: false,
        isPodium: true,
      });

      // Demi-finaliste perdant (au moins 1 dans tous les cas >= 3 joueurs)
      const semiMatches = matches.filter((m) => m.round === tournament.totalRounds - 1);
      const semiLosers = semiMatches
        .filter((m) => m.playerBId !== 'BYE' && m.winnerId !== '')
        .map((m) => (m.playerAId === m.winnerId ? m.playerBId : m.playerAId));
      expect(semiLosers.length).toBeGreaterThanOrEqual(1);

      for (const semiLoserUid of semiLosers) {
        const semiEval = evaluateTournamentPlacement(
          tournament,
          entrants,
          matches,
          semiLoserUid
        );
        expect(semiEval).toMatchObject({
          eligibleHumanMatch: true,
          place: 3,
          bonus: 6,
          isTitle: false,
          isPodium: true,
        });
      }

      if (count >= 8) {
        // Quart-de-finaliste éliminé au tour 1 => place >= 4 et bonus = 0
        const r1Loser = matches.find(
          (m) =>
            m.round === 1 &&
            m.playerBId !== 'BYE' &&
            m.winnerId !== '' &&
            m.playerAId !== championUid &&
            m.playerBId !== championUid
        )!;
        const lostUid =
          r1Loser.playerAId === r1Loser.winnerId ? r1Loser.playerBId : r1Loser.playerAId;
        const qEval = evaluateTournamentPlacement(tournament, entrants, matches, lostUid);
        expect(qEval.eligibleHumanMatch).toBe(true);
        expect(qEval.place).toBeGreaterThanOrEqual(4);
        expect(qEval.bonus).toBe(0);
      }
    }
  });

  it('attribue les bonus de ligue (20 / 10 / 5 / 0) et exige au moins un match humain', () => {
    const players = ['u1', 'u2', 'u3', 'u4'];
    const entrants = players.map((uid, idx) => makeEntrant(uid, idx + 1));
    const gen = generateTournamentMatches(players, 'league');
    const matches: TournamentMatch[] = gen.matches.map((m) => {
      // u1 bat tout le monde, u2 bat u3 & u4, u3 bat u4
      const rankA = players.indexOf(m.playerAId);
      const rankB = players.indexOf(m.playerBId);
      return {
        ...m,
        xId: m.playerAId,
        oId: m.playerBId,
        gameCode: `LG_${m.id}`,
        status: 'finished',
        winnerId: rankA < rankB ? m.playerAId : m.playerBId,
        resultType: 'win',
      };
    });
    const tournament = makeBaseTournament(
      'league',
      players,
      'u1',
      gen.totalRounds,
      gen.totalMatches
    );

    expect(evaluateTournamentPlacement(tournament, entrants, matches, 'u1')).toMatchObject({
      eligibleHumanMatch: true,
      place: 1,
      bonus: 20,
    });
    expect(evaluateTournamentPlacement(tournament, entrants, matches, 'u2')).toMatchObject({
      eligibleHumanMatch: true,
      place: 2,
      bonus: 10,
    });
    expect(evaluateTournamentPlacement(tournament, entrants, matches, 'u3')).toMatchObject({
      eligibleHumanMatch: true,
      place: 3,
      bonus: 5,
    });
    expect(evaluateTournamentPlacement(tournament, entrants, matches, 'u4')).toMatchObject({
      eligibleHumanMatch: true,
      place: 4,
      bonus: 0,
    });

    // Barème direct
    expect(getTournamentBonus('knockout', 1)).toBe(25);
    expect(getTournamentBonus('knockout', 2)).toBe(12);
    expect(getTournamentBonus('knockout', 3)).toBe(6);
    expect(getTournamentBonus('knockout', 4)).toBe(0);
    expect(getTournamentBonus('league', 1)).toBe(20);
    expect(getTournamentBonus('league', 2)).toBe(10);
    expect(getTournamentBonus('league', 3)).toBe(5);
    expect(getTournamentBonus('league', 4)).toBe(0);

    // Championnat avec uniquement un match contre un bot : non éligible au bonus
    const botTournament = simulateKnockoutTournament(4, true);
    // Remplace u1 par BOT_2 et u4 par BOT_3 pour que u3 ne joue que contre des bots
    const onlyBotsEntrants = [
      makeEntrant('BOT_1', 1, true),
      makeEntrant('u2', 2, false),
      makeEntrant('BOT_2', 3, true),
      makeEntrant('BOT_3', 4, true),
    ];
    const onlyBotsPlayers = onlyBotsEntrants.map((e) => e.uid);
    const onlyBotsMatches: TournamentMatch[] = botTournament.matches.map((m) => ({
      ...m,
      playerAId:
        m.playerAId === 'u1'
          ? 'BOT_1'
          : m.playerAId === 'u3'
          ? 'BOT_2'
          : m.playerAId === 'u4'
          ? 'BOT_3'
          : m.playerAId,
      playerBId:
        m.playerBId === 'u1'
          ? 'BOT_1'
          : m.playerBId === 'u3'
          ? 'BOT_2'
          : m.playerBId === 'u4'
          ? 'BOT_3'
          : m.playerBId,
      winnerId:
        m.winnerId === 'u1'
          ? 'BOT_1'
          : m.winnerId === 'u3'
          ? 'BOT_2'
          : m.winnerId === 'u4'
          ? 'BOT_3'
          : m.winnerId,
    }));
    const tOnlyBots = makeBaseTournament(
      'knockout',
      onlyBotsPlayers,
      'u2',
      botTournament.tournament.totalRounds,
      botTournament.tournament.totalMatches
    );
    expect(
      evaluateTournamentPlacement(tOnlyBots, onlyBotsEntrants, onlyBotsMatches, 'u2')
    ).toMatchObject({
      eligibleHumanMatch: false,
      bonus: 0,
    });
  });
});
