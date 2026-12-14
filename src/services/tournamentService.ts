import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { validateChatMessage } from '../lib/chat';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateRoomCode } from '../lib/gameLogic';
import {
  buildBotEntrant,
  generateTournamentMatches,
  getTimestampMillis,
  isBotUid,
  resolveBotVsBotWinner,
  shufflePlayers,
  type AdvanceAction,
} from '../lib/tournament';
import {
  SCHEMA_LIMITS,
  type CellValue,
  type ChatMessage,
  type GameDocument,
  type MessageKind,
  type TournamentDocument,
  type TournamentEntrant,
  type TournamentFormat,
  type TournamentMatch,
  type TournamentTurnSeconds,
  type UserProfile,
} from '../types/game';
import { sanitizeUserProfileInput } from './firestoreService';

function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function normalizeCountryCode(value?: string | null): string {
  if (!value) return '';
  const clean = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(clean) ? clean : '';
}

function resolveUserFields(user: User, profile?: UserProfile | null) {
  const fallback = sanitizeUserProfileInput(user);
  return {
    name: clampString(profile?.name || fallback.name, SCHEMA_LIMITS.NAME_MAX) || 'Joueur',
    photo: clampString(profile?.photoUrl ?? fallback.photoUrl, SCHEMA_LIMITS.PHOTO_MAX),
    country: normalizeCountryCode(profile?.country),
  };
}

function isIgnorableRaceError(error: unknown): boolean {
  const code = ((error as { code?: string })?.code || '').toLowerCase();
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase();
  return (
    code.includes('permission-denied') ||
    code.includes('failed-precondition') ||
    code.includes('aborted') ||
    code.includes('already-exists') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('failed-precondition') ||
    msg.includes('aborted') ||
    msg.includes('already-exists') ||
    msg.includes('noop_race')
  );
}

/**
 * Crée un nouveau championnat (tournaments/{tid} + entrants/{uid}) dans un writeBatch.
 */
export async function createTournament(params: {
  user: User;
  profile?: UserProfile | null;
  name: string;
  format: TournamentFormat;
  maxPlayers: number;
  turnSeconds: TournamentTurnSeconds;
  openSpectate: boolean;
  startAtDate?: Date | null;
}): Promise<string> {
  const { user, profile, format, maxPlayers, turnSeconds, openSpectate, startAtDate } = params;
  const cleanName = clampString(params.name, SCHEMA_LIMITS.TOURNAMENT_NAME_MAX);
  if (cleanName.length < 1) {
    throw new Error('Veuillez saisir un nom de championnat (1 à 40 caractères).');
  }
  const safeMax = Math.max(
    SCHEMA_LIMITS.TOURNAMENT_MIN_PLAYERS,
    Math.min(SCHEMA_LIMITS.TOURNAMENT_MAX_PLAYERS, Math.floor(maxPlayers))
  );
  if (format === 'league' && safeMax > 6) {
    throw new Error('Le format ligue est limité à 6 joueurs.');
  }

  const creator = resolveUserFields(user, profile);

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await getDoc(doc(db, 'tournaments', code));
    if (!existing.exists()) break;
    code = generateRoomCode();
  }

  const tournamentPayload: Record<string, unknown> = {
    code,
    name: cleanName,
    creatorId: user.uid,
    creatorName: creator.name,
    format,
    maxPlayers: safeMax,
    turnSeconds,
    openSpectate,
    status: 'registration',
    players: [user.uid],
    readyCount: 0,
    shuffleSeed: 0,
    seedOrder: [],
    currentRound: 0,
    totalRounds: 0,
    totalMatches: 0,
    matchesFinished: 0,
    points: {},
    wins: {},
    championId: '',
    championName: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (startAtDate && !Number.isNaN(startAtDate.getTime())) {
    tournamentPayload.startAt = Timestamp.fromDate(startAtDate);
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'tournaments', code), tournamentPayload);
  batch.set(doc(db, 'tournaments', code, 'entrants', user.uid), {
    uid: user.uid,
    name: creator.name,
    photo: creator.photo,
    country: creator.country,
    isBot: false,
    ready: false,
    seed: 0,
    joinedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tournaments/${code}`);
  }
}

export async function fetchTournament(tid: string): Promise<TournamentDocument | null> {
  const cleanCode = tid.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(cleanCode)) return null;
  try {
    const snap = await getDoc(doc(db, 'tournaments', cleanCode));
    if (!snap.exists()) return null;
    return snap.data() as TournamentDocument;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `tournaments/${cleanCode}`);
  }
}

export async function fetchTournamentEntrants(tid: string): Promise<TournamentEntrant[]> {
  try {
    const q = query(collection(db, 'tournaments', tid, 'entrants'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TournamentEntrant);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tournaments/${tid}/entrants`);
  }
}

/**
 * Rejoint un championnat en phase d'inscription (écriture transactionnelle players + entrants).
 */
export async function joinTournament(params: {
  user: User;
  profile?: UserProfile | null;
  code: string;
}): Promise<{ ok: boolean; code: string; errorMessage?: string }> {
  const cleanCode = params.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(cleanCode)) {
    return {
      ok: false,
      code: cleanCode,
      errorMessage: 'Le code du championnat doit contenir 6 lettres ou chiffres.',
    };
  }

  const player = resolveUserFields(params.user, params.profile);
  const tRef = doc(db, 'tournaments', cleanCode);
  const entrantRef = doc(db, 'tournaments', cleanCode, 'entrants', params.user.uid);

  try {
    const result = await runTransaction(db, async (tx) => {
      const tSnap = await tx.get(tRef);
      if (!tSnap.exists()) {
        return { ok: false, errorMessage: 'Aucun championnat trouvé avec ce code.' };
      }
      const t = tSnap.data() as TournamentDocument;

      if (t.players.includes(params.user.uid)) {
        return { ok: true };
      }

      if (t.status !== 'registration') {
        return {
          ok: false,
          errorMessage: t.openSpectate
            ? 'Les inscriptions sont closes (spectateur uniquement).'
            : 'Les inscriptions à ce championnat sont closes.',
        };
      }

      if (t.players.length >= t.maxPlayers) {
        return { ok: false, errorMessage: 'Ce championnat est complet.' };
      }

      tx.update(tRef, {
        players: [...t.players, params.user.uid],
        updatedAt: serverTimestamp(),
      });

      tx.set(entrantRef, {
        uid: params.user.uid,
        name: player.name,
        photo: player.photo,
        country: player.country,
        isBot: false,
        ready: false,
        seed: 0,
        joinedAt: serverTimestamp(),
      });

      return { ok: true };
    });

    return { ok: result.ok, code: cleanCode, errorMessage: result.errorMessage };
  } catch (error) {
    const errCode = ((error as { code?: string })?.code || '').toLowerCase();
    if (errCode.includes('permission')) {
      return {
        ok: false,
        code: cleanCode,
        errorMessage: 'Impossible de rejoindre ce championnat pour le moment.',
      };
    }
    handleFirestoreError(error, OperationType.WRITE, `tournaments/${cleanCode}`);
  }
}

export async function leaveTournament(params: { code: string; uid: string }): Promise<void> {
  const { code, uid } = params;
  const tRef = doc(db, 'tournaments', code);
  const eRef = doc(db, 'tournaments', code, 'entrants', uid);

  try {
    await runTransaction(db, async (tx) => {
      const [tSnap, eSnap] = await Promise.all([tx.get(tRef), tx.get(eRef)]);
      if (!tSnap.exists()) return;
      const t = tSnap.data() as TournamentDocument;
      if (t.status !== 'registration') {
        throw new Error('Impossible de quitter un championnat déjà lancé.');
      }
      if (!t.players.includes(uid)) return;

      const wasReady = eSnap.exists() && Boolean((eSnap.data() as TournamentEntrant).ready);
      const nextPlayers = t.players.filter((p) => p !== uid);
      const nextReady = wasReady ? Math.max(0, t.readyCount - 1) : t.readyCount;

      tx.update(tRef, {
        players: nextPlayers,
        readyCount: nextReady,
        updatedAt: serverTimestamp(),
      });
      if (eSnap.exists()) {
        tx.delete(eRef);
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('déjà lancé')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tournaments/${code}`);
  }
}

export async function toggleTournamentReady(params: {
  code: string;
  uid: string;
  ready: boolean;
}): Promise<void> {
  const { code, uid, ready } = params;
  const tRef = doc(db, 'tournaments', code);
  const eRef = doc(db, 'tournaments', code, 'entrants', uid);

  try {
    await runTransaction(db, async (tx) => {
      const [tSnap, eSnap] = await Promise.all([tx.get(tRef), tx.get(eRef)]);
      if (!tSnap.exists() || !eSnap.exists()) return;
      const t = tSnap.data() as TournamentDocument;
      const e = eSnap.data() as TournamentEntrant;
      if (t.status !== 'registration' || e.isBot) return;
      if (e.ready === ready) return;

      const nextReadyCount = Math.max(
        0,
        Math.min(t.players.length, t.readyCount + (ready ? 1 : -1))
      );

      tx.update(eRef, { ready });
      tx.update(tRef, {
        readyCount: nextReadyCount,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tournaments/${code}`);
  }
}

export async function addTournamentBot(params: {
  code: string;
  creatorUid: string;
}): Promise<void> {
  const { code, creatorUid } = params;
  const tRef = doc(db, 'tournaments', code);

  try {
    await runTransaction(db, async (tx) => {
      const tSnap = await tx.get(tRef);
      if (!tSnap.exists()) return;
      const t = tSnap.data() as TournamentDocument;
      if (t.creatorId !== creatorUid || t.status !== 'registration') return;
      if (t.players.length >= t.maxPlayers) return;

      let chosenIndex = -1;
      for (let i = 1; i <= SCHEMA_LIMITS.TOURNAMENT_MAX_PLAYERS; i++) {
        if (!t.players.includes(`BOT_${i}`)) {
          chosenIndex = i;
          break;
        }
      }
      if (chosenIndex === -1) return;

      const bot = buildBotEntrant(chosenIndex);
      tx.set(doc(db, 'tournaments', code, 'entrants', bot.uid), {
        ...bot,
        joinedAt: serverTimestamp(),
      });
      tx.update(tRef, {
        players: [...t.players, bot.uid],
        readyCount: t.readyCount + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tournaments/${code}`);
  }
}

export async function removeTournamentBot(params: {
  code: string;
  creatorUid: string;
  botUid: string;
}): Promise<void> {
  const { code, creatorUid, botUid } = params;
  if (!isBotUid(botUid)) return;
  const tRef = doc(db, 'tournaments', code);
  const eRef = doc(db, 'tournaments', code, 'entrants', botUid);

  try {
    await runTransaction(db, async (tx) => {
      const [tSnap, eSnap] = await Promise.all([tx.get(tRef), tx.get(eRef)]);
      if (!tSnap.exists()) return;
      const t = tSnap.data() as TournamentDocument;
      if (t.creatorId !== creatorUid || t.status !== 'registration') return;
      if (!t.players.includes(botUid)) return;

      tx.update(tRef, {
        players: t.players.filter((p) => p !== botUid),
        readyCount: Math.max(0, t.readyCount - 1),
        updatedAt: serverTimestamp(),
      });
      if (eSnap.exists()) {
        tx.delete(eRef);
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tournaments/${code}/entrants/${botUid}`);
  }
}

export async function cancelTournament(params: {
  code: string;
  creatorUid: string;
}): Promise<void> {
  const { code, creatorUid } = params;
  const tRef = doc(db, 'tournaments', code);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(tRef);
      if (!snap.exists()) return;
      const t = snap.data() as TournamentDocument;
      if (t.creatorId !== creatorUid || t.status !== 'registration') return;
      tx.update(tRef, {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tournaments/${code}`);
  }
}

/**
 * Lance le championnat : n'importe quel joueur inscrit peut lancer dès que readyCount >= 3
 * (et que startAt est atteint s'il existe). Génère les seeds et les matchs dans une transaction atomique.
 */
export async function launchTournament(params: {
  code: string;
  uid: string;
}): Promise<void> {
  const { code, uid } = params;
  const tRef = doc(db, 'tournaments', code);

  try {
    await runTransaction(db, async (tx) => {
      const tSnap = await tx.get(tRef);
      if (!tSnap.exists()) {
        throw new Error('Championnat introuvable.');
      }
      const t = tSnap.data() as TournamentDocument;
      if (t.status !== 'registration') return;
      if (!t.players.includes(uid)) {
        throw new Error('Vous devez être inscrit pour lancer le championnat.');
      }
      if (t.readyCount < 3) {
        throw new Error('Il faut au moins 3 joueurs prêts pour lancer.');
      }
      const startAtMs = getTimestampMillis(t.startAt);
      if (startAtMs > 0 && Date.now() < startAtMs) {
        throw new Error('L’heure de début programmée n’est pas encore atteinte.');
      }

      const shuffleSeed = Math.floor(Math.random() * 2_000_000_000) + 1;
      const seedOrder = shufflePlayers(t.players, shuffleSeed);
      const generated = generateTournamentMatches(seedOrder, t.format);

      seedOrder.forEach((pUid, idx) => {
        tx.update(doc(db, 'tournaments', code, 'entrants', pUid), {
          seed: idx + 1,
        });
      });

      for (const m of generated.matches) {
        tx.set(doc(db, 'tournaments', code, 'matches', m.id), {
          round: m.round,
          slot: m.slot,
          playerAId: m.playerAId,
          playerBId: m.playerBId,
          seedA: m.seedA,
          seedB: m.seedB,
          feederA: m.feederA,
          feederB: m.feederB,
          xId: m.xId,
          oId: m.oId,
          gameCode: m.gameCode,
          attempt: m.attempt,
          status: m.status,
          winnerId: m.winnerId,
          resultType: m.resultType,
        });
      }

      tx.update(tRef, {
        status: 'running',
        shuffleSeed,
        seedOrder,
        currentRound: 1,
        totalRounds: generated.totalRounds,
        totalMatches: generated.totalMatches,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('joueurs prêts') ||
        error.message.includes('heure de début') ||
        error.message.includes('introuvable') ||
        error.message.includes('inscrit'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tournaments/${code}`);
  }
}

/**
 * Exécute UNE action d'arbitrage retournée par advance(state) dans un runTransaction
 * avec relecture systématique avant écriture. Les conflits de concurrence sont ignorés silencieusement.
 */
export async function executeAdvanceAction(params: {
  tournamentCode: string;
  currentUid: string;
  user: User;
  profile?: UserProfile | null;
  entrants: readonly TournamentEntrant[];
  action: AdvanceAction;
}): Promise<void> {
  const { tournamentCode, currentUid, user, profile, entrants, action } = params;
  const tRef = doc(db, 'tournaments', tournamentCode);

  try {
    await runTransaction(db, async (tx) => {
      const tSnap = await tx.get(tRef);
      if (!tSnap.exists()) return;
      const t = tSnap.data() as TournamentDocument;
      if (!t.players.includes(currentUid)) return;

      switch (action.type) {
        case 'prune_unready': {
          if (t.status !== 'registration') return;
          const startAtMs = getTimestampMillis(t.startAt);
          if (!startAtMs || Date.now() < startAtMs) return;

          const snaps = await Promise.all(
            action.unreadyUids.map((u) => tx.get(doc(db, 'tournaments', tournamentCode, 'entrants', u)))
          );
          const toRemove = new Set<string>();
          for (const s of snaps) {
            if (s.exists()) {
              const e = s.data() as TournamentEntrant;
              if (!e.isBot && !e.ready) {
                toRemove.add(e.uid);
              }
            }
          }
          if (toRemove.size === 0) return;

          const remainingPlayers = t.players.filter((p) => !toRemove.has(p));
          for (const u of toRemove) {
            tx.delete(doc(db, 'tournaments', tournamentCode, 'entrants', u));
          }
          tx.update(tRef, {
            players: remainingPlayers,
            readyCount: Math.min(t.readyCount, remainingPlayers.length),
            updatedAt: serverTimestamp(),
          });
          return;
        }

        case 'fill_feeders': {
          if (t.status !== 'running') return;
          const mRef = doc(db, 'tournaments', tournamentCode, 'matches', action.matchId);
          const mSnap = await tx.get(mRef);
          if (!mSnap.exists()) return;
          const m = mSnap.data() as TournamentMatch;
          if (m.status !== 'pending') return;

          const fASnap = m.feederA
            ? await tx.get(doc(db, 'tournaments', tournamentCode, 'matches', m.feederA))
            : null;
          const fBSnap = m.feederB
            ? await tx.get(doc(db, 'tournaments', tournamentCode, 'matches', m.feederB))
            : null;

          const fAData = fASnap?.exists() ? (fASnap.data() as TournamentMatch) : null;
          const fBData = fBSnap?.exists() ? (fBSnap.data() as TournamentMatch) : null;

          const seedMap = new Map<string, number>();
          t.seedOrder.forEach((uid, idx) => seedMap.set(uid, idx + 1));

          const nextA =
            m.playerAId === '' && fAData?.status === 'finished' && fAData.winnerId
              ? fAData.winnerId
              : m.playerAId;
          const nextB =
            m.playerBId === '' && fBData?.status === 'finished' && fBData.winnerId
              ? fBData.winnerId
              : m.playerBId;

          if (nextA === m.playerAId && nextB === m.playerBId) return;

          tx.update(mRef, {
            playerAId: nextA,
            playerBId: nextB,
            seedA: nextA ? seedMap.get(nextA) ?? m.seedA : m.seedA,
            seedB: nextB ? seedMap.get(nextB) ?? m.seedB : m.seedB,
          });
          return;
        }

        case 'resolve_bot_match': {
          if (t.status !== 'running') return;
          const mRef = doc(db, 'tournaments', tournamentCode, 'matches', action.matchId);
          const mSnap = await tx.get(mRef);
          if (!mSnap.exists()) return;
          const m = mSnap.data() as TournamentMatch;
          if (m.status !== 'pending' || !isBotUid(m.playerAId) || !isBotUid(m.playerBId)) return;

          const winnerId = resolveBotVsBotWinner(t.shuffleSeed, action.matchId, m.playerAId, m.playerBId);
          const nextPoints = { ...(t.points || {}) };
          const nextWins = { ...(t.wins || {}) };
          if (t.format === 'league') {
            nextPoints[winnerId] = (nextPoints[winnerId] ?? 0) + 3;
            nextWins[winnerId] = (nextWins[winnerId] ?? 0) + 1;
          }

          tx.update(mRef, {
            status: 'finished',
            winnerId,
            resultType: 'auto',
          });
          tx.update(tRef, {
            matchesFinished: Math.min(t.totalMatches, t.matchesFinished + 1),
            points: nextPoints,
            wins: nextWins,
            currentRound: t.currentRound,
            updatedAt: serverTimestamp(),
          });
          return;
        }

        case 'start_match': {
          if (t.status !== 'running') return;
          const mRef = doc(db, 'tournaments', tournamentCode, 'matches', action.matchId);
          const mSnap = await tx.get(mRef);
          if (!mSnap.exists()) return;
          const m = mSnap.data() as TournamentMatch;
          if (m.status !== 'pending' || !m.playerAId || !m.playerBId || m.playerBId === 'BYE') {
            return;
          }
          tx.update(mRef, {
            xId: action.xId,
            oId: action.oId,
            gameCode: action.gameCode,
            status: 'playing',
            startedAt: serverTimestamp(),
          });
          return;
        }

        case 'ensure_game': {
          if (t.status !== 'running') return;
          if (currentUid !== action.xId) return;
          const mRef = doc(db, 'tournaments', tournamentCode, 'matches', action.matchId);
          const gRef = doc(db, 'games', action.gameCode);
          const [mSnap, gSnap] = await Promise.all([tx.get(mRef), tx.get(gRef)]);
          if (!mSnap.exists() || gSnap.exists()) return;
          const m = mSnap.data() as TournamentMatch;
          if (m.status !== 'playing' || m.gameCode !== action.gameCode || m.xId !== currentUid) {
            return;
          }

          const xPlayer = resolveUserFields(user, profile);
          const oEntrant = entrants.find((e) => e.uid === action.oId);

          if (action.isVsBot) {
            tx.set(gRef, {
              code: action.gameCode,
              mode: 'ai',
              status: 'playing',
              board: ['', '', '', '', '', '', '', '', ''] as CellValue[],
              turn: 'X',
              winner: '',
              winningLine: [],
              moveCount: 0,
              eventCount: 0,
              endReason: '',
              aiLevel: 'hard',
              branchOfGameId: '',
              branchFromIndex: 0,
              turnSeconds: t.turnSeconds,
              tournamentId: tournamentCode,
              matchId: action.matchId,
              playerXId: currentUid,
              playerXName: xPlayer.name,
              playerXPhoto: xPlayer.photo,
              playerXCountry: xPlayer.country,
              playerOId: 'AI',
              playerOName: oEntrant?.name || 'Bot IA',
              playerOPhoto: '',
              playerOCountry: '',
              participants: [currentUid],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(gRef, {
              code: action.gameCode,
              mode: 'multiplayer',
              status: 'waiting',
              board: ['', '', '', '', '', '', '', '', ''] as CellValue[],
              turn: 'X',
              winner: '',
              winningLine: [],
              moveCount: 0,
              eventCount: 0,
              endReason: '',
              aiLevel: '',
              branchOfGameId: '',
              branchFromIndex: 0,
              turnSeconds: t.turnSeconds,
              tournamentId: tournamentCode,
              matchId: action.matchId,
              playerXId: currentUid,
              playerXName: xPlayer.name,
              playerXPhoto: xPlayer.photo,
              playerXCountry: xPlayer.country,
              playerOId: '',
              playerOName: '',
              playerOPhoto: '',
              playerOCountry: '',
              participants: [currentUid],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          return;
        }

        case 'join_game': {
          if (t.status !== 'running') return;
          const mRef = doc(db, 'tournaments', tournamentCode, 'matches', action.matchId);
          const gRef = doc(db, 'games', action.gameCode);
          const [mSnap, gSnap] = await Promise.all([tx.get(mRef), tx.get(gRef)]);
          if (!mSnap.exists() || !gSnap.exists()) return;
          const m = mSnap.data() as TournamentMatch;
          const g = gSnap.data() as GameDocument;
          if (
            m.status !== 'playing' ||
            m.oId !== currentUid ||
            g.status !== 'waiting' ||
            g.playerOId !== ''
          ) {
            return;
          }

          const oPlayer = resolveUserFields(user, profile);
          tx.update(gRef, {
            playerOId: currentUid,
            playerOName: oPlayer.name,
            playerOPhoto: oPlayer.photo,
            playerOCountry: oPlayer.country,
            participants: [g.playerXId, currentUid],
            status: 'playing',
            updatedAt: serverTimestamp(),
          });
          return;
        }

        case 'replay_draw': {
          if (t.status !== 'running') return;
          const mRef = doc(db, 'tournaments', tournamentCode, 'matches', action.matchId);
          const mSnap = await tx.get(mRef);
          if (!mSnap.exists()) return;
          const m = mSnap.data() as TournamentMatch;
          if (m.status !== 'playing' || m.attempt >= 2 || m.attempt + 1 !== action.attempt) {
            return;
          }

          const gSnap = await tx.get(doc(db, 'games', m.gameCode));
          if (!gSnap.exists()) return;
          const g = gSnap.data() as GameDocument;
          if (g.status !== 'finished' || g.winner !== 'draw') return;

          tx.update(mRef, {
            xId: m.oId,
            oId: m.xId,
            gameCode: action.gameCode,
            attempt: action.attempt,
            startedAt: serverTimestamp(),
          });
          return;
        }

        case 'finish_match': {
          if (t.status !== 'running') return;
          const mRef = doc(db, 'tournaments', tournamentCode, 'matches', action.matchId);
          const mSnap = await tx.get(mRef);
          if (!mSnap.exists()) return;
          const m = mSnap.data() as TournamentMatch;
          if (m.status !== 'playing') return;

          const gSnap = m.gameCode ? await tx.get(doc(db, 'games', m.gameCode)) : null;

          if (action.resultType === 'walkover') {
            const startedAtMs = getTimestampMillis(m.startedAt);
            if (!startedAtMs || Date.now() - startedAtMs <= 60_000) return;
            if (gSnap && gSnap.exists()) {
              const g = gSnap.data() as GameDocument;
              if (g.status !== 'waiting') return;
            }
          } else {
            if (!gSnap || !gSnap.exists()) return;
            const g = gSnap.data() as GameDocument;
            if (g.status !== 'finished') return;
          }

          const nextPoints = { ...(t.points || {}) };
          const nextWins = { ...(t.wins || {}) };

          if (t.format === 'league') {
            if (action.resultType === 'draw' || action.winnerId === '') {
              nextPoints[m.playerAId] = (nextPoints[m.playerAId] ?? 0) + 1;
              nextPoints[m.playerBId] = (nextPoints[m.playerBId] ?? 0) + 1;
            } else {
              nextPoints[action.winnerId] = (nextPoints[action.winnerId] ?? 0) + 3;
              nextWins[action.winnerId] = (nextWins[action.winnerId] ?? 0) + 1;
            }
          }

          tx.update(mRef, {
            status: 'finished',
            winnerId: action.winnerId,
            resultType: action.resultType,
          });
          tx.update(tRef, {
            matchesFinished: Math.min(t.totalMatches, t.matchesFinished + 1),
            points: nextPoints,
            wins: nextWins,
            currentRound: t.currentRound,
            updatedAt: serverTimestamp(),
          });
          return;
        }

        case 'advance_round': {
          if (t.status !== 'running') return;
          if (action.nextRound <= t.currentRound || action.nextRound > t.totalRounds) return;
          tx.update(tRef, {
            currentRound: action.nextRound,
            updatedAt: serverTimestamp(),
          });
          return;
        }

        case 'finish_tournament': {
          if (t.status !== 'running' || t.matchesFinished !== t.totalMatches) return;
          tx.update(tRef, {
            status: 'finished',
            championId: action.championId,
            championName: clampString(action.championName, SCHEMA_LIMITS.NAME_MAX) || 'Champion',
            updatedAt: serverTimestamp(),
          });
          return;
        }
      }
    });
  } catch (error) {
    if (isIgnorableRaceError(error)) {
      return;
    }
    console.warn('Tournament advance transaction deferred:', error);
  }
}

export async function sendTournamentChatMessage(params: {
  tournamentCode: string;
  uid: string;
  nextIndex: number;
  kind: MessageKind;
  rawText: string;
}): Promise<void> {
  const { tournamentCode, uid, nextIndex, kind, rawText } = params;
  if (nextIndex < 1 || nextIndex > SCHEMA_LIMITS.TOURNAMENT_CHAT_INDEX_MAX) {
    throw new Error('Limite de 150 messages atteinte pour ce championnat.');
  }
  const validation = validateChatMessage(kind, rawText);
  if (!validation.valid) {
    throw new Error(validation.error || 'Message invalide.');
  }

  const msgId = `${uid}_${nextIndex}`;
  const path = `tournaments/${tournamentCode}/chat/${msgId}`;
  try {
    await setDoc(doc(db, 'tournaments', tournamentCode, 'chat', msgId), {
      uid,
      kind,
      text: validation.text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeTournament(
  code: string,
  onData: (tournament: TournamentDocument | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'tournaments', code),
    (snap) => {
      onData(snap.exists() ? (snap.data() as TournamentDocument) : null);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeTournamentEntrants(
  code: string,
  onData: (entrants: TournamentEntrant[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'tournaments', code, 'entrants'), limit(25));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as TournamentEntrant);
      list.sort((a, b) => {
        if (a.seed && b.seed) return a.seed - b.seed;
        return getTimestampMillis(a.joinedAt) - getTimestampMillis(b.joinedAt);
      });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeTournamentMatches(
  code: string,
  onData: (matches: TournamentMatch[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'tournaments', code, 'matches'), limit(35));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as Omit<TournamentMatch, 'id'>),
        id: d.id,
      }));
      list.sort((a, b) => (a.round !== b.round ? a.round - b.round : a.slot - b.slot));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeTournamentChat(
  code: string,
  onData: (messages: ChatMessage[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'tournaments', code, 'chat'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
        .reverse();
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeSpectateGame(
  gameCode: string,
  onData: (game: GameDocument | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'games', gameCode),
    (snap) => {
      onData(snap.exists() ? (snap.data() as GameDocument) : null);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function updateTournamentGamePlayMoveCheck(gameCode: string): Promise<GameDocument | null> {
  const snap = await getDoc(doc(db, 'games', gameCode));
  return snap.exists() ? (snap.data() as GameDocument) : null;
}
