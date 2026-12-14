import { computeLeagueStandings, getTimestampMillis, isBotUid } from './tournament';
import type {
  GameDocument,
  LeaderboardEntry,
  LeaderboardTierId,
  RatedGameRecord,
  RatedGameResult,
  TournamentDocument,
  TournamentEntrant,
  TournamentMatch,
  UserProfile,
} from '../types/game';

export const DEFAULT_RATING = 1000;
export const PROVISIONAL_GAMES_REQUIRED = 5;
export const MAX_RATED_PAIR_GAMES_24H = 3;
export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export type EloBucket = -400 | -300 | -200 | -100 | 0 | 100 | 200 | 300 | 400;

const WIN_DELTA_BY_BUCKET: Record<EloBucket, number> = {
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

const LOSS_DELTA_BY_BUCKET: Record<EloBucket, number> = {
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

const DRAW_DELTA_BY_BUCKET: Record<EloBucket, number> = {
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

/**
 * Arrondit un écart entier à la centaine la plus proche (symétrique par rapport à 0).
 * Garantit roundToHundredSymmetric(-x) === -roundToHundredSymmetric(x).
 */
export function roundToHundredSymmetric(diff: number): number {
  const intDiff = Math.trunc(diff);
  if (intDiff >= 0) {
    return Math.trunc((intDiff + 50) / 100) * 100 || 0;
  }
  return -Math.trunc((-intDiff + 50) / 100) * 100 || 0;
}

/**
 * Calcule le palier d'écart d = clamp(arrondi(oppRating - myRating), -400, 400).
 */
export function getEloBucket(myRating: number, oppRating: number): EloBucket {
  const rounded = roundToHundredSymmetric(oppRating - myRating);
  const clamped = Math.max(-400, Math.min(400, rounded));
  return clamped as EloBucket;
}

/**
 * Calcule le delta Elo entier selon le barème exact.
 */
export function computeEloDelta(
  myRating: number,
  oppRating: number,
  result: RatedGameResult
): number {
  const bucket = getEloBucket(myRating, oppRating);
  if (result === 'win') {
    return WIN_DELTA_BY_BUCKET[bucket];
  }
  if (result === 'draw') {
    return DRAW_DELTA_BY_BUCKET[bucket];
  }
  return LOSS_DELTA_BY_BUCKET[bucket];
}

/**
 * Applique un delta au rating courant avec un plancher strict à 0.
 */
export function computeNewRating(currentRating: number, delta: number): number {
  return Math.max(0, Math.trunc(currentRating) + Math.trunc(delta));
}

export interface TierDefinition {
  id: LeaderboardTierId;
  label: string;
  minRating: number;
  maxRating: number | null;
  colorClass: string;
  badgeBgClass: string;
  ringClass: string;
}

export const LEADERBOARD_TIERS: readonly TierDefinition[] = [
  {
    id: 'bronze',
    label: 'Bronze',
    minRating: 0,
    maxRating: 899,
    colorClass: 'text-amber-800 dark:text-amber-300',
    badgeBgClass: 'bg-amber-100/90 dark:bg-amber-950/60 border-amber-300/70 dark:border-amber-800/70',
    ringClass: 'ring-amber-600/30',
  },
  {
    id: 'argent',
    label: 'Argent',
    minRating: 900,
    maxRating: 1099,
    colorClass: 'text-slate-700 dark:text-slate-200',
    badgeBgClass: 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700',
    ringClass: 'ring-slate-400/40',
  },
  {
    id: 'or',
    label: 'Or',
    minRating: 1100,
    maxRating: 1299,
    colorClass: 'text-yellow-700 dark:text-yellow-300',
    badgeBgClass: 'bg-yellow-100 dark:bg-yellow-950/50 border-yellow-300 dark:border-yellow-700/70',
    ringClass: 'ring-yellow-500/40',
  },
  {
    id: 'platine',
    label: 'Platine',
    minRating: 1300,
    maxRating: 1499,
    colorClass: 'text-cyan-700 dark:text-cyan-300',
    badgeBgClass: 'bg-cyan-100/80 dark:bg-cyan-950/50 border-cyan-300 dark:border-cyan-700/70',
    ringClass: 'ring-cyan-500/40',
  },
  {
    id: 'diamant',
    label: 'Diamant',
    minRating: 1500,
    maxRating: 1699,
    colorClass: 'text-indigo-700 dark:text-indigo-300',
    badgeBgClass: 'bg-indigo-100/90 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700/70',
    ringClass: 'ring-indigo-500/40',
  },
  {
    id: 'maitre',
    label: 'Maître',
    minRating: 1700,
    maxRating: null,
    colorClass: 'text-rose-700 dark:text-rose-300',
    badgeBgClass: 'bg-rose-100/90 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700/70',
    ringClass: 'ring-rose-500/40',
  },
] as const;

export function getPlayerTier(rating: number): TierDefinition {
  const safeRating = Math.max(0, Math.trunc(rating));
  for (let i = LEADERBOARD_TIERS.length - 1; i >= 0; i--) {
    if (safeRating >= LEADERBOARD_TIERS[i].minRating) {
      return LEADERBOARD_TIERS[i];
    }
  }
  return LEADERBOARD_TIERS[0];
}

export interface TierProgressInfo {
  current: TierDefinition;
  next: TierDefinition | null;
  progressPercent: number;
  pointsToNext: number;
}

export function getTierProgress(rating: number): TierProgressInfo {
  const safeRating = Math.max(0, Math.trunc(rating));
  const current = getPlayerTier(safeRating);
  const idx = LEADERBOARD_TIERS.findIndex((t) => t.id === current.id);
  const next = idx >= 0 && idx < LEADERBOARD_TIERS.length - 1 ? LEADERBOARD_TIERS[idx + 1] : null;

  if (!next) {
    return {
      current,
      next: null,
      progressPercent: 100,
      pointsToNext: 0,
    };
  }

  const span = next.minRating - current.minRating;
  const gained = Math.max(0, safeRating - current.minRating);
  const progressPercent = Math.min(100, Math.max(0, Math.round((gained / span) * 100)));
  const pointsToNext = Math.max(0, next.minRating - safeRating);

  return {
    current,
    next,
    progressPercent,
    pointsToNext,
  };
}

export interface PlayerBadgeStatus {
  id: 'champion' | 'streak5' | 'wins10' | 'games50';
  label: string;
  description: string;
  unlocked: boolean;
  progressText: string;
}

export function getPlayerBadges(entry: Pick<LeaderboardEntry, 'titles' | 'bestStreak' | 'wins' | 'rated'>): PlayerBadgeStatus[] {
  return [
    {
      id: 'champion',
      label: 'Champion',
      description: 'Remporter un championnat',
      unlocked: entry.titles >= 1,
      progressText: entry.titles >= 1 ? `${entry.titles} titre${entry.titles > 1 ? 's' : ''}` : '0 / 1 titre',
    },
    {
      id: 'streak5',
      label: 'Série de 5',
      description: '5 victoires d’affilée',
      unlocked: entry.bestStreak >= 5,
      progressText: `${Math.min(5, entry.bestStreak)} / 5`,
    },
    {
      id: 'wins10',
      label: '10 victoires',
      description: '10 parties classées gagnées',
      unlocked: entry.wins >= 10,
      progressText: `${Math.min(10, entry.wins)} / 10`,
    },
    {
      id: 'games50',
      label: '50 parties',
      description: '50 parties classées jouées',
      unlocked: entry.rated >= 50,
      progressText: `${Math.min(50, entry.rated)} / 50`,
    },
  ];
}

export function createDefaultLeaderboardEntry(
  uid: string,
  profile?: Pick<UserProfile, 'name' | 'photoUrl' | 'country'> | null
): Omit<LeaderboardEntry, 'updatedAt'> {
  const cleanName = (profile?.name || 'Joueur').trim().slice(0, 30) || 'Joueur';
  const cleanPhoto = (profile?.photoUrl || '').trim().slice(0, 500);
  const rawCountry = (profile?.country || '').trim().toUpperCase();
  const cleanCountry = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : '';

  return {
    uid,
    name: cleanName,
    photo: cleanPhoto,
    country: cleanCountry,
    rating: DEFAULT_RATING,
    rated: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    streak: 0,
    bestStreak: 0,
    titles: 0,
    podiums: 0,
    tournamentsPlayed: 0,
    listed: false,
    visible: true,
  };
}

export function isHumanUserId(uid: string): boolean {
  return Boolean(uid) && uid !== 'AI' && !isBotUid(uid);
}

/**
 * Vérifie si une partie est éligible au classement Elo :
 * multijoueur terminé entre deux humains, endReason valide (win, draw, abandon, timeout).
 */
export function isGameEligibleForRating(game: GameDocument): boolean {
  if (game.mode !== 'multiplayer' || game.status !== 'finished') {
    return false;
  }
  if (!game.endReason || !['win', 'draw', 'abandon', 'timeout'].includes(game.endReason)) {
    return false;
  }
  if (!isHumanUserId(game.playerXId) || !isHumanUserId(game.playerOId)) {
    return false;
  }
  if (game.playerXId === game.playerOId) {
    return false;
  }
  return game.winner === 'X' || game.winner === 'O' || game.winner === 'draw';
}

export function resolvePlayerGameOutcome(
  game: GameDocument,
  uid: string
): { opponentId: string; result: RatedGameResult } | null {
  if (!isGameEligibleForRating(game)) return null;
  const isX = game.playerXId === uid;
  const isO = game.playerOId === uid;
  if (!isX && !isO) return null;

  const opponentId = isX ? game.playerOId : game.playerXId;
  if (game.winner === 'draw') {
    return { opponentId, result: 'draw' };
  }
  const won = (isX && game.winner === 'X') || (isO && game.winner === 'O');
  return { opponentId, result: won ? 'win' : 'loss' };
}

/**
 * Compte les parties déjà classées contre le même adversaire dans les 24 dernières heures.
 */
export function countRecentPairGames24h(
  ratedRecords: readonly Pick<RatedGameRecord, 'opponentId' | 'createdAt'>[],
  opponentId: string,
  referenceTimeMs: number = Date.now()
): number {
  const cutoff = referenceTimeMs - TWENTY_FOUR_HOURS_MS;
  let count = 0;
  for (const rec of ratedRecords) {
    if (rec.opponentId !== opponentId) continue;
    const ts = getTimestampMillis(rec.createdAt);
    if (ts >= cutoff && ts <= referenceTimeMs + 60_000) {
      count += 1;
    }
  }
  return count;
}

export function applyGameResultToEntry(
  entry: LeaderboardEntry,
  result: RatedGameResult,
  delta: number,
  identity?: Pick<UserProfile, 'name' | 'photoUrl' | 'country'> | null
): Omit<LeaderboardEntry, 'updatedAt'> {
  const nextWins = entry.wins + (result === 'win' ? 1 : 0);
  const nextDraws = entry.draws + (result === 'draw' ? 1 : 0);
  const nextLosses = entry.losses + (result === 'loss' ? 1 : 0);
  const nextRated = nextWins + nextDraws + nextLosses;
  const nextStreak = result === 'win' ? entry.streak + 1 : 0;
  const nextBestStreak = Math.max(entry.bestStreak, nextStreak);
  const nextRating = computeNewRating(entry.rating, delta);
  const nextListed = Boolean(entry.visible) && nextRated >= PROVISIONAL_GAMES_REQUIRED;

  const cleanName = identity?.name
    ? identity.name.trim().slice(0, 30) || entry.name
    : entry.name;
  const cleanPhoto = identity?.photoUrl !== undefined
    ? identity.photoUrl.trim().slice(0, 500)
    : entry.photo;
  const rawCountry = identity?.country !== undefined
    ? identity.country.trim().toUpperCase()
    : entry.country;
  const cleanCountry = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : entry.country;

  return {
    uid: entry.uid,
    name: cleanName,
    photo: cleanPhoto,
    country: cleanCountry,
    rating: nextRating,
    rated: nextRated,
    wins: nextWins,
    draws: nextDraws,
    losses: nextLosses,
    streak: nextStreak,
    bestStreak: nextBestStreak,
    titles: entry.titles,
    podiums: entry.podiums,
    tournamentsPlayed: entry.tournamentsPlayed,
    listed: nextListed,
    visible: Boolean(entry.visible),
  };
}

/**
 * Barème du bonus de championnat :
 * - Élimination : champion +25, finaliste +12, demi-finaliste +6
 * - Ligue : 1er +20, 2e +10, 3e +5
 */
export function getTournamentBonus(format: 'league' | 'knockout', place: number): number {
  if (format === 'knockout') {
    if (place === 1) return 25;
    if (place === 2) return 12;
    if (place === 3) return 6;
    return 0;
  }
  if (place === 1) return 20;
  if (place === 2) return 10;
  if (place === 3) return 5;
  return 0;
}

export interface TournamentPlacementEvaluation {
  eligibleHumanMatch: boolean;
  place: number;
  bonus: number;
  isTitle: boolean;
  isPodium: boolean;
}

/**
 * Détermine la place finale d'un joueur dans un championnat terminé et s'il a joué au moins un match humain.
 */
export function evaluateTournamentPlacement(
  tournament: TournamentDocument,
  entrants: readonly TournamentEntrant[],
  matches: readonly TournamentMatch[],
  uid: string
): TournamentPlacementEvaluation {
  if (
    tournament.status !== 'finished' ||
    !tournament.players.includes(uid) ||
    !isHumanUserId(uid)
  ) {
    return {
      eligibleHumanMatch: false,
      place: 0,
      bonus: 0,
      isTitle: false,
      isPodium: false,
    };
  }

  // Au moins un match humain effectivement disputé (gameCode non vide entre deux humains)
  const playedHumanMatch = matches.some(
    (m) =>
      m.status === 'finished' &&
      m.gameCode !== '' &&
      m.resultType !== 'bye' &&
      (m.playerAId === uid || m.playerBId === uid) &&
      isHumanUserId(m.playerAId) &&
      isHumanUserId(m.playerBId)
  );

  if (!playedHumanMatch) {
    return {
      eligibleHumanMatch: false,
      place: 0,
      bonus: 0,
      isTitle: false,
      isPodium: false,
    };
  }

  let place = entrants.length || tournament.players.length;

  if (tournament.format === 'league') {
    const standings = computeLeagueStandings(entrants, matches);
    const idx = standings.findIndex((row) => row.uid === uid);
    place = idx >= 0 ? idx + 1 : tournament.players.length;
  } else {
    // Élimination directe
    const finalMatch = matches.find((m) => m.round === tournament.totalRounds && m.slot === 1);
    if (tournament.championId === uid || finalMatch?.winnerId === uid) {
      place = 1;
    } else if (
      finalMatch &&
      (finalMatch.playerAId === uid || finalMatch.playerBId === uid) &&
      finalMatch.winnerId !== uid
    ) {
      place = 2;
    } else {
      const semiRound = tournament.totalRounds - 1;
      const lostInSemi =
        semiRound >= 1 &&
        matches.some(
          (m) =>
            m.round === semiRound &&
            (m.playerAId === uid || m.playerBId === uid) &&
            m.winnerId !== '' &&
            m.winnerId !== uid
        );
      if (lostInSemi) {
        place = 3;
      } else {
        // Place >= 4 basée sur le tour d'élimination (bonus = 0)
        const playerMatches = matches
          .filter((m) => m.playerAId === uid || m.playerBId === uid)
          .sort((a, b) => b.round - a.round);
        const lastRound = playerMatches[0]?.round ?? 1;
        place = Math.max(4, Math.min(20, 4 + Math.max(0, (tournament.totalRounds - 2) - lastRound)));
      }
    }
  }

  const bonus = getTournamentBonus(tournament.format, place);
  return {
    eligibleHumanMatch: true,
    place,
    bonus,
    isTitle: place === 1,
    isPodium: place >= 1 && place <= 3,
  };
}

export function applyTournamentBonusToEntry(
  entry: LeaderboardEntry,
  evaluation: TournamentPlacementEvaluation,
  identity?: Pick<UserProfile, 'name' | 'photoUrl' | 'country'> | null
): Omit<LeaderboardEntry, 'updatedAt'> {
  const cleanName = identity?.name
    ? identity.name.trim().slice(0, 30) || entry.name
    : entry.name;
  const cleanPhoto = identity?.photoUrl !== undefined
    ? identity.photoUrl.trim().slice(0, 500)
    : entry.photo;
  const rawCountry = identity?.country !== undefined
    ? identity.country.trim().toUpperCase()
    : entry.country;
  const cleanCountry = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : entry.country;

  return {
    uid: entry.uid,
    name: cleanName,
    photo: cleanPhoto,
    country: cleanCountry,
    rating: computeNewRating(entry.rating, evaluation.bonus),
    rated: entry.rated,
    wins: entry.wins,
    draws: entry.draws,
    losses: entry.losses,
    streak: entry.streak,
    bestStreak: entry.bestStreak,
    titles: entry.titles + (evaluation.isTitle ? 1 : 0),
    podiums: entry.podiums + (evaluation.isPodium ? 1 : 0),
    tournamentsPlayed: entry.tournamentsPlayed + 1,
    listed: Boolean(entry.visible) && entry.rated >= PROVISIONAL_GAMES_REQUIRED,
    visible: Boolean(entry.visible),
  };
}

/**
 * Calcule la tendance récente (somme des deltas des 5 derniers matchs classés).
 */
export function computeRecentTrend(records: readonly Pick<RatedGameRecord, 'delta'>[]): number {
  return records.slice(0, 5).reduce((sum, rec) => sum + (Number.isFinite(rec.delta) ? rec.delta : 0), 0);
}
