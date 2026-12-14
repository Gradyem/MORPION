import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  applyGameResultToEntry,
  applyTournamentBonusToEntry,
  computeEloDelta,
  countRecentPairGames24h,
  createDefaultLeaderboardEntry,
  DEFAULT_RATING,
  evaluateTournamentPlacement,
  isGameEligibleForRating,
  PROVISIONAL_GAMES_REQUIRED,
  resolvePlayerGameOutcome,
  SEVEN_DAYS_MS,
} from '../lib/leaderboard';
import { getTimestampMillis } from '../lib/tournament';
import type {
  GameDocument,
  LeaderboardEntry,
  RatedGameRecord,
  RatedGameResult,
  RatedTournamentRecord,
  TournamentDocument,
  TournamentEntrant,
  TournamentMatch,
  UserProfile,
} from '../types/game';
import { fetchUserGameHistory } from './firestoreService';

const CACHE_TTL_MS = 60_000;

interface CachedLeaderboardResult {
  entries: LeaderboardEntry[];
  fetchedAt: number;
}

const leaderboardCache = new Map<string, CachedLeaderboardResult>();
const catchUpInFlight = new Map<string, Promise<number>>();

export function invalidateLeaderboardCache(): void {
  leaderboardCache.clear();
}

function isIgnorableClaimError(error: unknown): boolean {
  const code = ((error as { code?: string })?.code || '').toLowerCase();
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase();
  return (
    code.includes('already-exists') ||
    code.includes('permission-denied') ||
    msg.includes('already-exists') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

/**
 * Récupère le document leaderboard/{uid} s'il existe, sinon retourne une entrée par défaut non persistée.
 */
export async function fetchMyLeaderboardEntry(
  uid: string,
  profile?: Pick<UserProfile, 'name' | 'photoUrl' | 'country'> | null
): Promise<{ entry: LeaderboardEntry; exists: boolean }> {
  const path = `leaderboard/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'leaderboard', uid));
    if (!snap.exists()) {
      return {
        entry: createDefaultLeaderboardEntry(uid, profile),
        exists: false,
      };
    }
    return {
      entry: snap.data() as LeaderboardEntry,
      exists: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Synchronise le nom, la photo et le pays vers leaderboard/{uid} s'il existe déjà.
 */
export async function syncLeaderboardIdentity(
  uid: string,
  profile: Pick<UserProfile, 'name' | 'photoUrl' | 'country'>
): Promise<void> {
  const lbRef = doc(db, 'leaderboard', uid);
  try {
    const snap = await getDoc(lbRef);
    if (!snap.exists()) return;
    const existing = snap.data() as LeaderboardEntry;
    const cleanName = (profile.name || existing.name || 'Joueur').trim().slice(0, 30) || 'Joueur';
    const cleanPhoto = (profile.photoUrl ?? existing.photo ?? '').trim().slice(0, 500);
    const rawCountry = (profile.country ?? existing.country ?? '').trim().toUpperCase();
    const cleanCountry = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : '';

    await updateDoc(lbRef, {
      name: cleanName,
      photo: cleanPhoto,
      country: cleanCountry,
      visible: Boolean(existing.visible),
      listed: Boolean(existing.visible) && existing.rated >= PROVISIONAL_GAMES_REQUIRED,
      updatedAt: serverTimestamp(),
    });
    invalidateLeaderboardCache();
  } catch {
    // Synchronisation silencieuse non bloquante
  }
}

/**
 * Active ou désactive l'apparition au classement (visible + listed).
 */
export async function updateLeaderboardVisibility(params: {
  uid: string;
  visible: boolean;
  profile?: Pick<UserProfile, 'name' | 'photoUrl' | 'country'> | null;
}): Promise<LeaderboardEntry> {
  const { uid, visible, profile } = params;
  const path = `leaderboard/${uid}`;
  const lbRef = doc(db, 'leaderboard', uid);

  try {
    const snap = await getDoc(lbRef);
    if (!snap.exists()) {
      const base = createDefaultLeaderboardEntry(uid, profile);
      const nextPayload = {
        ...base,
        visible,
        listed: false,
      };
      await setDoc(lbRef, {
        ...nextPayload,
        updatedAt: serverTimestamp(),
      });
      invalidateLeaderboardCache();
      return {
        ...nextPayload,
        updatedAt: new Date(),
      };
    }

    const existing = snap.data() as LeaderboardEntry;
    const nextListed = visible && existing.rated >= PROVISIONAL_GAMES_REQUIRED;
    await updateDoc(lbRef, {
      name: (profile?.name || existing.name || 'Joueur').trim().slice(0, 30) || 'Joueur',
      photo: (profile?.photoUrl ?? existing.photo ?? '').trim().slice(0, 500),
      country: /^[A-Z]{2}$/.test((profile?.country ?? existing.country ?? '').trim().toUpperCase())
        ? (profile?.country ?? existing.country ?? '').trim().toUpperCase()
        : '',
      visible,
      listed: nextListed,
      updatedAt: serverTimestamp(),
    });
    invalidateLeaderboardCache();
    return {
      ...existing,
      visible,
      listed: nextListed,
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface ClaimGameRatingResult {
  claimed: boolean;
  alreadyClaimed?: boolean;
  antiFarmLimited?: boolean;
  delta: number;
  newRating?: number;
  result?: RatedGameResult;
}

/**
 * Réclame pour le joueur courant les points Elo d'une partie multijoueur terminée
 * dans un seul writeBatch (users/{uid}/ratedGames/{gameId} + leaderboard/{uid}).
 */
export async function claimGameRating(params: {
  user: User;
  profile?: UserProfile | null;
  game: GameDocument;
  recentRatedGamesHint?: RatedGameRecord[];
}): Promise<ClaimGameRatingResult> {
  const { user, profile, game, recentRatedGamesHint } = params;
  if (!isGameEligibleForRating(game)) {
    return { claimed: false, delta: 0 };
  }

  const outcome = resolvePlayerGameOutcome(game, user.uid);
  if (!outcome) {
    return { claimed: false, delta: 0 };
  }

  const ratedGameRef = doc(db, 'users', user.uid, 'ratedGames', game.code);
  try {
    const existingSnap = await getDoc(ratedGameRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as RatedGameRecord;
      return {
        claimed: false,
        alreadyClaimed: true,
        delta: existingData.delta,
        result: existingData.result,
      };
    }
  } catch {
    // Si la lecture échoue temporairement, on laissera la suite décider
  }

  // Anti-farming côté client : au-delà de 3 parties de la même paire sur 24 h -> delta 0
  let recentRecords = recentRatedGamesHint;
  if (!recentRecords) {
    try {
      const recentSnap = await getDocs(
        query(
          collection(db, 'users', user.uid, 'ratedGames'),
          orderBy('createdAt', 'desc'),
          limit(50)
        )
      );
      recentRecords = recentSnap.docs.map((d) => d.data() as RatedGameRecord);
    } catch {
      recentRecords = [];
    }
  }

  const refTimeMs = getTimestampMillis(game.updatedAt) || Date.now();
  const pairCount24h = countRecentPairGames24h(recentRecords, outcome.opponentId, refTimeMs);
  if (pairCount24h >= 3) {
    return {
      claimed: false,
      antiFarmLimited: true,
      delta: 0,
      result: outcome.result,
    };
  }

  const myLbRef = doc(db, 'leaderboard', user.uid);
  const oppLbRef = doc(db, 'leaderboard', outcome.opponentId);

  const [mySnap, oppSnap] = await Promise.all([getDoc(myLbRef), getDoc(oppLbRef)]);
  const myEntry: LeaderboardEntry = mySnap.exists()
    ? (mySnap.data() as LeaderboardEntry)
    : createDefaultLeaderboardEntry(user.uid, profile);

  const oppRating = oppSnap.exists()
    ? (oppSnap.data() as LeaderboardEntry).rating
    : DEFAULT_RATING;

  const delta = computeEloDelta(myEntry.rating, oppRating, outcome.result);
  const nextEntry = applyGameResultToEntry(myEntry, outcome.result, delta, profile);

  const batch = writeBatch(db);
  batch.set(ratedGameRef, {
    gameId: game.code,
    opponentId: outcome.opponentId,
    result: outcome.result,
    delta,
    createdAt: serverTimestamp(),
  });

  if (!mySnap.exists()) {
    batch.set(myLbRef, {
      ...nextEntry,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(myLbRef, {
      name: nextEntry.name,
      photo: nextEntry.photo,
      country: nextEntry.country,
      rating: nextEntry.rating,
      rated: nextEntry.rated,
      wins: nextEntry.wins,
      draws: nextEntry.draws,
      losses: nextEntry.losses,
      streak: nextEntry.streak,
      bestStreak: nextEntry.bestStreak,
      titles: nextEntry.titles,
      podiums: nextEntry.podiums,
      tournamentsPlayed: nextEntry.tournamentsPlayed,
      listed: nextEntry.listed,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    invalidateLeaderboardCache();
    return {
      claimed: true,
      delta,
      newRating: nextEntry.rating,
      result: outcome.result,
    };
  } catch (error) {
    if (isIgnorableClaimError(error)) {
      return { claimed: false, alreadyClaimed: true, delta: 0 };
    }
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/ratedGames/${game.code}`);
  }
}

export interface ClaimTournamentBonusResult {
  claimed: boolean;
  alreadyClaimed?: boolean;
  place: number;
  bonus: number;
  newRating?: number;
}

/**
 * Réclame le bonus de championnat pour le joueur courant dans un seul writeBatch.
 */
export async function claimTournamentBonus(params: {
  user: User;
  profile?: UserProfile | null;
  tournament: TournamentDocument;
  entrants: readonly TournamentEntrant[];
  matches: readonly TournamentMatch[];
}): Promise<ClaimTournamentBonusResult> {
  const { user, profile, tournament, entrants, matches } = params;
  if (tournament.status !== 'finished') {
    return { claimed: false, place: 0, bonus: 0 };
  }

  const evaluation = evaluateTournamentPlacement(tournament, entrants, matches, user.uid);
  if (!evaluation.eligibleHumanMatch) {
    return { claimed: false, place: 0, bonus: 0 };
  }

  const ratedTournamentRef = doc(db, 'users', user.uid, 'ratedTournaments', tournament.code);
  try {
    const existingSnap = await getDoc(ratedTournamentRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as RatedTournamentRecord;
      return {
        claimed: false,
        alreadyClaimed: true,
        place: existingData.place,
        bonus: existingData.bonus,
      };
    }
  } catch {
    // Continuer si besoin
  }

  const myLbRef = doc(db, 'leaderboard', user.uid);
  const mySnap = await getDoc(myLbRef);
  const myEntry: LeaderboardEntry = mySnap.exists()
    ? (mySnap.data() as LeaderboardEntry)
    : createDefaultLeaderboardEntry(user.uid, profile);

  const nextEntry = applyTournamentBonusToEntry(myEntry, evaluation, profile);

  const batch = writeBatch(db);
  batch.set(ratedTournamentRef, {
    tid: tournament.code,
    place: evaluation.place,
    bonus: evaluation.bonus,
    createdAt: serverTimestamp(),
  });

  if (!mySnap.exists()) {
    batch.set(myLbRef, {
      ...nextEntry,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(myLbRef, {
      name: nextEntry.name,
      photo: nextEntry.photo,
      country: nextEntry.country,
      rating: nextEntry.rating,
      rated: nextEntry.rated,
      wins: nextEntry.wins,
      draws: nextEntry.draws,
      losses: nextEntry.losses,
      streak: nextEntry.streak,
      bestStreak: nextEntry.bestStreak,
      titles: nextEntry.titles,
      podiums: nextEntry.podiums,
      tournamentsPlayed: nextEntry.tournamentsPlayed,
      listed: nextEntry.listed,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    invalidateLeaderboardCache();
    return {
      claimed: true,
      place: evaluation.place,
      bonus: evaluation.bonus,
      newRating: nextEntry.rating,
    };
  } catch (error) {
    if (isIgnorableClaimError(error)) {
      return { claimed: false, alreadyClaimed: true, place: evaluation.place, bonus: 0 };
    }
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${user.uid}/ratedTournaments/${tournament.code}`
    );
  }
}

/**
 * Rattrapage automatique à l'ouverture :
 * réclame les parties multijoueur terminées des 7 derniers jours sans ratedGames,
 * puis les bonus des championnats associés terminés sans ratedTournaments.
 */
export async function catchUpPlayerRatings(
  user: User,
  profile?: UserProfile | null
): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 0;
  }

  const existing = catchUpInFlight.get(user.uid);
  if (existing) return existing;

  const task = (async () => {
    let claimedCount = 0;
    try {
      const now = Date.now();
      const cutoff7d = now - SEVEN_DAYS_MS;

      const [games, ratedSnap, ratedTournamentsSnap] = await Promise.all([
        fetchUserGameHistory(user.uid),
        getDocs(
          query(
            collection(db, 'users', user.uid, 'ratedGames'),
            orderBy('createdAt', 'desc'),
            limit(100)
          )
        ),
        getDocs(
          query(
            collection(db, 'users', user.uid, 'ratedTournaments'),
            limit(50)
          )
        ),
      ]);

      const ratedIds = new Set<string>();
      const recentRecords: RatedGameRecord[] = [];
      for (const d of ratedSnap.docs) {
        const rec = d.data() as RatedGameRecord;
        ratedIds.add(rec.gameId || d.id);
        recentRecords.push(rec);
      }

      const recentFinishedMultiplayer = games.filter((g) => {
        if (!isGameEligibleForRating(g)) return false;
        const ts = getTimestampMillis(g.updatedAt);
        return ts === 0 || ts >= cutoff7d;
      });

      const unclaimedGames = recentFinishedMultiplayer
        .filter((g) => !ratedIds.has(g.code))
        .sort((a, b) => getTimestampMillis(a.updatedAt) - getTimestampMillis(b.updatedAt));

      for (const game of unclaimedGames) {
        const res = await claimGameRating({
          user,
          profile,
          game,
          recentRatedGamesHint: recentRecords,
        });
        if (res.claimed) {
          claimedCount += 1;
          const outcome = resolvePlayerGameOutcome(game, user.uid);
          if (outcome) {
            recentRecords.unshift({
              gameId: game.code,
              opponentId: outcome.opponentId,
              result: outcome.result,
              delta: res.delta,
              createdAt: game.updatedAt || new Date(),
            });
          }
        }
      }

      // Rattrapage des bonus de championnat découverts via les parties récentes
      const ratedTournamentIds = new Set<string>(
        ratedTournamentsSnap.docs.map((d) => (d.data() as RatedTournamentRecord).tid || d.id)
      );
      const tournamentIds = Array.from(
        new Set(
          recentFinishedMultiplayer
            .map((g) => g.tournamentId || '')
            .filter((tid) => /^[A-Z0-9]{6}$/.test(tid) && !ratedTournamentIds.has(tid))
        )
      );

      for (const tid of tournamentIds) {
        try {
          const [tSnap, eSnap, mSnap] = await Promise.all([
            getDoc(doc(db, 'tournaments', tid)),
            getDocs(query(collection(db, 'tournaments', tid, 'entrants'), limit(25))),
            getDocs(query(collection(db, 'tournaments', tid, 'matches'), limit(35))),
          ]);
          if (!tSnap.exists()) continue;
          const tournament = tSnap.data() as TournamentDocument;
          if (tournament.status !== 'finished') continue;
          const entrants = eSnap.docs.map((d) => d.data() as TournamentEntrant);
          const matches = mSnap.docs.map((d) => ({
            ...(d.data() as Omit<TournamentMatch, 'id'>),
            id: d.id,
          }));
          const tRes = await claimTournamentBonus({
            user,
            profile,
            tournament,
            entrants,
            matches,
          });
          if (tRes.claimed) claimedCount += 1;
        } catch {
          // Ignorer un championnat inaccessible
        }
      }
    } catch {
      // Rattrapage silencieux non bloquant
    } finally {
      catchUpInFlight.delete(user.uid);
    }
    return claimedCount;
  })();

  catchUpInFlight.set(user.uid, task);
  return task;
}

/**
 * Charge le classement (top 50) sans écouteur temps réel, avec cache mémoire de 60 s.
 */
export async function fetchLeaderboardList(params: {
  scope: 'world' | 'country';
  country?: string;
  forceRefresh?: boolean;
}): Promise<LeaderboardEntry[]> {
  const { scope, country, forceRefresh = false } = params;
  const cleanCountry = (country || '').trim().toUpperCase();
  if (scope === 'country' && !/^[A-Z]{2}$/.test(cleanCountry)) {
    return [];
  }

  const cacheKey = scope === 'world' ? 'world' : `country:${cleanCountry}`;
  const cached = leaderboardCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.entries;
  }

  const path = 'leaderboard';
  try {
    const q =
      scope === 'world'
        ? query(
            collection(db, 'leaderboard'),
            where('listed', '==', true),
            orderBy('rating', 'desc'),
            limit(50)
          )
        : query(
            collection(db, 'leaderboard'),
            where('listed', '==', true),
            where('country', '==', cleanCountry),
            orderBy('rating', 'desc'),
            limit(50)
          );

    const snap = await getDocs(q);
    const entries = snap.docs.map((d) => d.data() as LeaderboardEntry);
    leaderboardCache.set(cacheKey, { entries, fetchedAt: Date.now() });
    return entries;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Calcule le rang exact d'un joueur listé via getCountFromServer + 1.
 */
export async function fetchMyLeaderboardRank(params: {
  entry: LeaderboardEntry;
  scope: 'world' | 'country';
  country?: string;
}): Promise<number | null> {
  const { entry, scope, country } = params;
  if (!entry.listed) return null;

  const cleanCountry = (country || entry.country || '').trim().toUpperCase();
  if (scope === 'country' && (!/^[A-Z]{2}$/.test(cleanCountry) || entry.country !== cleanCountry)) {
    return null;
  }

  try {
    const q =
      scope === 'world'
        ? query(
            collection(db, 'leaderboard'),
            where('listed', '==', true),
            where('rating', '>', entry.rating)
          )
        : query(
            collection(db, 'leaderboard'),
            where('listed', '==', true),
            where('country', '==', cleanCountry),
            where('rating', '>', entry.rating)
          );
    const aggSnap = await getCountFromServer(q);
    return aggSnap.data().count + 1;
  } catch {
    return null;
  }
}

/**
 * Récupère les 5 derniers matchs classés d'un joueur pour la feuille de profil ou la tendance.
 */
export async function fetchPlayerRecentRatedGames(uid: string): Promise<RatedGameRecord[]> {
  try {
    const q = query(
      collection(db, 'users', uid, 'ratedGames'),
      orderBy('createdAt', 'desc'),
      limit(5)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as RatedGameRecord);
  } catch {
    return [];
  }
}
