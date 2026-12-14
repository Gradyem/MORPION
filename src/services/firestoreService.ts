import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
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
import { validateChatMessage } from '../lib/chat';
import { validateWhatsAppNumber } from '../lib/countries';
import { evaluateBoard, generateRoomCode } from '../lib/gameLogic';
import {
  computeEventHash,
  createInitialBoard,
  extractActiveMovesUpTo,
  replay,
} from '../lib/replay';
import {
  SCHEMA_LIMITS,
  type AiLevel,
  type CellValue,
  type EndReason,
  type EventActor,
  type GameDocument,
  type GameEvent,
  type MessageKind,
  type PlayerSymbol,
  type ReportReason,
  type TurnSeconds,
  type UserBlock,
  type UserProfile,
} from '../types/game';

function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function normalizeCountryCode(value?: string | null): string {
  if (!value) return '';
  const clean = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(clean) ? clean : '';
}

export function sanitizeUserProfileInput(user: User): UserProfile {
  const rawName = user.displayName || user.email?.split('@')[0] || 'Joueur';
  const rawEmail = user.email || 'utilisateur@google.com';
  const rawPhoto = user.photoURL || '';
  return {
    uid: user.uid,
    name: clampString(rawName, SCHEMA_LIMITS.NAME_MAX) || 'Joueur',
    email: clampString(rawEmail, SCHEMA_LIMITS.EMAIL_MAX),
    photoUrl: clampString(rawPhoto, SCHEMA_LIMITS.PHOTO_MAX),
    country: '',
  };
}

/**
 * Enregistre ou synchronise l'utilisateur dans users/{uid} (nom, photo, email, pays, CGU).
 * Préserve le nom personnalisé, le pays et termsAcceptedAt s'ils existent déjà.
 */
export async function syncUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const sanitized = sanitizeUserProfileInput(user);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return sanitized;
  }

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: sanitized.uid,
        name: sanitized.name,
        email: sanitized.email,
        photoUrl: sanitized.photoUrl,
        country: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return sanitized;
    }

    const existingData = snap.data() as Partial<UserProfile>;
    const preservedName = clampString(
      existingData.name || sanitized.name,
      SCHEMA_LIMITS.NAME_MAX
    ) || 'Joueur';
    const preservedCountry = normalizeCountryCode(existingData.country);

    await updateDoc(userRef, {
      name: preservedName,
      email: sanitized.email,
      photoUrl: sanitized.photoUrl,
      country: preservedCountry,
      updatedAt: serverTimestamp(),
    });

    return {
      uid: sanitized.uid,
      name: preservedName,
      email: sanitized.email,
      photoUrl: sanitized.photoUrl,
      country: preservedCountry,
      termsAcceptedAt: existingData.termsAcceptedAt,
      createdAt: existingData.createdAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Enregistre l'acceptation des conditions et de l'âge >= 13 ans.
 */
export async function acceptUserTerms(
  user: User,
  currentProfile: UserProfile | null
): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const base = currentProfile || sanitizeUserProfileInput(user);
  const safeName = clampString(base.name, SCHEMA_LIMITS.NAME_MAX) || 'Joueur';
  const safeCountry = normalizeCountryCode(base.country);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        name: safeName,
        email: clampString(user.email || base.email, SCHEMA_LIMITS.EMAIL_MAX),
        photoUrl: clampString(user.photoURL || base.photoUrl, SCHEMA_LIMITS.PHOTO_MAX),
        country: safeCountry,
        termsAcceptedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data() as Partial<UserProfile>;
      await updateDoc(userRef, {
        name: safeName,
        email: clampString(user.email || base.email, SCHEMA_LIMITS.EMAIL_MAX),
        photoUrl: clampString(user.photoURL || base.photoUrl, SCHEMA_LIMITS.PHOTO_MAX),
        country: safeCountry,
        ...(existingData.termsAcceptedAt ? {} : { termsAcceptedAt: serverTimestamp() }),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      ...base,
      name: safeName,
      country: safeCountry,
      termsAcceptedAt: base.termsAcceptedAt ?? new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Met à jour le nom (1 à 30 caractères) et le pays (code ISO 2 lettres) du joueur.
 */
export async function updateUserNameAndCountry(params: {
  uid: string;
  name: string;
  country: string;
}): Promise<{ name: string; country: string }> {
  const cleanName = clampString(params.name, SCHEMA_LIMITS.NAME_MAX);
  const cleanCountry = normalizeCountryCode(params.country);
  if (cleanName.length < 1 || cleanName.length > 30) {
    throw new Error('Le nom doit contenir entre 1 et 30 caractères.');
  }
  if (!cleanCountry) {
    throw new Error('Veuillez sélectionner votre pays.');
  }

  const path = `users/${params.uid}`;
  try {
    await updateDoc(doc(db, 'users', params.uid), {
      name: cleanName,
      country: cleanCountry,
      updatedAt: serverTimestamp(),
    });
    // Mettre à jour leaderboard/{uid} s'il existe déjà sans bloquer la sauvegarde du profil
    try {
      const lbRef = doc(db, 'leaderboard', params.uid);
      const lbSnap = await getDoc(lbRef);
      if (lbSnap.exists()) {
        const lbData = lbSnap.data() as { visible?: boolean; rated?: number };
        await updateDoc(lbRef, {
          name: cleanName,
          country: cleanCountry,
          visible: Boolean(lbData.visible ?? true),
          listed: Boolean(lbData.visible ?? true) && (lbData.rated ?? 0) >= 5,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignorer si leaderboard/{uid} n'est pas encore initialisé
    }
    return { name: cleanName, country: cleanCountry };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Crée une nouvelle partie en mode IA (eventCount = 0) dès le début de la partie.
 */
export async function createAiGame(
  user: User,
  aiLevel: AiLevel,
  turnSeconds: TurnSeconds = 0,
  profileOverride?: UserProfile | null
): Promise<GameDocument> {
  const fallback = sanitizeUserProfileInput(user);
  const playerXName =
    clampString(profileOverride?.name || fallback.name, SCHEMA_LIMITS.NAME_MAX) || 'Joueur';
  const playerXPhoto = clampString(
    profileOverride?.photoUrl ?? fallback.photoUrl,
    SCHEMA_LIMITS.PHOTO_MAX
  );
  const playerXCountry = normalizeCountryCode(profileOverride?.country);
  const code = generateRoomCode();
  const path = `games/${code}`;

  const payload = {
    code,
    mode: 'ai' as const,
    status: 'playing' as const,
    board: ['', '', '', '', '', '', '', '', ''] as CellValue[],
    turn: 'X' as const,
    winner: '' as const,
    winningLine: [] as number[],
    moveCount: 0,
    eventCount: 0,
    endReason: '' as const,
    aiLevel,
    branchOfGameId: '',
    branchFromIndex: 0,
    turnSeconds,
    tournamentId: '',
    matchId: '',
    playerXId: user.uid,
    playerXName,
    playerXPhoto,
    playerXCountry,
    playerOId: 'AI',
    playerOName: 'IA Minimax',
    playerOPhoto: '',
    playerOCountry: '',
    participants: [user.uid],
  };

  const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (isOfflineNow) {
    const writePromise = setDoc(doc(db, 'games', code), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch((error) => {
      console.error('Deferred offline AI game creation error:', error);
    });
    await Promise.race([
      writePromise,
      new Promise<void>((resolve) => setTimeout(resolve, 120)),
    ]);
  } else {
    try {
      await setDoc(doc(db, 'games', code), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  return {
    ...payload,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/**
 * Crée une nouvelle salle multijoueur avec un code unique à 6 caractères.
 */
export async function createMultiplayerGame(
  user: User,
  turnSeconds: TurnSeconds = 0,
  profileOverride?: UserProfile | null
): Promise<string> {
  const fallback = sanitizeUserProfileInput(user);
  const playerXName =
    clampString(profileOverride?.name || fallback.name, SCHEMA_LIMITS.NAME_MAX) || 'Joueur';
  const playerXPhoto = clampString(
    profileOverride?.photoUrl ?? fallback.photoUrl,
    SCHEMA_LIMITS.PHOTO_MAX
  );
  const playerXCountry = normalizeCountryCode(profileOverride?.country);
  const code = generateRoomCode();
  const path = `games/${code}`;
  const gameRef = doc(db, 'games', code);

  try {
    await setDoc(gameRef, {
      code,
      mode: 'multiplayer',
      status: 'waiting',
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
      turnSeconds,
      tournamentId: '',
      matchId: '',
      playerXId: user.uid,
      playerXName,
      playerXPhoto,
      playerXCountry,
      playerOId: '',
      playerOName: '',
      playerOPhoto: '',
      playerOCountry: '',
      participants: [user.uid],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface JoinRoomResult {
  ok: boolean;
  code: string;
  errorMessage?: string;
}

/**
 * Rejoint une partie multijoueur existante via son code à 6 caractères.
 */
export async function joinMultiplayerGame(
  user: User,
  rawCode: string,
  profileOverride?: UserProfile | null
): Promise<JoinRoomResult> {
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    return {
      ok: false,
      code,
      errorMessage: 'Le code doit contenir exactement 6 lettres ou chiffres.',
    };
  }

  const fallback = sanitizeUserProfileInput(user);
  const playerOName =
    clampString(profileOverride?.name || fallback.name, SCHEMA_LIMITS.NAME_MAX) || 'Joueur';
  const playerOPhoto = clampString(
    profileOverride?.photoUrl ?? fallback.photoUrl,
    SCHEMA_LIMITS.PHOTO_MAX
  );
  const playerOCountry = normalizeCountryCode(profileOverride?.country);
  const path = `games/${code}`;
  const gameRef = doc(db, 'games', code);

  let data: GameDocument;
  try {
    const snap = await getDoc(gameRef);
    if (!snap.exists()) {
      return { ok: false, code, errorMessage: 'Aucune partie trouvée avec ce code.' };
    }
    data = snap.data() as GameDocument;
  } catch (error) {
    const errCode = ((error as { code?: string })?.code || '').toLowerCase();
    const errMsg = error instanceof Error ? error.message.toLowerCase() : '';
    if (errCode.includes('permission') || errMsg.includes('permission')) {
      return {
        ok: false,
        code,
        errorMessage: 'Aucune partie disponible trouvée avec ce code.',
      };
    }
    if (errCode.includes('unavailable') || errMsg.includes('offline')) {
      return {
        ok: false,
        code,
        errorMessage: 'Connexion au serveur impossible. Vérifiez votre réseau.',
      };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (data.mode !== 'multiplayer') {
    return { ok: false, code, errorMessage: 'Ce code ne correspond pas à une partie multijoueur.' };
  }

  if (data.playerXId === user.uid || data.playerOId === user.uid) {
    return { ok: true, code };
  }

  if (data.status !== 'waiting' || data.playerOId !== '') {
    return { ok: false, code, errorMessage: 'Cette partie est déjà complète ou terminée.' };
  }

  try {
    await updateDoc(gameRef, {
      playerOId: user.uid,
      playerOName,
      playerOPhoto,
      playerOCountry,
      participants: [data.playerXId, user.uid],
      status: 'playing',
      updatedAt: serverTimestamp(),
    });
    return { ok: true, code };
  } catch (error) {
    const errCode = ((error as { code?: string })?.code || '').toLowerCase();
    const errMsg = error instanceof Error ? error.message.toLowerCase() : '';
    if (errCode.includes('permission') || errMsg.includes('permission')) {
      return {
        ok: false,
        code,
        errorMessage: 'Cette partie est déjà complète ou inaccessible.',
      };
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function resolvePrevHash(
  gameCode: string,
  currentEventCount: number,
  knownPrevHash?: string
): Promise<string> {
  if (currentEventCount === 0) return 'GENESIS';
  if (knownPrevHash && knownPrevHash.length === 64) return knownPrevHash;

  const prevPath = `games/${gameCode}/events/${currentEventCount}`;
  try {
    const prevSnap = await getDoc(doc(db, 'games', gameCode, 'events', String(currentEventCount)));
    if (!prevSnap.exists()) {
      throw new Error(`Événement précédent ${currentEventCount} introuvable.`);
    }
    return (prevSnap.data() as GameEvent).hash;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, prevPath);
  }
}

/**
 * Écrit un coup (humain ou IA) ET met à jour le document de la partie dans UN SEUL writeBatch atomique.
 */
export async function commitMoveBatch(params: {
  game: GameDocument;
  cellIndex: number;
  player: PlayerSymbol;
  currentUid: string;
  actor: EventActor;
  knownPrevHash?: string;
  allowOfflineQueue?: boolean;
  onDeferredError?: (error: unknown) => void;
}): Promise<{ nextGame: GameDocument; event: GameEvent }> {
  const {
    game,
    cellIndex,
    player,
    currentUid,
    actor,
    knownPrevHash,
    allowOfflineQueue = false,
    onDeferredError,
  } = params;

  if (game.status !== 'playing') {
    throw new Error('La partie n’est plus en cours.');
  }
  if (cellIndex < 0 || cellIndex > 8 || game.board[cellIndex] !== '') {
    throw new Error('Cette case est déjà occupée.');
  }
  if (game.turn !== player) {
    throw new Error('Ce n’est pas votre tour.');
  }

  const currentEventCount = typeof game.eventCount === 'number' ? game.eventCount : 0;
  const nextEventIndex = currentEventCount + 1;
  const prevHash = await resolvePrevHash(game.code, currentEventCount, knownPrevHash);

  const hash = await computeEventHash({
    gameId: game.code,
    index: nextEventIndex,
    type: 'move',
    player,
    cell: cellIndex,
    restoreToIndex: -1,
    uid: currentUid,
    actor,
    prevHash,
  });

  const nextBoard = [...game.board] as CellValue[];
  nextBoard[cellIndex] = player;
  const evaluation = evaluateBoard(nextBoard);
  const nextTurn: PlayerSymbol = player === 'X' ? 'O' : 'X';
  const nextStatus = evaluation.isFinished ? 'finished' : 'playing';
  const nextEndReason: EndReason = evaluation.isFinished
    ? evaluation.winner === 'draw'
      ? 'draw'
      : 'win'
    : '';
  const nextMoveCount = game.moveCount + 1;

  const eventPayload = {
    index: nextEventIndex,
    type: 'move' as const,
    player,
    cell: cellIndex,
    restoreToIndex: -1,
    uid: currentUid,
    actor,
    prevHash,
    hash,
  };

  const batch = writeBatch(db);
  const eventRef = doc(db, 'games', game.code, 'events', String(nextEventIndex));
  const gameRef = doc(db, 'games', game.code);

  batch.set(eventRef, {
    ...eventPayload,
    createdAt: serverTimestamp(),
  });

  batch.update(gameRef, {
    board: nextBoard,
    turn: nextTurn,
    status: nextStatus,
    winner: evaluation.winner,
    winningLine: evaluation.winningLine,
    moveCount: nextMoveCount,
    eventCount: nextEventIndex,
    endReason: nextEndReason,
    updatedAt: serverTimestamp(),
  });

  const path = `games/${game.code}`;
  const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (allowOfflineQueue && isOfflineNow) {
    const commitPromise = batch.commit().catch((error) => {
      if (onDeferredError) {
        onDeferredError(error);
      } else {
        console.error('Deferred offline commit error:', error);
      }
    });
    await Promise.race([
      commitPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 120)),
    ]);
  } else {
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  const nextGame: GameDocument = {
    ...game,
    board: nextBoard,
    turn: nextTurn,
    status: nextStatus,
    winner: evaluation.winner,
    winningLine: evaluation.winningLine,
    moveCount: nextMoveCount,
    eventCount: nextEventIndex,
    endReason: nextEndReason,
    updatedAt: new Date(),
  };

  return {
    nextGame,
    event: {
      ...eventPayload,
      createdAt: new Date(),
    },
  };
}

/**
 * Restaure une partie EN COURS (status = 'playing') à l'état du tour restoreToIndex
 * via un événement 'restore' et une mise à jour atomique dans un seul writeBatch.
 */
export async function commitRestoreBatch(params: {
  game: GameDocument;
  events: readonly GameEvent[];
  restoreToIndex: number;
  currentUid: string;
}): Promise<{ nextGame: GameDocument; event: GameEvent }> {
  const { game, events, restoreToIndex, currentUid } = params;

  if (game.status !== 'playing') {
    throw new Error('Seule une partie en cours peut être restaurée.');
  }
  if (game.playerXId !== currentUid) {
    throw new Error('Seul l’hôte (Joueur X) peut restaurer la partie.');
  }

  const sortedEvents = [...events].sort((a, b) => a.index - b.index);
  const currentEventCount = sortedEvents.length > 0
    ? sortedEvents[sortedEvents.length - 1].index
    : typeof game.eventCount === 'number'
    ? game.eventCount
    : 0;

  if (restoreToIndex < 0 || restoreToIndex >= currentEventCount) {
    throw new Error('Tour cible invalide pour la restauration.');
  }

  const targetReplay = replay(sortedEvents);
  let targetBoard: CellValue[] = ['', '', '', '', '', '', '', '', ''];
  let targetTurn: PlayerSymbol = 'X';
  let targetMoveCount = 0;

  if (restoreToIndex > 0) {
    const snapshot = targetReplay.history.find((h) => h.index === restoreToIndex);
    if (!snapshot) {
      throw new Error('État cible introuvable dans le journal.');
    }
    targetBoard = [...snapshot.board];
    targetTurn = snapshot.turn;
    targetMoveCount = snapshot.moveCount;
  }

  const nextEventIndex = currentEventCount + 1;
  const lastEvent = sortedEvents[sortedEvents.length - 1];
  const prevHash = await resolvePrevHash(game.code, currentEventCount, lastEvent?.hash);

  const hash = await computeEventHash({
    gameId: game.code,
    index: nextEventIndex,
    type: 'restore',
    player: 'X',
    cell: -1,
    restoreToIndex,
    uid: currentUid,
    actor: 'human',
    prevHash,
  });

  const eventPayload = {
    index: nextEventIndex,
    type: 'restore' as const,
    player: 'X' as const,
    cell: -1,
    restoreToIndex,
    uid: currentUid,
    actor: 'human' as const,
    prevHash,
    hash,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'games', game.code, 'events', String(nextEventIndex)), {
    ...eventPayload,
    createdAt: serverTimestamp(),
  });

  batch.update(doc(db, 'games', game.code), {
    board: targetBoard,
    turn: targetTurn,
    status: 'playing',
    winner: '',
    winningLine: [],
    moveCount: targetMoveCount,
    eventCount: nextEventIndex,
    endReason: '',
    updatedAt: serverTimestamp(),
  });

  const path = `games/${game.code}`;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const nextGame: GameDocument = {
    ...game,
    board: targetBoard,
    turn: targetTurn,
    status: 'playing',
    winner: '',
    winningLine: [],
    moveCount: targetMoveCount,
    eventCount: nextEventIndex,
    endReason: '',
    updatedAt: new Date(),
  };

  return {
    nextGame,
    event: {
      ...eventPayload,
      createdAt: new Date(),
    },
  };
}

/**
 * Abandonne une partie en cours (mode IA ou multijoueur) en attribuant la victoire à l'adversaire.
 */
export async function forfeitGame(params: {
  game: GameDocument;
  currentUid: string;
}): Promise<void> {
  const { game, currentUid } = params;
  if (game.status !== 'playing') return;

  const isPlayerX = currentUid === game.playerXId;
  const isPlayerO = currentUid === game.playerOId;
  if (!isPlayerX && !isPlayerO) return;

  const opponentSymbol: PlayerSymbol = isPlayerX ? 'O' : 'X';
  const path = `games/${game.code}`;

  try {
    await updateDoc(doc(db, 'games', game.code), {
      status: 'finished',
      winner: opponentSymbol,
      endReason: 'abandon',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Enregistre une fin de partie par dépassement de temps (actif à 0 s, adversaire après grâce, ou mode IA strict 5/10/15 s).
 */
export async function commitTimeoutOutcome(params: {
  gameCode: string;
  winnerSymbol: PlayerSymbol;
}): Promise<void> {
  const path = `games/${params.gameCode}`;
  try {
    await updateDoc(doc(db, 'games', params.gameCode), {
      status: 'finished',
      winner: params.winnerSymbol,
      endReason: 'timeout',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Réclame la victoire par inactivité (> 60 secondes) en multijoueur pendant le tour adverse.
 */
export async function claimTimeoutVictory(params: {
  game: GameDocument;
  currentUid: string;
}): Promise<void> {
  const { game, currentUid } = params;
  if (game.mode !== 'multiplayer' || game.status !== 'playing') return;

  const mySymbol: PlayerSymbol | null =
    currentUid === game.playerXId
      ? 'X'
      : currentUid === game.playerOId
      ? 'O'
      : null;

  if (!mySymbol || game.turn === mySymbol) return;

  await commitTimeoutOutcome({
    gameCode: game.code,
    winnerSymbol: mySymbol,
  });
}

/**
 * Met à jour le document de présence games/{gameCode}/presence/{uid}.
 */
export async function updatePresenceHeartbeat(gameCode: string, uid: string): Promise<void> {
  const path = `games/${gameCode}/presence/${uid}`;
  try {
    await setDoc(doc(db, 'games', gameCode, 'presence', uid), {
      uid,
      lastSeen: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Écrit presence/{uid}.lastSeen puis le relit depuis le serveur pour mesurer serverOffset et la latence.
 */
export async function calibrateServerClock(
  gameCode: string,
  uid: string
): Promise<{ serverOffsetMs: number; rttMs: number }> {
  const ref = doc(db, 'games', gameCode, 'presence', uid);
  const t0 = Date.now();
  await setDoc(ref, {
    uid,
    lastSeen: serverTimestamp(),
  });
  const snap = await getDocFromServer(ref);
  const t1 = Date.now();
  const rttMs = Math.max(0, t1 - t0);

  if (!snap.exists()) {
    return { serverOffsetMs: 0, rttMs };
  }
  const data = snap.data() as { lastSeen?: { toMillis?: () => number } };
  const serverMs = typeof data.lastSeen?.toMillis === 'function' ? data.lastSeen.toMillis() : null;
  if (serverMs === null) {
    return { serverOffsetMs: 0, rttMs };
  }

  const localMidpoint = t0 + Math.round(rttMs / 2);
  return {
    serverOffsetMs: serverMs - localMidpoint,
    rttMs,
  };
}

/**
 * Envoie un message court ou une réaction dans games/{gameCode}/messages/{uid_n}.
 */
export async function sendGameChatMessage(params: {
  gameCode: string;
  uid: string;
  nextIndex: number;
  kind: MessageKind;
  rawText: string;
}): Promise<void> {
  const { gameCode, uid, nextIndex, kind, rawText } = params;
  if (nextIndex < 1 || nextIndex > SCHEMA_LIMITS.MESSAGE_INDEX_MAX) {
    throw new Error('Limite de 100 messages atteinte pour cette partie.');
  }
  const validation = validateChatMessage(kind, rawText);
  if (!validation.valid) {
    throw new Error(validation.error || 'Message invalide.');
  }

  const msgId = `${uid}_${nextIndex}`;
  const path = `games/${gameCode}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'games', gameCode, 'messages', msgId), {
      uid,
      kind,
      text: validation.text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Partage le numéro WhatsApp du joueur pour la partie (consentement mutuel).
 */
export async function shareMyWhatsAppContact(params: {
  gameCode: string;
  uid: string;
  rawWhatsapp: string;
}): Promise<string> {
  const check = validateWhatsAppNumber(params.rawWhatsapp);
  if (!check.valid) {
    throw new Error(check.error || 'Numéro WhatsApp invalide.');
  }

  const path = `games/${params.gameCode}/contacts/${params.uid}`;
  try {
    await setDoc(doc(db, 'games', params.gameCode, 'contacts', params.uid), {
      uid: params.uid,
      whatsapp: check.formatted,
      createdAt: serverTimestamp(),
    });
    return check.formatted;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Retire le numéro WhatsApp partagé par le joueur pour cette partie.
 */
export async function removeMyWhatsAppContact(gameCode: string, uid: string): Promise<void> {
  const path = `games/${gameCode}/contacts/${uid}`;
  try {
    await deleteDoc(doc(db, 'games', gameCode, 'contacts', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Liste les joueurs bloqués par l'utilisateur (max 50).
 */
export async function fetchBlockedUsers(uid: string): Promise<UserBlock[]> {
  const path = `users/${uid}/blocks`;
  try {
    const q = query(collection(db, 'users', uid, 'blocks'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserBlock);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Bloque un autre utilisateur (masque ses messages côté client).
 */
export async function blockUser(uid: string, otherUid: string): Promise<void> {
  if (!otherUid || otherUid === uid || otherUid === 'AI') return;
  const path = `users/${uid}/blocks/${otherUid}`;
  try {
    await setDoc(doc(db, 'users', uid, 'blocks', otherUid), {
      uid: otherUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Débloque un utilisateur depuis le profil.
 */
export async function unblockUser(uid: string, otherUid: string): Promise<void> {
  const path = `users/${uid}/blocks/${otherUid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'blocks', otherUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Envoie un signalement dans reports/{reportId}.
 */
export async function submitAbuseReport(params: {
  reporterUid: string;
  reportedUid: string;
  gameId: string;
  messageId?: string;
  reason: ReportReason;
}): Promise<void> {
  const path = 'reports';
  try {
    await addDoc(collection(db, 'reports'), {
      reporterUid: params.reporterUid,
      reportedUid: params.reportedUid,
      gameId: params.gameId,
      messageId: params.messageId || '',
      reason: params.reason,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Crée une branche « Et si ? » en mode IA à partir du tour `branchFromIndex` d'une partie existante.
 */
export async function createBranchAiGame(params: {
  user: User;
  parentGame: GameDocument;
  events: readonly GameEvent[];
  branchFromIndex: number;
  aiLevel?: AiLevel;
  profileOverride?: UserProfile | null;
}): Promise<GameDocument> {
  const { user, parentGame, events, branchFromIndex, aiLevel, profileOverride } = params;
  const fallback = sanitizeUserProfileInput(user);
  const playerXName =
    clampString(profileOverride?.name || fallback.name, SCHEMA_LIMITS.NAME_MAX) || 'Joueur';
  const playerXPhoto = clampString(
    profileOverride?.photoUrl ?? fallback.photoUrl,
    SCHEMA_LIMITS.PHOTO_MAX
  );
  const playerXCountry = normalizeCountryCode(
    profileOverride?.country || parentGame.playerXCountry
  );

  const prefixEvents = events
    .filter((e) => e.index <= branchFromIndex)
    .sort((a, b) => a.index - b.index);

  let targetBoard: CellValue[] = createInitialBoard();
  let targetTurn: PlayerSymbol = 'X';
  let targetWinner = '';

  if (branchFromIndex > 0 && prefixEvents.length > 0) {
    const replayed = replay(prefixEvents);
    targetBoard = replayed.board;
    targetTurn = replayed.turn;
    targetWinner = replayed.winner;
  }

  if (targetWinner !== '') {
    throw new Error('Impossible de créer une branche depuis une position déjà terminée.');
  }

  const activeMoves = extractActiveMovesUpTo(events, branchFromIndex);
  if (activeMoves.length >= 9) {
    throw new Error('Le plateau est déjà complet à ce tour.');
  }

  const resolvedLevel: AiLevel =
    aiLevel ||
    (parentGame.aiLevel === 'easy' ||
    parentGame.aiLevel === 'medium' ||
    parentGame.aiLevel === 'hard'
      ? parentGame.aiLevel
      : 'hard');

  const newCode = generateRoomCode();
  const batch = writeBatch(db);

  let prevHash = 'GENESIS';
  for (let i = 0; i < activeMoves.length; i++) {
    const idx = i + 1;
    const step = activeMoves[i];
    const branchActor = step.player === 'X' ? 'human' : 'ai';
    const hash = await computeEventHash({
      gameId: newCode,
      index: idx,
      type: 'move',
      player: step.player,
      cell: step.cell,
      restoreToIndex: -1,
      uid: user.uid,
      actor: branchActor,
      prevHash,
    });

    batch.set(doc(db, 'games', newCode, 'events', String(idx)), {
      index: idx,
      type: 'move',
      player: step.player,
      cell: step.cell,
      restoreToIndex: -1,
      uid: user.uid,
      actor: branchActor,
      prevHash,
      hash,
      createdAt: serverTimestamp(),
    });
    prevHash = hash;
  }

  const payload = {
    code: newCode,
    mode: 'ai' as const,
    status: 'playing' as const,
    board: targetBoard,
    turn: targetTurn,
    winner: '' as const,
    winningLine: [] as number[],
    moveCount: activeMoves.length,
    eventCount: activeMoves.length,
    endReason: '' as const,
    aiLevel: resolvedLevel,
    branchOfGameId: parentGame.code,
    branchFromIndex,
    turnSeconds: 0 as TurnSeconds,
    tournamentId: '',
    matchId: '',
    playerXId: user.uid,
    playerXName,
    playerXPhoto,
    playerXCountry,
    playerOId: 'AI',
    playerOName: 'IA Minimax',
    playerOPhoto: '',
    playerOCountry: '',
    participants: [user.uid],
  };

  batch.set(doc(db, 'games', newCode), {
    ...payload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const path = `games/${newCode}`;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    ...payload,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

/**
 * Récupère le document d'une partie par son code.
 */
export async function fetchGameByCode(gameCode: string): Promise<GameDocument | null> {
  const path = `games/${gameCode}`;
  try {
    const snap = await getDoc(doc(db, 'games', gameCode));
    if (!snap.exists()) return null;
    return snap.data() as GameDocument;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Force la synchronisation depuis le serveur Firestore (utile après un conflit hors ligne).
 */
export async function refreshGameFromServer(gameCode: string): Promise<GameDocument | null> {
  const path = `games/${gameCode}`;
  try {
    const snap = await getDocFromServer(doc(db, 'games', gameCode));
    if (!snap.exists()) return null;
    return snap.data() as GameDocument;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Récupère tous les événements d'une partie triés par index croissant.
 */
export async function fetchGameEvents(gameCode: string): Promise<GameEvent[]> {
  const path = `games/${gameCode}/events`;
  try {
    const q = query(
      collection(db, 'games', gameCode, 'events'),
      orderBy('index', 'asc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GameEvent);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function getTimestampMillis(ts: GameDocument['updatedAt']): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

/**
 * Charge l'historique des parties de l'utilisateur (max 50, triées de la plus récente à la plus ancienne).
 */
export async function fetchUserGameHistory(uid: string): Promise<GameDocument[]> {
  const path = 'games';
  try {
    const q = query(
      collection(db, path),
      where('participants', 'array-contains', uid),
      limit(50)
    );
    const snapshot = await getDocs(q);
    const games = snapshot.docs.map((d) => d.data() as GameDocument);
    games.sort((a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt));
    return games;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Récupère les parties actives ("playing" ou "waiting") les plus récentes (limit 3) pour le bandeau Reprendre.
 */
export async function fetchActiveGamesForResume(uid: string): Promise<GameDocument[]> {
  const path = 'games';
  try {
    const q = query(
      collection(db, path),
      where('participants', 'array-contains', uid),
      where('status', 'in', ['playing', 'waiting']),
      orderBy('updatedAt', 'desc'),
      limit(3)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GameDocument);
  } catch {
    // Repli si l'index composite n'est pas encore actif sur le projet
    try {
      const fallbackQ = query(
        collection(db, path),
        where('participants', 'array-contains', uid),
        limit(25)
      );
      const snap = await getDocs(fallbackQ);
      const list = snap.docs
        .map((d) => d.data() as GameDocument)
        .filter((g) => g.status === 'playing' || g.status === 'waiting')
        .sort((a, b) => getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt));
      return list.slice(0, 3);
    } catch {
      return [];
    }
  }
}

/**
 * Efface les données personnelles du joueur :
 * - anonymise leaderboard/{uid} s'il existe
 * - supprime ses contacts WhatsApp partagés et ses blocages
 * - supprime users/{uid}
 */
export async function eraseUserAccountData(uid: string): Promise<void> {
  // 1. Anonymiser leaderboard/{uid} s'il existe déjà
  try {
    const lbRef = doc(db, 'leaderboard', uid);
    const lbSnap = await getDoc(lbRef);
    if (lbSnap.exists()) {
      await updateDoc(lbRef, {
        name: 'Joueur supprimé',
        photo: '',
        country: '',
        visible: false,
        listed: false,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Le classement n'est pas encore activé ou inaccessible
  }

  // 2. Supprimer les contacts WhatsApp partagés dans ses parties multijoueur
  try {
    const games = await fetchUserGameHistory(uid);
    const multiplayerGames = games.filter((g) => g.mode === 'multiplayer');
    for (const g of multiplayerGames) {
      try {
        const contactRef = doc(db, 'games', g.code, 'contacts', uid);
        const contactSnap = await getDoc(contactRef);
        if (contactSnap.exists()) {
          await deleteDoc(contactRef);
        }
      } catch {
        // Ignorer un contact déjà supprimé ou inaccessible
      }
    }
  } catch {
    // Continuer la suppression du compte même si la lecture de l'historique échoue
  }

  // 3. Supprimer la sous-collection blocks/{otherUid}
  try {
    const blocksSnap = await getDocs(query(collection(db, 'users', uid, 'blocks'), limit(50)));
    if (!blocksSnap.empty) {
      const batch = writeBatch(db);
      for (const bDoc of blocksSnap.docs) {
        batch.delete(bDoc.ref);
      }
      await batch.commit();
    }
  } catch {
    // Ignorer si aucun blocage
  }

  // 4. Supprimer le document profil users/{uid}
  const path = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
