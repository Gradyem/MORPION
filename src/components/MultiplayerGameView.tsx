import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Check,
  ChevronLeft,
  Clock,
  Copy,
  ExternalLink,
  Flag,
  Handshake,
  History,
  Home,
  Hourglass,
  MessageCircle,
  MoreHorizontal,
  Phone,
  PlusCircle,
  Trophy,
  UserPlus,
  UserX,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Board3x3 } from './Board3x3';
import { Avatar } from './Avatar';
import { BottomSheet } from './BottomSheet';
import { ConnectivityBanner } from './ConnectivityBanner';
import { CountdownAvatarRing } from './CountdownAvatarRing';
import { ErrorToast } from './ErrorToast';
import { GameChatSheet } from './GameChatSheet';
import { PendingBanner } from './PendingBanner';
import { ReportSheet } from './ReportSheet';
import { ShareRoomCard } from './ShareRoomCard';
import { SkeletonBlock, SkeletonBoard } from './Skeleton';
import { ThemeToggle } from './ThemeToggle';
import { WhatsAppShareSheet } from './WhatsAppShareSheet';
import { countryCodeToFlag } from '../lib/countries';
import { db, getFriendlyErrorMessage, handleFirestoreError, OperationType } from '../lib/firebase';
import { playMoveSound, playOutcomeSound } from '../lib/gameLogic';
import { triggerHaptic } from '../lib/haptics';
import {
  computeTurnClock,
  evaluateTurnTimeoutEligibility,
  getTurnModeLabel,
} from '../lib/timer';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import {
  blockUser,
  calibrateServerClock,
  claimTimeoutVictory,
  commitMoveBatch,
  commitTimeoutOutcome,
  fetchBlockedUsers,
  forfeitGame,
  refreshGameFromServer,
  updatePresenceHeartbeat,
} from '../services/firestoreService';
import { isGameEligibleForRating } from '../lib/leaderboard';
import { claimGameRating, type ClaimGameRatingResult } from '../services/leaderboardService';
import type { ThemeMode } from '../hooks/useTheme';
import type {
  ChatMessage,
  GameContact,
  GameDocument,
  PlayerSymbol,
  UserProfile,
} from '../types/game';

interface MultiplayerGameViewProps {
  user: User;
  userCountry: string;
  userProfile?: UserProfile | null;
  gameCode: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onBackHome: () => void;
  onCreateNewRoom: () => Promise<void>;
  onOpenDetail: (gameCode: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  tournamentLabel?: string;
  onReturnToTournament?: () => void;
}

function getTimestampMillis(ts: GameDocument['updatedAt']): number | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts.getTime();
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function MultiplayerGameView({
  user,
  userCountry,
  userProfile,
  gameCode,
  soundEnabled,
  onToggleSound,
  onBackHome,
  onCreateNewRoom,
  onOpenDetail,
  theme,
  onToggleTheme,
  tournamentLabel,
  onReturnToTournament,
}: MultiplayerGameViewProps) {
  const [game, setGame] = useState<GameDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmittingMove, setIsSubmittingMove] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [opponentLastSeenMs, setOpponentLastSeenMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [fromCache, setFromCache] = useState(false);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [resultSheetOpen, setResultSheetOpen] = useState(false);

  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [isSlowConnection, setIsSlowConnection] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [blockedUids, setBlockedUids] = useState<Set<string>>(() => new Set());
  const [myContact, setMyContact] = useState<GameContact | null>(null);
  const [opponentContact, setOpponentContact] = useState<GameContact | null>(null);
  const [whatsappSheetOpen, setWhatsappSheetOpen] = useState(false);
  const [reportState, setReportState] = useState<{ open: boolean; messageId: string }>({
    open: false,
    messageId: '',
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);
  const [ratingClaim, setRatingClaim] = useState<ClaimGameRatingResult | null>(null);

  const isOnline = useNetworkStatus();

  const prevMoveCountRef = useRef<number | null>(null);
  const prevStatusRef = useRef<string | null>(null);
  const calibratedGameRef = useRef<string | null>(null);
  const claimedRatingGameRef = useRef<string | null>(null);
  const handledTimeoutTurnRef = useRef<string | null>(null);
  const lastVibratedSecondRef = useRef<string | null>(null);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const initialMessagesLoadedRef = useRef(false);
  const chatOpenRef = useRef(false);
  const blockedUidsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setUnreadCount(0);
  }, [chatOpen]);

  useEffect(() => {
    blockedUidsRef.current = blockedUids;
  }, [blockedUids]);

  const recoverFromServerOnConflict = async (err: unknown) => {
    if (typeof navigator !== 'undefined' && navigator.onLine !== false && game) {
      try {
        const fresh = await refreshGameFromServer(game.code);
        if (fresh) {
          const changed =
            fresh.moveCount !== game.moveCount ||
            fresh.status !== game.status ||
            fresh.eventCount !== game.eventCount;
          setGame(fresh);
          if (changed) {
            setErrorMsg('La partie a évolué, plateau actualisé.');
            return;
          }
        }
      } catch {
        // Fallback
      }
    }
    setErrorMsg(getFriendlyErrorMessage(err));
  };

  useEffect(() => {
    let active = true;
    fetchBlockedUsers(user.uid)
      .then((list) => {
        if (active) setBlockedUids(new Set(list.map((b) => b.uid)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.uid]);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    setConfirmAbandon(false);
    setResultSheetOpen(false);
    setFromCache(false);
    setHasPendingWrites(false);
    setOpponentLastSeenMs(null);
    setServerOffsetMs(0);
    setIsSlowConnection(false);
    setMessages([]);
    setUnreadCount(0);
    setMyContact(null);
    setOpponentContact(null);
    setMenuOpen(false);
    setRatingClaim(null);
    prevMoveCountRef.current = null;
    prevStatusRef.current = null;
    calibratedGameRef.current = null;
    claimedRatingGameRef.current = null;
    handledTimeoutTurnRef.current = null;
    lastVibratedSecondRef.current = null;
    seenMessageIdsRef.current = new Set();
    initialMessagesLoadedRef.current = false;

    const path = `games/${gameCode}`;
    const unsubscribe = onSnapshot(
      doc(db, 'games', gameCode),
      { includeMetadataChanges: true },
      (snapshot) => {
        setFromCache(snapshot.metadata.fromCache);
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        if (snapshot.exists()) {
          const data = snapshot.data({ serverTimestamps: 'estimate' }) as GameDocument;
          setGame(data);

          if (data.status === 'finished') {
            setResultSheetOpen(true);
          }

          const mySym: PlayerSymbol | null =
            user.uid === data.playerXId
              ? 'X'
              : user.uid === data.playerOId
              ? 'O'
              : null;

          if (prevStatusRef.current === 'playing' && data.status === 'finished') {
            if (data.winner === 'draw') {
              playOutcomeSound('draw', soundEnabled);
            } else if (mySym && data.winner === mySym) {
              playOutcomeSound('win', soundEnabled);
              if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate([40, 30, 60]);
              }
            } else {
              playOutcomeSound('loss', soundEnabled);
            }
          } else if (
            prevMoveCountRef.current !== null &&
            data.moveCount > prevMoveCountRef.current
          ) {
            const lastPlayedSymbol: PlayerSymbol = data.turn === 'X' ? 'O' : 'X';
            playMoveSound(lastPlayedSymbol, soundEnabled);
          }

          prevMoveCountRef.current = data.moveCount;
          prevStatusRef.current = data.status;
        } else {
          setGame(null);
        }
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.GET, path);
      }
    );

    return unsubscribe;
  }, [gameCode, soundEnabled, user.uid]);

  const isParticipant = Boolean(
    game && (user.uid === game.playerXId || user.uid === game.playerOId)
  );
  const gameStatus = game?.status;
  const turnSeconds = game?.turnSeconds ?? 0;

  useEffect(() => {
    if (!gameCode || !isParticipant || gameStatus !== 'playing') return;
    const key = `${gameCode}:playing`;
    if (calibratedGameRef.current === key) return;
    calibratedGameRef.current = key;

    let active = true;
    calibrateServerClock(gameCode, user.uid)
      .then(({ serverOffsetMs: offset, rttMs }) => {
        if (!active) return;
        setServerOffsetMs(offset);
        setIsSlowConnection(rttMs > 1500);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [gameCode, isParticipant, gameStatus, user.uid]);

  useEffect(() => {
    if (!game || !isParticipant || game.status !== 'finished') return;
    if (!isGameEligibleForRating(game)) return;
    if (claimedRatingGameRef.current === game.code) return;
    claimedRatingGameRef.current = game.code;

    let active = true;
    claimGameRating({ user, profile: userProfile, game })
      .then((res) => {
        if (active && (res.claimed || res.alreadyClaimed || res.antiFarmLimited)) {
          setRatingClaim(res);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [game, isParticipant, user, userProfile]);

  useEffect(() => {
    if (!game || game.status !== 'playing') return;
    setNowMs(Date.now());
    const intervalMs = turnSeconds > 0 ? 200 : 1000;
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [game?.status, game?.code, turnSeconds]);

  useEffect(() => {
    if (!gameCode || !isParticipant || gameStatus === 'finished') return;

    const sendHeartbeat = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      void updatePresenceHeartbeat(gameCode, user.uid).catch(() => {});
    };

    const intervalId = window.setInterval(sendHeartbeat, 20_000);
    if (gameStatus === 'waiting') sendHeartbeat();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') sendHeartbeat();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [gameCode, isParticipant, gameStatus, user.uid]);

  const opponentUid =
    game && game.mode === 'multiplayer'
      ? user.uid === game.playerXId
        ? game.playerOId
        : user.uid === game.playerOId
        ? game.playerXId
        : ''
      : '';

  useEffect(() => {
    if (!gameCode || !opponentUid || opponentUid === 'AI') {
      setOpponentLastSeenMs(null);
      return;
    }

    const unsubscribe = onSnapshot(
      doc(db, 'games', gameCode, 'presence', opponentUid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { lastSeen?: GameDocument['updatedAt'] };
          const ms = getTimestampMillis(data.lastSeen);
          if (ms !== null) setOpponentLastSeenMs(ms);
        } else {
          setOpponentLastSeenMs(null);
        }
      },
      () => {}
    );

    return unsubscribe;
  }, [gameCode, opponentUid]);

  useEffect(() => {
    if (!gameCode || !isParticipant || (gameStatus !== 'playing' && gameStatus !== 'finished')) {
      return;
    }

    const messagesQuery = query(
      collection(db, 'games', gameCode, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      messagesQuery,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data({ serverTimestamps: 'estimate' }) as Omit<ChatMessage, 'id'>),
          }))
          .reverse();

        if (!initialMessagesLoadedRef.current) {
          for (const m of docs) {
            if (m.id) seenMessageIdsRef.current.add(m.id);
          }
          initialMessagesLoadedRef.current = true;
        } else if (!chatOpenRef.current) {
          let added = 0;
          for (const m of docs) {
            if (
              m.id &&
              !seenMessageIdsRef.current.has(m.id) &&
              m.uid !== user.uid &&
              !blockedUidsRef.current.has(m.uid)
            ) {
              added++;
            }
            if (m.id) seenMessageIdsRef.current.add(m.id);
          }
          if (added > 0) setUnreadCount((c) => c + added);
        } else {
          for (const m of docs) {
            if (m.id) seenMessageIdsRef.current.add(m.id);
          }
        }

        setMessages(docs);
      },
      () => {}
    );

    return unsubscribe;
  }, [gameCode, isParticipant, gameStatus, user.uid]);

  useEffect(() => {
    if (!gameCode || !isParticipant) {
      setMyContact(null);
      return;
    }
    const unsubscribe = onSnapshot(
      doc(db, 'games', gameCode, 'contacts', user.uid),
      (snap) => setMyContact(snap.exists() ? (snap.data() as GameContact) : null),
      () => setMyContact(null)
    );
    return unsubscribe;
  }, [gameCode, isParticipant, user.uid]);

  useEffect(() => {
    if (!gameCode || !isParticipant || !opponentUid || !myContact) {
      setOpponentContact(null);
      return;
    }
    const unsubscribe = onSnapshot(
      doc(db, 'games', gameCode, 'contacts', opponentUid),
      (snap) => setOpponentContact(snap.exists() ? (snap.data() as GameContact) : null),
      () => setOpponentContact(null)
    );
    return unsubscribe;
  }, [gameCode, isParticipant, opponentUid, myContact]);

  const mySymbol: PlayerSymbol | null = game
    ? user.uid === game.playerXId
      ? 'X'
      : user.uid === game.playerOId
      ? 'O'
      : null
    : null;

  const updatedAtMs = game ? getTimestampMillis(game.updatedAt) : null;
  const clock = computeTurnClock({
    updatedAtMs,
    turnSeconds,
    serverOffsetMs,
    nowMs,
  });
  const timeoutElig = game
    ? evaluateTurnTimeoutEligibility({
        mode: game.mode,
        status: game.status,
        turn: game.turn,
        mySymbol,
        turnSeconds,
        updatedAtMs,
        serverOffsetMs,
        nowMs,
      })
    : null;

  useEffect(() => {
    if (!game || game.status !== 'playing' || !clock.enabled || clock.expired) return;
    if (clock.remainingSeconds >= 1 && clock.remainingSeconds <= 3) {
      const vibKey = `${game.code}-${game.eventCount ?? 0}-${game.turn}-${clock.remainingSeconds}`;
      if (lastVibratedSecondRef.current !== vibKey) {
        lastVibratedSecondRef.current = vibKey;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(25);
        }
      }
    }
  }, [game, clock.enabled, clock.expired, clock.remainingSeconds]);

  useEffect(() => {
    if (!game || game.mode !== 'multiplayer' || game.status !== 'playing') return;
    if (turnSeconds <= 0 || !mySymbol || !timeoutElig) return;

    const opponentSymbol: PlayerSymbol = mySymbol === 'X' ? 'O' : 'X';

    if (timeoutElig.activePlayerCanForfeit) {
      const turnKey = `${game.code}:${game.eventCount ?? 0}:${game.turn}:self`;
      if (handledTimeoutTurnRef.current === turnKey) return;
      handledTimeoutTurnRef.current = turnKey;

      let cancelled = false;
      const trySelfForfeit = async () => {
        for (let attempt = 0; attempt < 6; attempt++) {
          if (cancelled) return;
          try {
            await commitTimeoutOutcome({ gameCode: game.code, winnerSymbol: opponentSymbol });
            return;
          } catch {
            if (attempt < 5) await new Promise((r) => window.setTimeout(r, 500));
          }
        }
      };
      void trySelfForfeit();
      return () => {
        cancelled = true;
      };
    }

    if (timeoutElig.opponentCanClaim) {
      const turnKey = `${game.code}:${game.eventCount ?? 0}:${game.turn}:claim`;
      if (handledTimeoutTurnRef.current === turnKey) return;
      handledTimeoutTurnRef.current = turnKey;

      let cancelled = false;
      const tryOpponentClaim = async () => {
        for (let attempt = 0; attempt < 4; attempt++) {
          if (cancelled) return;
          try {
            await commitTimeoutOutcome({ gameCode: game.code, winnerSymbol: mySymbol });
            return;
          } catch {
            if (attempt < 3) await new Promise((r) => window.setTimeout(r, 500));
          }
        }
      };
      void tryOpponentClaim();
      return () => {
        cancelled = true;
      };
    }
  }, [game, turnSeconds, mySymbol, timeoutElig]);

  const myMessageCount = useMemo(() => {
    const prefix = `${user.uid}_`;
    let maxParsed = 0;
    let count = 0;
    for (const m of messages) {
      if (m.uid === user.uid) {
        count++;
        if (m.id && m.id.startsWith(prefix)) {
          const num = Number.parseInt(m.id.slice(prefix.length), 10);
          if (Number.isFinite(num) && num > maxParsed) maxParsed = num;
        }
      }
    }
    return Math.max(count, maxParsed);
  }, [messages, user.uid]);

  async function handleCellClick(index: number) {
    if (!isOnline) {
      setErrorMsg('Hors ligne : attendez le retour du réseau.');
      return;
    }
    if (!game || isSubmittingMove || Boolean(pendingMessage)) return;
    if (game.status !== 'playing') return;
    if (game.board[index] !== '') return;
    if (!mySymbol || game.turn !== mySymbol) return;

    setErrorMsg(null);
    setConfirmAbandon(false);
    setIsSubmittingMove(true);
    setPendingMessage('Enregistrement…');
    try {
      await commitMoveBatch({
        game,
        cellIndex: index,
        player: mySymbol,
        currentUid: user.uid,
        actor: 'human',
      });
    } catch (err) {
      await recoverFromServerOnConflict(err);
    } finally {
      setPendingMessage(null);
      setIsSubmittingMove(false);
    }
  }

  async function handleAbandon() {
    if (!game || Boolean(pendingMessage)) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setPendingMessage('Abandon…');
    try {
      await forfeitGame({ game, currentUid: user.uid });
      setConfirmAbandon(false);
    } catch (err) {
      await recoverFromServerOnConflict(err);
    } finally {
      setPendingMessage(null);
    }
  }

  async function handleClaimTimeout() {
    if (!game || Boolean(pendingMessage)) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setPendingMessage('Validation…');
    try {
      await claimTimeoutVictory({ game, currentUid: user.uid });
    } catch (err) {
      await recoverFromServerOnConflict(err);
    } finally {
      setPendingMessage(null);
    }
  }

  async function handleRematch() {
    if (Boolean(pendingMessage)) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setPendingMessage('Création…');
    try {
      await onCreateNewRoom();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setPendingMessage(null);
    }
  }

  async function handleBlockOpponent() {
    if (!opponentUid) return;
    triggerHaptic(10);
    await blockUser(user.uid, opponentUid);
    setBlockedUids((prev) => new Set(prev).add(opponentUid));
    setMenuOpen(false);
  }

  async function handleCopyMutualWhatsapp(num: string) {
    triggerHaptic(10);
    try {
      await navigator.clipboard.writeText(num);
      setCopiedContact(true);
      window.setTimeout(() => setCopiedContact(false), 1800);
    } catch {
      // Ignore
    }
  }

  if (loading) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] p-4 flex flex-col items-center justify-center gap-5">
        <div className="w-full max-w-[340px] grid grid-cols-2 gap-3">
          <SkeletonBlock className="h-16 rounded-[20px]" />
          <SkeletonBlock className="h-16 rounded-[20px]" />
        </div>
        <SkeletonBoard />
      </div>
    );
  }

  if (!game) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] flex items-center justify-center p-4">
        <div className="w-full max-w-sm ios-card p-6 text-center space-y-4">
          <p className="font-display text-lg font-bold">Partie introuvable</p>
          <p className="font-mono text-sm text-[var(--ios-label-secondary)]">{gameCode}</p>
          <button
            type="button"
            onClick={onBackHome}
            className="w-full min-h-[48px] rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
          >
            Accueil
          </button>
        </div>
      </div>
    );
  }

  const isWaiting = game.status === 'waiting';
  const isFinished = game.status === 'finished';
  const isMyTurn = game.status === 'playing' && mySymbol === game.turn;
  const isBusy = isSubmittingMove || Boolean(pendingMessage);

  const playerXFlag = countryCodeToFlag(game.playerXCountry);
  const playerOFlag = countryCodeToFlag(game.playerOCountry);
  const opponentName =
    mySymbol === 'X'
      ? game.playerOName || 'Adversaire'
      : game.playerXName || 'Adversaire';

  const remainingInactivitySeconds = timeoutElig?.remainingSeconds ?? 60;
  const canClaimInactivityTimeout =
    turnSeconds === 0 && Boolean(timeoutElig?.opponentCanClaim);

  const isOpponentOnline =
    opponentLastSeenMs !== null && nowMs - opponentLastSeenMs < 45_000;
  const opponentSecondsAgo =
    opponentLastSeenMs !== null
      ? Math.max(1, Math.floor((nowMs - opponentLastSeenMs) / 1000))
      : null;

  const showBigCountdownDigit =
    !isFinished &&
    !isWaiting &&
    clock.enabled &&
    !clock.expired &&
    clock.remainingSeconds >= 1 &&
    clock.remainingSeconds <= 3;

  const canUseChat = isParticipant && (game.status === 'playing' || game.status === 'finished');
  const bothContactsShared = Boolean(myContact && opponentContact);
  const waDigits = opponentContact ? opponentContact.whatsapp.replace(/^\+/, '') : '';

  let resultTitle = 'Égalité';
  let resultTone: 'win' | 'loss' | 'draw' = 'draw';

  if (isFinished) {
    if (game.endReason === 'abandon') {
      if (mySymbol && game.winner === mySymbol) {
        resultTitle = 'Gagné';
        resultTone = 'win';
      } else {
        resultTitle = 'Abandonné';
        resultTone = 'loss';
      }
    } else if (game.endReason === 'timeout') {
      if (mySymbol && game.winner === mySymbol) {
        resultTitle = 'Gagné';
        resultTone = 'win';
      } else {
        resultTitle = 'Temps écoulé';
        resultTone = 'loss';
      }
    } else if (game.winner === 'draw') {
      resultTitle = 'Égalité';
      resultTone = 'draw';
    } else if (mySymbol && game.winner === mySymbol) {
      resultTitle = 'Gagné';
      resultTone = 'win';
    } else {
      resultTitle = 'Perdu';
      resultTone = 'loss';
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex flex-col">
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <header className="sticky top-0 z-30 bg-[var(--ios-bg)]/85 ios-blur border-b border-[var(--ios-separator)] safe-top">
        <div className="max-w-lg mx-auto px-3 h-12 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              (onReturnToTournament || onBackHome)();
            }}
            aria-label={onReturnToTournament ? 'Retour au tableau' : 'Retour à l’accueil'}
            className="min-h-[44px] px-2 rounded-full text-[var(--ios-accent)] font-semibold text-sm flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
            <span>{onReturnToTournament ? 'Tableau' : 'Accueil'}</span>
          </button>

          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-mono text-sm font-bold tracking-wider truncate">
              {tournamentLabel || game.code}
            </span>
            {turnSeconds > 0 && (
              <span className="text-xs font-semibold text-[var(--ios-accent)] shrink-0">
                · {getTurnModeLabel(turnSeconds)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onToggleSound();
              }}
              aria-label={soundEnabled ? 'Couper le son' : 'Activer le son'}
              className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-card)] border border-[var(--ios-separator)] flex items-center justify-center cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            {canUseChat && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setMenuOpen(true);
                }}
                aria-label="Plus d'actions"
                className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-card)] border border-[var(--ios-separator)] flex items-center justify-center cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-4 pb-24 flex flex-col items-center gap-4">
        <span className="sr-only" aria-live="polite">
          {isWaiting
            ? 'En attente d’un adversaire'
            : isFinished
            ? resultTitle
            : isMyTurn
            ? `Tour de ${mySymbol}`
            : `Tour de ${opponentName}`}
        </span>

        {/* Deux cartes joueur avec anneau actif */}
        <div className="w-full max-w-[380px] grid grid-cols-2 gap-2.5">
          <div
            aria-label={`Joueur X, ${game.playerXName}${
              !isFinished && !isWaiting && game.turn === 'X' ? ', tour actif' : ''
            }`}
            className={`rounded-[20px] p-2.5 border flex items-center gap-2.5 transition-all ${
              !isFinished && !isWaiting && game.turn === 'X'
                ? 'bg-[var(--ios-card)] border-[var(--ios-accent)] ring-2 ring-[var(--ios-accent)]/25 shadow-xs'
                : 'bg-[var(--ios-card)]/75 border-[var(--ios-separator)] opacity-80'
            }`}
          >
            <CountdownAvatarRing
              active={!isFinished && !isWaiting && clock.enabled && game.turn === 'X'}
              progress={clock.progress}
              remainingSeconds={clock.remainingSeconds}
              defaultColor="#007AFF"
            >
              <Avatar src={game.playerXPhoto} name={game.playerXName} size="sm" accent="blue" />
            </CountdownAvatarRing>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[var(--ios-accent)] font-mono tabular-nums">
                X{mySymbol === 'X' ? ' · Moi' : ''}
                {!isFinished && !isWaiting && clock.enabled && game.turn === 'X'
                  ? ` · ${clock.remainingSeconds}s`
                  : ''}
              </p>
              <p className="text-sm font-semibold truncate">
                {playerXFlag ? `${playerXFlag} ` : ''}
                {game.playerXName}
              </p>
            </div>
          </div>

          <div
            aria-label={`Joueur O, ${game.playerOName || 'En attente'}${
              !isFinished && !isWaiting && game.turn === 'O' ? ', tour actif' : ''
            }`}
            className={`rounded-[20px] p-2.5 border flex items-center gap-2.5 transition-all ${
              !isFinished && !isWaiting && game.turn === 'O'
                ? 'bg-[var(--ios-card)] border-[var(--ios-danger)] ring-2 ring-[var(--ios-danger)]/25 shadow-xs'
                : 'bg-[var(--ios-card)]/75 border-[var(--ios-separator)] opacity-80'
            }`}
          >
            <CountdownAvatarRing
              active={!isFinished && !isWaiting && clock.enabled && game.turn === 'O'}
              progress={clock.progress}
              remainingSeconds={clock.remainingSeconds}
              defaultColor="#FF3B30"
            >
              {game.playerOId ? (
                <Avatar src={game.playerOPhoto} name={game.playerOName} size="sm" accent="rose" />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[var(--ios-card-secondary)] text-[var(--ios-label-secondary)] flex items-center justify-center shrink-0">
                  <UserPlus className="w-4 h-4" />
                </div>
              )}
            </CountdownAvatarRing>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[var(--ios-danger)] font-mono tabular-nums">
                O{mySymbol === 'O' ? ' · Moi' : ''}
                {!isFinished && !isWaiting && clock.enabled && game.turn === 'O'
                  ? ` · ${clock.remainingSeconds}s`
                  : ''}
              </p>
              <p className="text-sm font-semibold truncate">
                {playerOFlag ? `${playerOFlag} ` : ''}
                {game.playerOName || 'En attente'}
              </p>
            </div>
          </div>
        </div>

        {/* Statut minimal en pastilles sans paragraphes */}
        {!isFinished && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--ios-label-secondary)]">
            <span className="font-mono tabular-nums">{game.moveCount} / 9</span>
            {opponentUid && (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${
                    isOpponentOnline ? 'bg-[var(--ios-success)]' : 'bg-[var(--ios-label-secondary)]/40'
                  }`}
                />
                <span>
                  {isOpponentOnline
                    ? 'Connecté'
                    : opponentSecondsAgo !== null
                    ? `Vu il y a ${opponentSecondsAgo}s`
                    : 'Hors ligne'}
                </span>
              </span>
            )}
            {isSlowConnection && (
              <span className="px-2 py-0.5 rounded-full bg-[#FF9500]/15 text-[#FF9500] font-semibold">
                Lent
              </span>
            )}
          </div>
        )}

        {/* Plateau centré */}
        <div className="relative w-full max-w-[380px]">
          <Board3x3
            board={game.board}
            onCellClick={handleCellClick}
            disabled={!isMyTurn || isBusy || !isOnline}
            winningLine={game.winningLine}
            winner={game.winner}
          />
          {showBigCountdownDigit && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center z-20"
            >
              <span
                className={`font-mono text-7xl font-black tabular-nums select-none ${
                  clock.remainingSeconds <= 1
                    ? 'text-[var(--ios-danger)]/80'
                    : 'text-[#FF9500]/80'
                }`}
              >
                {clock.remainingSeconds}
              </span>
            </div>
          )}
        </div>

        <div className="w-full max-w-[380px] space-y-3">
          <ConnectivityBanner
            fromCache={fromCache}
            hasPendingWrites={hasPendingWrites}
            contextLabel="Hors ligne · synchronisation"
          />
          <PendingBanner message={pendingMessage} onCancel={onBackHome} />

          {isWaiting && (
            tournamentLabel ? (
              <div className="ios-card p-5 text-center space-y-2.5">
                <SkeletonBlock className="w-10 h-10 rounded-full mx-auto" />
                <p className="font-display text-base font-bold">En attente</p>
              </div>
            ) : (
              <ShareRoomCard code={game.code} />
            )
          )}

          {bothContactsShared && opponentContact && (
            <div className="ios-card p-4 space-y-3 border-[var(--ios-success)]/35">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--ios-success)] truncate">
                    WhatsApp · {opponentName}
                  </p>
                  <p className="font-mono text-sm font-bold select-all">
                    {opponentContact.whatsapp}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWhatsappSheetOpen(true)}
                  className="min-h-[40px] px-3 rounded-full bg-[var(--ios-card-secondary)] text-xs font-semibold cursor-pointer"
                >
                  Gérer
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`https://wa.me/${waDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3 rounded-[14px] bg-[var(--ios-success)] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ouvrir</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyMutualWhatsapp(opponentContact.whatsapp)}
                  className="min-h-[44px] px-3 rounded-[14px] bg-[var(--ios-card-secondary)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedContact ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedContact ? 'Copié' : 'Copier'}</span>
                </button>
              </div>
            </div>
          )}

          {game.status === 'playing' && (
            <div className="space-y-2.5">
              {mySymbol !== null && game.turn !== mySymbol && turnSeconds === 0 && (
                <div className="ios-card p-3.5">
                  {canClaimInactivityTimeout ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleClaimTimeout()}
                      className="w-full min-h-[48px] px-4 rounded-[14px] bg-[#FF9500] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>Réclamer la victoire</span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-between text-xs text-[var(--ios-label-secondary)]">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Inactivité</span>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[var(--ios-label)]">
                        {remainingInactivitySeconds} s
                      </span>
                    </div>
                  )}
                </div>
              )}

              {mySymbol !== null && confirmAbandon ? (
                <div className="ios-card p-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmAbandon(false)}
                    className="min-h-[44px] rounded-[14px] bg-[var(--ios-card-secondary)] font-semibold text-sm cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleAbandon()}
                    className="min-h-[44px] rounded-[14px] bg-[var(--ios-danger)] text-white font-semibold text-sm cursor-pointer"
                  >
                    Abandonner
                  </button>
                </div>
              ) : (
                <div className={`grid ${mySymbol !== null ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5`}>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      triggerHaptic(10);
                      onOpenDetail(game.code);
                    }}
                    aria-label={mySymbol === 'X' ? 'Journal et restauration' : 'Journal des coups'}
                    className="min-h-[48px] ios-card px-4 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <History className="w-4 h-4 text-[var(--ios-accent)]" />
                    <span>Journal</span>
                  </button>
                  {mySymbol !== null && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        triggerHaptic(10);
                        setConfirmAbandon(true);
                      }}
                      aria-label="Abandonner la partie"
                      className="min-h-[48px] ios-card px-4 text-[var(--ios-danger)] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Flag className="w-4 h-4" />
                      <span>Abandonner</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {isFinished && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  setResultSheetOpen(true);
                }}
                className="min-h-[48px] rounded-[18px] bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trophy className="w-4 h-4" />
                <span>{resultTitle}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(10);
                  onOpenDetail(game.code);
                }}
                className="min-h-[48px] ios-card font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <History className="w-4 h-4 text-[var(--ios-accent)]" />
                <span>Journal</span>
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Bulle flottante Chat */}
      {canUseChat && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            setChatOpen(true);
          }}
          aria-label="Ouvrir le chat"
          className="fixed bottom-5 right-5 z-40 min-h-[56px] min-w-[56px] px-4 rounded-full bg-[var(--ios-accent)] text-white shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-transform safe-bottom"
        >
          <MessageCircle className="w-6 h-6" />
          {unreadCount > 0 && (
            <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[var(--ios-danger)] text-white text-xs font-bold font-mono flex items-center justify-center">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      )}

      {/* Menu … en feuille */}
      <BottomSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Actions"
      >
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setWhatsappSheetOpen(true);
            }}
            className="w-full min-h-[50px] px-4 rounded-[16px] bg-[var(--ios-bg)] text-sm font-semibold flex items-center gap-3 cursor-pointer"
          >
            <Phone className="w-4 h-4 text-[var(--ios-success)]" />
            <span>Partager WhatsApp</span>
          </button>
          {opponentUid && !blockedUids.has(opponentUid) && (
            <button
              type="button"
              onClick={() => void handleBlockOpponent()}
              className="w-full min-h-[50px] px-4 rounded-[16px] bg-[var(--ios-bg)] text-sm font-semibold flex items-center gap-3 cursor-pointer"
            >
              <UserX className="w-4 h-4 text-[var(--ios-label-secondary)]" />
              <span>Bloquer {opponentName}</span>
            </button>
          )}
          {opponentUid && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setReportState({ open: true, messageId: '' });
              }}
              className="w-full min-h-[50px] px-4 rounded-[16px] bg-[#FF3B30]/10 text-[var(--ios-danger)] text-sm font-semibold flex items-center gap-3 cursor-pointer"
            >
              <Flag className="w-4 h-4" />
              <span>Signaler</span>
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Fin de partie en feuille */}
      <BottomSheet
        open={isFinished && resultSheetOpen}
        onClose={() => setResultSheetOpen(false)}
      >
        <div className="text-center space-y-5 pt-1">
          <div
            className={`w-14 h-14 rounded-[18px] mx-auto flex items-center justify-center ${
              resultTone === 'win'
                ? 'bg-[#34C759]/15 text-[var(--ios-success)]'
                : resultTone === 'loss'
                ? 'bg-[#FF3B30]/15 text-[var(--ios-danger)]'
                : 'bg-[#FF9500]/15 text-[#FF9500]'
            }`}
          >
            {game.endReason === 'timeout' ? (
              <Hourglass className="w-7 h-7" />
            ) : resultTone === 'draw' ? (
              <Handshake className="w-7 h-7" />
            ) : (
              <Trophy className="w-7 h-7" />
            )}
          </div>

          <div className="space-y-2">
            <h2 className="font-display text-3xl font-extrabold tracking-tight">
              {resultTitle}
            </h2>
            {ratingClaim && (ratingClaim.claimed || ratingClaim.alreadyClaimed || ratingClaim.antiFarmLimited) && (
              <p className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold font-mono tabular-nums bg-[var(--ios-card-secondary)]">
                {ratingClaim.antiFarmLimited
                  ? '0 Elo (limite 3/24h)'
                  : `${ratingClaim.delta >= 0 ? `+${ratingClaim.delta}` : ratingClaim.delta} Elo${
                      typeof ratingClaim.newRating === 'number' ? ` · ${ratingClaim.newRating}` : ''
                    }`}
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            {onReturnToTournament ? (
              <button
                type="button"
                onClick={onReturnToTournament}
                className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trophy className="w-4 h-4" />
                <span>Tableau</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRematch()}
                className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] disabled:opacity-50 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Revanche</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setResultSheetOpen(false);
                  onOpenDetail(game.code);
                }}
                className="min-h-[48px] rounded-[16px] bg-[var(--ios-card-secondary)]/80 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <History className="w-4 h-4" />
                <span>Journal</span>
              </button>
              <button
                type="button"
                onClick={onReturnToTournament || onBackHome}
                className="min-h-[48px] rounded-[16px] bg-[var(--ios-card-secondary)]/80 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>{onReturnToTournament ? 'Tableau' : 'Accueil'}</span>
              </button>
            </div>
          </div>
        </div>
      </BottomSheet>

      <GameChatSheet
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        gameCode={game.code}
        currentUid={user.uid}
        opponentUid={opponentUid}
        opponentName={opponentName}
        messages={messages}
        myMessageCount={myMessageCount}
        blockedUids={blockedUids}
        onBlockOpponent={handleBlockOpponent}
        onOpenReport={(msgId) => {
          setChatOpen(false);
          setReportState({ open: true, messageId: msgId || '' });
        }}
      />

      <WhatsAppShareSheet
        open={whatsappSheetOpen}
        onClose={() => setWhatsappSheetOpen(false)}
        gameCode={game.code}
        currentUid={user.uid}
        userCountry={userCountry}
        opponentName={opponentName}
        myContact={myContact}
        opponentContact={opponentContact}
      />

      <ReportSheet
        open={reportState.open}
        onClose={() => setReportState({ open: false, messageId: '' })}
        reporterUid={user.uid}
        reportedUid={opponentUid}
        reportedName={opponentName}
        gameId={game.code}
        messageId={reportState.messageId}
      />
    </div>
  );
}
