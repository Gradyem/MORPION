import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import QRCode from 'qrcode';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  MessageCircle,
  Play,
  Plus,
  Share2,
  ShieldAlert,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BottomSheet } from './BottomSheet';
import { ThemeToggle } from './ThemeToggle';
import { ConnectivityBanner } from './ConnectivityBanner';
import { ErrorToast } from './ErrorToast';
import { SkeletonBlock, SkeletonList } from './Skeleton';
import { AiGameView } from './AiGameView';
import { MultiplayerGameView } from './MultiplayerGameView';
import { TournamentChatSheet } from './TournamentChatSheet';
import { TournamentSpectateModal } from './TournamentSpectateModal';
import { ReportSheet } from './ReportSheet';
import { countryCodeToFlag } from '../lib/countries';
import { exportChampionCardAsPng } from '../lib/exportTournament';
import { db, getFriendlyErrorMessage } from '../lib/firebase';
import { triggerHaptic } from '../lib/haptics';
import { getTurnModeLabel } from '../lib/timer';
import {
  advance,
  computeLeagueStandings,
  estimateRemainingMinutes,
  getTimestampMillis,
  isBotUid,
  verifyTournamentIntegrity,
} from '../lib/tournament';
import { blockUser, fetchBlockedUsers } from '../services/firestoreService';
import {
  addTournamentBot,
  cancelTournament,
  executeAdvanceAction,
  fetchTournamentEntrants,
  joinTournament,
  launchTournament,
  leaveTournament,
  removeTournamentBot,
  subscribeTournament,
  subscribeTournamentChat,
  subscribeTournamentEntrants,
  subscribeTournamentMatches,
  toggleTournamentReady,
} from '../services/tournamentService';
import {
  claimTournamentBonus,
  type ClaimTournamentBonusResult,
} from '../services/leaderboardService';
import type { ThemeMode } from '../hooks/useTheme';
import type {
  ChatMessage,
  GameDocument,
  TournamentDocument,
  TournamentEntrant,
  TournamentMatch,
  UserProfile,
} from '../types/game';

interface TournamentViewProps {
  user: User;
  userProfile: UserProfile;
  tournamentCode: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onBackHome: () => void;
  onOpenDetail: (gameCode: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

function playMatchReadyChime(enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.11, ctx.currentTime + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.08);
      osc.stop(ctx.currentTime + idx * 0.08 + 0.26);
    });
  } catch {
    // Ignore audio context restriction
  }
}

const CONFETTI_PIECES = [
  { left: '8%', delay: 0, color: 'bg-amber-400' },
  { left: '18%', delay: 0.15, color: 'bg-blue-500' },
  { left: '28%', delay: 0.3, color: 'bg-emerald-400' },
  { left: '40%', delay: 0.1, color: 'bg-rose-500' },
  { left: '52%', delay: 0.25, color: 'bg-amber-300' },
  { left: '64%', delay: 0.05, color: 'bg-blue-400' },
  { left: '76%', delay: 0.2, color: 'bg-emerald-500' },
  { left: '88%', delay: 0.35, color: 'bg-rose-400' },
];

export function TournamentView({
  user,
  userProfile,
  tournamentCode,
  soundEnabled,
  onToggleSound,
  onBackHome,
  onOpenDetail,
  theme,
  onToggleTheme,
}: TournamentViewProps) {
  const [tournament, setTournament] = useState<TournamentDocument | null>(null);
  const [entrants, setEntrants] = useState<TournamentEntrant[]>([]);
  const [matches, setMatches] = useState<TournamentMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Onglet tour actif, vue tableau post-fin, spectateur, jeu actif
  const [selectedRound, setSelectedRound] = useState<number>(1);
  const [showBracketAfterFinish, setShowBracketAfterFinish] = useState(false);
  const [spectateGameCode, setSpectateGameCode] = useState<string | null>(null);
  const [playingMatch, setPlayingMatch] = useState<{
    matchId: string;
    gameCode: string;
    isVsBot: boolean;
  } | null>(null);
  const [liveMyMatch, setLiveMyMatch] = useState<TournamentMatch | null>(null);

  // Partage championnat
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Chat championnat, blocage et signalement
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [blockedUids, setBlockedUids] = useState<Set<string>>(() => new Set());
  const [reportState, setReportState] = useState<{
    open: boolean;
    uid: string;
    name: string;
    messageId: string;
  }>({ open: false, uid: '', name: '', messageId: '' });

  // Alerte "Votre match est prêt"
  const [matchReadyModal, setMatchReadyModal] = useState<TournamentMatch | null>(null);
  const notifiedMatchKeyRef = useRef<string | null>(null);

  // Export champion PNG & bonus classement
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportingCard, setExportingCard] = useState(false);
  const [tournamentBonusClaim, setTournamentBonusClaim] =
    useState<ClaimTournamentBonusResult | null>(null);
  const claimedTournamentBonusRef = useRef<string | null>(null);

  // Horloge locale pour startAt & walkovers
  const [nowMs, setNowMs] = useState(() => Date.now());
  const advanceRunningRef = useRef(false);
  const seenChatIdsRef = useRef<Set<string>>(new Set());
  const initialChatLoadedRef = useRef(false);
  const chatOpenRef = useRef(false);
  const blockedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setUnreadChat(0);
  }, [chatOpen]);

  useEffect(() => {
    blockedRef.current = blockedUids;
  }, [blockedUids]);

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
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Écouteur 1 : document du championnat
  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    setTournamentBonusClaim(null);
    claimedTournamentBonusRef.current = null;
    const unsub = subscribeTournament(
      tournamentCode,
      (docData) => {
        setTournament(docData);
        setLoading(false);
      },
      (err) => {
        setErrorMsg(getFriendlyErrorMessage(err));
        setLoading(false);
      }
    );
    return unsub;
  }, [tournamentCode]);

  const tournamentStatus = tournament?.status;
  const isEnrolled = Boolean(tournament?.players.includes(user.uid));
  const canReadSubcollections = Boolean(
    tournament && (isEnrolled || tournament.openSpectate)
  );

  // Écouteur salle d'attente sur entrants (fermé dès que le championnat est lancé)
  useEffect(() => {
    if (!canReadSubcollections || !tournamentStatus) return;

    if (tournamentStatus === 'registration') {
      const unsub = subscribeTournamentEntrants(
        tournamentCode,
        (list) => setEntrants(list),
        () => {}
      );
      return unsub;
    }

    let active = true;
    fetchTournamentEntrants(tournamentCode)
      .then((list) => {
        if (active) setEntrants(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tournamentCode, tournamentStatus, canReadSubcollections, tournament?.players.length]);

  // Écouteur 2 : collection des matchs (fermé quand un match actif est ouvert pour respecter la limite <= 3)
  useEffect(() => {
    if (
      !canReadSubcollections ||
      !tournamentStatus ||
      tournamentStatus === 'registration' ||
      tournamentStatus === 'cancelled' ||
      playingMatch !== null
    ) {
      return;
    }

    const unsub = subscribeTournamentMatches(
      tournamentCode,
      (list) => setMatches(list),
      () => {}
    );
    return unsub;
  }, [tournamentCode, tournamentStatus, canReadSubcollections, playingMatch]);

  // Écouteur 2 (alternatif pendant une partie) : mon match uniquement
  useEffect(() => {
    if (!playingMatch) {
      setLiveMyMatch(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'tournaments', tournamentCode, 'matches', playingMatch.matchId),
      (snap) => {
        if (!snap.exists()) {
          setLiveMyMatch(null);
          return;
        }
        const m = {
          ...(snap.data() as Omit<TournamentMatch, 'id'>),
          id: snap.id,
        };
        setLiveMyMatch(m);
        // En cas de nul rejoué en élimination directe, basculer sur le nouveau gameCode automatiquement
        if (m.status === 'playing' && m.gameCode && m.gameCode !== playingMatch.gameCode) {
          setPlayingMatch((prev) =>
            prev
              ? {
                  ...prev,
                  gameCode: m.gameCode,
                }
              : null
          );
        }
      },
      () => {}
    );
    return unsub;
  }, [tournamentCode, playingMatch?.matchId, playingMatch?.gameCode]);

  // Écouteur 3 : chat du championnat (inscrits uniquement, mis en pause pendant une partie ou spectateur)
  useEffect(() => {
    if (
      !isEnrolled ||
      !tournamentStatus ||
      tournamentStatus === 'cancelled' ||
      playingMatch !== null ||
      spectateGameCode !== null
    ) {
      return;
    }

    const unsub = subscribeTournamentChat(
      tournamentCode,
      (docs) => {
        if (!initialChatLoadedRef.current) {
          for (const m of docs) {
            if (m.id) seenChatIdsRef.current.add(m.id);
          }
          initialChatLoadedRef.current = true;
        } else if (!chatOpenRef.current) {
          let added = 0;
          for (const m of docs) {
            if (
              m.id &&
              !seenChatIdsRef.current.has(m.id) &&
              m.uid !== user.uid &&
              !blockedRef.current.has(m.uid)
            ) {
              added++;
            }
            if (m.id) seenChatIdsRef.current.add(m.id);
          }
          if (added > 0) setUnreadChat((c) => c + added);
        } else {
          for (const m of docs) {
            if (m.id) seenChatIdsRef.current.add(m.id);
          }
        }
        setChatMessages(docs);
      },
      () => {}
    );
    return unsub;
  }, [tournamentCode, isEnrolled, tournamentStatus, playingMatch, spectateGameCode, user.uid]);

  // Synchronise l'onglet du tour sélectionné avec le tour courant
  useEffect(() => {
    if (tournament?.currentRound && tournament.currentRound >= 1) {
      setSelectedRound(tournament.currentRound);
    }
  }, [tournament?.currentRound]);

  // QR code dans la feuille de partage
  useEffect(() => {
    if (!shareOpen || !qrCanvasRef.current || !tournament) return;
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?tid=${tournament.code}`
        : `/?tid=${tournament.code}`;
    void QRCode.toCanvas(qrCanvasRef.current, url, {
      width: 176,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  }, [shareOpen, tournament?.code]);

  const entrantsByUid = useMemo(() => {
    const map = new Map<string, TournamentEntrant>();
    for (const e of entrants) {
      map.set(e.uid, e);
    }
    return map;
  }, [entrants]);

  const integrity = useMemo(() => {
    if (!tournament) return { valid: true };
    if (tournament.status === 'registration' || tournament.status === 'cancelled') {
      return { valid: true };
    }
    if (matches.length === 0) return { valid: true };
    return verifyTournamentIntegrity(tournament, matches);
  }, [tournament, matches]);

  // Boucle d'arbitrage distribué (joueurs inscrits uniquement, jamais spectateurs)
  useEffect(() => {
    if (!tournament || !isEnrolled || playingMatch !== null) return;
    if (tournament.status !== 'registration' && tournament.status !== 'running') return;
    if (tournament.status === 'running' && (matches.length === 0 || !integrity.valid)) return;

    let cancelled = false;

    const runAdvanceCycle = async () => {
      if (advanceRunningRef.current || cancelled) return;
      advanceRunningRef.current = true;
      try {
        const gamesByCode: Record<string, GameDocument | null> = {};
        if (tournament.status === 'running') {
          const playingMatches = matches.filter((m) => m.status === 'playing' && m.gameCode);
          await Promise.all(
            playingMatches.map(async (m) => {
              try {
                const snap = await getDoc(doc(db, 'games', m.gameCode));
                gamesByCode[m.gameCode] = snap.exists()
                  ? (snap.data({ serverTimestamps: 'estimate' }) as GameDocument)
                  : null;
              } catch {
                // Ignorer si lecture ponctuelle indisponible
              }
            })
          );
        }

        if (cancelled) return;

        const actions = advance({
          currentUid: user.uid,
          tournament,
          entrants,
          matches,
          gamesByCode,
          nowMs: Date.now(),
        });

        for (const action of actions) {
          if (cancelled) break;
          await executeAdvanceAction({
            tournamentCode: tournament.code,
            currentUid: user.uid,
            user,
            profile: userProfile,
            entrants,
            action,
          });
        }
      } finally {
        advanceRunningRef.current = false;
      }
    };

    void runAdvanceCycle();
    const intervalId = window.setInterval(() => {
      void runAdvanceCycle();
    }, 4000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    tournament,
    isEnrolled,
    playingMatch,
    matches,
    entrants,
    integrity.valid,
    user,
    userProfile,
  ]);

  // Mon match actif (épinglé)
  const myActiveMatch = useMemo(() => {
    if (!isEnrolled) return null;
    return (
      matches.find(
        (m) =>
          m.status !== 'finished' &&
          (m.playerAId === user.uid || m.playerBId === user.uid)
      ) ?? null
    );
  }, [matches, isEnrolled, user.uid]);

  // Alerte "Votre match est prêt" : modal + son + vibration (visible) ou titre clignotant (caché)
  useEffect(() => {
    if (!myActiveMatch || myActiveMatch.status !== 'playing' || playingMatch !== null) {
      return;
    }
    const notifyKey = `${myActiveMatch.id}:${myActiveMatch.attempt}`;
    if (notifiedMatchKeyRef.current === notifyKey) return;
    notifiedMatchKeyRef.current = notifyKey;

    setMatchReadyModal(myActiveMatch);

    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible') {
      playMatchReadyChime(soundEnabled);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([60, 40, 80]);
      }
      return;
    }

    const originalTitle = document.title;
    let blink = false;
    const blinkId = window.setInterval(() => {
      blink = !blink;
      document.title = blink ? '⚔️ Votre match est prêt !' : originalTitle;
    }, 800);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        window.clearInterval(blinkId);
        document.title = originalTitle;
        playMatchReadyChime(soundEnabled);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([60, 40, 80]);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(blinkId);
      document.title = originalTitle;
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [myActiveMatch, playingMatch, soundEnabled]);

  // Réclamation automatique du bonus Elo de championnat à la fin du tournoi
  useEffect(() => {
    if (!tournament || tournament.status !== 'finished' || !isEnrolled) return;
    if (matches.length === 0 || entrants.length === 0) return;
    if (claimedTournamentBonusRef.current === tournament.code) return;
    claimedTournamentBonusRef.current = tournament.code;

    let active = true;
    claimTournamentBonus({
      user,
      profile: userProfile,
      tournament,
      entrants,
      matches,
    })
      .then((res) => {
        if (active && (res.claimed || res.alreadyClaimed) && res.bonus > 0) {
          setTournamentBonusClaim(res);
        }
      })
      .catch(() => {
        // Rattrapage silencieux si hors ligne
      });

    return () => {
      active = false;
    };
  }, [tournament, isEnrolled, matches, entrants, user, userProfile]);

  const standings = useMemo(() => {
    if (!tournament || tournament.format !== 'league') return [];
    return computeLeagueStandings(entrants, matches);
  }, [tournament, entrants, matches]);

  const podium = useMemo(() => {
    if (!tournament || tournament.status !== 'finished') return [];
    if (tournament.format === 'league') {
      return standings.slice(0, 3).map((row, idx) => ({
        rank: idx + 1,
        uid: row.uid,
        name: row.name,
        photo: row.photo,
        country: row.country,
        isBot: row.isBot,
        detail: `${row.points} pts · ${row.wins}V ${row.draws}N ${row.losses}D`,
      }));
    }

    // Élimination directe : 1er (champion finale), 2e (finaliste), 3e (demi-finalistes)
    const result: {
      rank: number;
      uid: string;
      name: string;
      photo: string;
      country: string;
      isBot: boolean;
      detail: string;
    }[] = [];

    const finalMatch = matches.find(
      (m) => m.round === tournament.totalRounds && m.slot === 1
    );
    const firstUid = tournament.championId || finalMatch?.winnerId || '';
    if (firstUid) {
      const e1 = entrantsByUid.get(firstUid);
      result.push({
        rank: 1,
        uid: firstUid,
        name: e1?.name || tournament.championName || 'Champion',
        photo: e1?.photo || '',
        country: e1?.country || '',
        isBot: e1?.isBot ?? isBotUid(firstUid),
        detail: 'Champion',
      });
    }

    if (finalMatch) {
      const secondUid =
        finalMatch.playerAId === firstUid ? finalMatch.playerBId : finalMatch.playerAId;
      if (secondUid && secondUid !== 'BYE') {
        const e2 = entrantsByUid.get(secondUid);
        result.push({
          rank: 2,
          uid: secondUid,
          name: e2?.name || 'Finaliste',
          photo: e2?.photo || '',
          country: e2?.country || '',
          isBot: e2?.isBot ?? isBotUid(secondUid),
          detail: 'Finaliste',
        });
      }
    }

    if (tournament.totalRounds >= 2) {
      const semiMatches = matches.filter((m) => m.round === tournament.totalRounds - 1);
      for (const sm of semiMatches) {
        if (!sm.winnerId) continue;
        const loserUid = sm.playerAId === sm.winnerId ? sm.playerBId : sm.playerAId;
        if (!loserUid || loserUid === 'BYE') continue;
        if (result.some((r) => r.uid === loserUid)) continue;
        const e3 = entrantsByUid.get(loserUid);
        result.push({
          rank: 3,
          uid: loserUid,
          name: e3?.name || 'Demi-finaliste',
          photo: e3?.photo || '',
          country: e3?.country || '',
          isBot: e3?.isBot ?? isBotUid(loserUid),
          detail: 'Demi-finaliste',
        });
        if (result.length >= 3) break;
      }
    }

    return result;
  }, [tournament, standings, matches, entrantsByUid]);

  async function handlePlayMyMatch(match: TournamentMatch) {
    if (!tournament || !match.gameCode || match.status !== 'playing') return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      const isVsBot = isBotUid(match.oId);
      const gSnap = await getDoc(doc(db, 'games', match.gameCode));
      if (!gSnap.exists() && match.xId === user.uid) {
        await executeAdvanceAction({
          tournamentCode: tournament.code,
          currentUid: user.uid,
          user,
          profile: userProfile,
          entrants,
          action: {
            type: 'ensure_game',
            matchId: match.id,
            gameCode: match.gameCode,
            xId: match.xId,
            oId: match.oId,
            isVsBot,
          },
        });
      } else if (
        gSnap.exists() &&
        (gSnap.data() as GameDocument).status === 'waiting' &&
        match.oId === user.uid &&
        !isVsBot
      ) {
        await executeAdvanceAction({
          tournamentCode: tournament.code,
          currentUid: user.uid,
          user,
          profile: userProfile,
          entrants,
          action: {
            type: 'join_game',
            matchId: match.id,
            gameCode: match.gameCode,
          },
        });
      }

      setMatchReadyModal(null);
      setPlayingMatch({
        matchId: match.id,
        gameCode: match.gameCode,
        isVsBot,
      });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleToggleReady() {
    if (!tournament || actionBusy) return;
    const myEntrant = entrantsByUid.get(user.uid);
    if (!myEntrant) return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      await toggleTournamentReady({
        code: tournament.code,
        uid: user.uid,
        ready: !myEntrant.ready,
      });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAddBot() {
    if (!tournament || actionBusy) return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      await addTournamentBot({ code: tournament.code, creatorUid: user.uid });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRemoveBot(botUid: string) {
    if (!tournament || actionBusy) return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      await removeTournamentBot({
        code: tournament.code,
        creatorUid: user.uid,
        botUid,
      });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleLaunch() {
    if (!tournament || actionBusy) return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      await launchTournament({ code: tournament.code, uid: user.uid });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleLeave() {
    if (!tournament || actionBusy) return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      await leaveTournament({ code: tournament.code, uid: user.uid });
      onBackHome();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleJoinFromLobby() {
    if (!tournament || actionBusy) return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      const res = await joinTournament({
        user,
        profile: userProfile,
        code: tournament.code,
      });
      if (!res.ok) {
        setErrorMsg(res.errorMessage || 'Impossible de rejoindre.');
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancel() {
    if (!tournament || actionBusy) return;
    setErrorMsg(null);
    setActionBusy(true);
    try {
      await cancelTournament({ code: tournament.code, creatorUid: user.uid });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleBlockPlayer(targetUid: string) {
    if (!targetUid || targetUid === user.uid || isBotUid(targetUid)) return;
    try {
      await blockUser(user.uid, targetUid);
      setBlockedUids((prev) => new Set([...prev, targetUid]));
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    }
  }

  async function handleExportChampionCard() {
    if (!tournament || exportingCard) return;
    setExportingCard(true);
    setExportStatus(null);
    try {
      const champEntrant = entrantsByUid.get(tournament.championId) ?? null;
      const outcome = await exportChampionCardAsPng(tournament, champEntrant);
      setExportStatus(
        outcome === 'shared' ? 'Carte champion partagée !' : 'Carte champion téléchargée !'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Échec de l’export.');
    } finally {
      setExportingCard(false);
    }
  }

  // Vue match actif en plein écran (réutilise AiGameView / MultiplayerGameView)
  if (playingMatch && tournament) {
    const label = `${tournament.name} · ${
      liveMyMatch ? `Tour ${liveMyMatch.round}/${tournament.totalRounds}` : tournament.code
    }`;
    const handleBackToTableau = () => {
      setPlayingMatch(null);
    };

    if (playingMatch.isVsBot) {
      return (
        <AiGameView
          user={user}
          gameCode={playingMatch.gameCode}
          soundEnabled={soundEnabled}
          onToggleSound={onToggleSound}
          onBackHome={onBackHome}
          onRematch={async () => {}}
          onOpenDetail={onOpenDetail}
          theme={theme}
          onToggleTheme={onToggleTheme}
          tournamentLabel={label}
          onReturnToTournament={handleBackToTableau}
        />
      );
    }

    return (
      <MultiplayerGameView
        user={user}
        userCountry={userProfile.country}
        userProfile={userProfile}
        gameCode={playingMatch.gameCode}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onBackHome={onBackHome}
        onCreateNewRoom={async () => {}}
        onOpenDetail={onOpenDetail}
        theme={theme}
        onToggleTheme={onToggleTheme}
        tournamentLabel={label}
        onReturnToTournament={handleBackToTableau}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] safe-top safe-bottom">
        <header className="sticky top-0 z-30 bg-[var(--ios-bg)]/85 ios-blur border-b border-[var(--ios-separator)] px-4 h-14 flex items-center justify-between">
          <SkeletonBlock className="h-6 w-20 rounded-full" />
          <SkeletonBlock className="h-5 w-28 rounded-full" />
          <SkeletonBlock className="h-9 w-9 rounded-full" />
        </header>
        <main className="max-w-3xl mx-auto px-4 py-5 space-y-4">
          <SkeletonBlock className="h-24 w-full rounded-[20px]" />
          <SkeletonList count={4} />
        </main>
      </div>
    );
  }

  if (!tournament) {
    return (
      <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex flex-col items-center justify-center p-4 text-center space-y-4 safe-top safe-bottom">
        <Trophy className="w-10 h-10 text-[var(--ios-label-secondary)]" />
        <h1 className="font-display text-xl font-bold">
          Championnat introuvable
        </h1>
        <p className="text-sm text-[var(--ios-label-secondary)] max-w-sm">
          {errorMsg || 'Ce championnat n’existe pas ou n’est plus accessible.'}
        </p>
        <button
          type="button"
          onClick={onBackHome}
          className="min-h-[48px] px-5 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
        >
          Retour à l&apos;accueil
        </button>
      </div>
    );
  }

  const isCreator = tournament.creatorId === user.uid;
  const myEntrant = entrantsByUid.get(user.uid) ?? null;
  const startAtMs = getTimestampMillis(tournament.startAt);
  const startAtReached = !startAtMs || nowMs >= startAtMs;
  const withinFiveMinutesOfStart =
    Boolean(startAtMs) && startAtMs > nowMs && startAtMs - nowMs <= 5 * 60_000;
  const canLaunch =
    tournament.status === 'registration' &&
    isEnrolled &&
    tournament.readyCount >= 3 &&
    startAtReached;

  const myChatCount = chatMessages.filter((m) => m.uid === user.uid).length;

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?tid=${tournament.code}`
      : `/?tid=${tournament.code}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Rejoins le championnat "${tournament.name}" sur Morpion avec le code ${tournament.code} : ${shareUrl}`
  )}`;

  const finalLiveMatch =
    tournament.format === 'knockout' && tournament.status === 'running'
      ? matches.find(
          (m) => m.round === tournament.totalRounds && m.slot === 1 && m.status === 'playing'
        )
      : undefined;

  const matchesInSelectedRound = matches.filter((m) => m.round === selectedRound);
  const roundNumbers = Array.from({ length: tournament.totalRounds }, (_, i) => i + 1);

  const renderPlayerCell = (
    uid: string,
    seed: number,
    isWinner: boolean,
    fallbackLabel: string
  ) => {
    if (!uid) {
      return (
        <span className="text-xs italic text-slate-400 dark:text-slate-500">
          {fallbackLabel}
        </span>
      );
    }
    if (uid === 'BYE') {
      return (
        <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
          Exempt (BYE)
        </span>
      );
    }
    const e = entrantsByUid.get(uid);
    const flag = e?.country ? countryCodeToFlag(e.country) : '';
    const bot = e?.isBot ?? isBotUid(uid);

    return (
      <div
        className={`flex items-center gap-2 min-w-0 ${
          isWinner ? 'text-emerald-700 dark:text-emerald-300 font-bold' : 'text-slate-800 dark:text-slate-200'
        }`}
      >
        {bot ? (
          <div className="w-7 h-7 rounded-full bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
            <Bot className="w-3.5 h-3.5" />
          </div>
        ) : (
          <Avatar src={e?.photo || ''} name={e?.name || 'Joueur'} size="sm" />
        )}
        <div className="min-w-0 flex-1 flex items-center gap-1.5">
          {seed > 0 && (
            <span className="text-[10px] font-mono font-bold text-slate-400 shrink-0">
              #{seed}
            </span>
          )}
          <span className="text-sm truncate">
            {flag ? `${flag} ` : ''}
            {e?.name || uid.slice(0, 8)}
          </span>
          {bot && (
            <span className="px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 text-[10px] font-bold shrink-0">
              IA
            </span>
          )}
        </div>
        {isWinner && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />}
      </div>
    );
  };

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex flex-col safe-bottom">
      <ErrorToast message={errorMsg} onDismiss={() => setErrorMsg(null)} />

      <header className="sticky top-0 z-30 bg-[var(--ios-bg)]/85 ios-blur border-b border-[var(--ios-separator)] safe-top">
        <div className="w-full max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              onBackHome();
            }}
            className="min-h-[44px] px-2 -ml-2 rounded-full text-[var(--ios-accent)] font-semibold text-sm flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Accueil</span>
          </button>

          <div className="min-w-0 text-center">
            <p className="font-display text-sm font-bold truncate">
              {tournament.name}
            </p>
            <p className="text-[11px] font-mono text-[var(--ios-label-secondary)]">
              {tournament.code} · {getTurnModeLabel(tournament.turnSeconds)}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setShareOpen(true);
              }}
              aria-label="Partager le championnat"
              className="min-h-[44px] min-w-[44px] rounded-full text-[var(--ios-accent)] hover:bg-[var(--ios-card-secondary)] flex items-center justify-center cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 py-5 pb-24 space-y-5">
        <ConnectivityBanner />

        {/* ÉTAT ANNULÉ */}
        {tournament.status === 'cancelled' && (
          <div className="ios-card p-8 text-center space-y-4">
            <XCircle className="w-12 h-12 text-[var(--ios-danger)] mx-auto" />
            <h1 className="font-display text-2xl font-bold">
              Championnat annulé
            </h1>
            <p className="text-sm text-[var(--ios-label-secondary)]">
              Le créateur a annulé ce championnat avant le lancement.
            </p>
            <button
              type="button"
              onClick={onBackHome}
              className="min-h-[48px] px-6 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
            >
              Retour à l&apos;accueil
            </button>
          </div>
        )}

        {/* PHASE 1 : SALLE D'ATTENTE / INSCRIPTION */}
        {tournament.status === 'registration' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-5 items-start">
            <div className="space-y-4">
              {withinFiveMinutesOfStart && myEntrant && !myEntrant.ready && (
                <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-3xl p-4 flex items-center gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                    Confirmez votre présence ! Les joueurs non prêts seront retirés à l&apos;heure du départ.
                  </p>
                </div>
              )}

              <div className="ios-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 className="font-display text-xl font-bold">
                      Salle d&apos;attente
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tournament.format === 'league' ? 'Ligue (tous contre tous)' : 'Élimination directe'} ·{' '}
                      {tournament.players.length}/{tournament.maxPlayers} joueurs ·{' '}
                      {tournament.openSpectate ? 'Spectateurs autorisés' : 'Privé'}
                    </p>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-mono text-sm font-bold tabular-nums">
                    {tournament.readyCount}/{tournament.players.length} prêts
                  </span>
                </div>

                {startAtMs > 0 && (
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>
                      Départ prévu :{' '}
                      {new Date(startAtMs).toLocaleString('fr-FR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                      {startAtReached ? ' (heure atteinte)' : ''}
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  {entrants.map((e) => {
                    const flag = e.country ? countryCodeToFlag(e.country) : '';
                    return (
                      <div
                        key={e.uid}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {e.isBot ? (
                            <div className="w-9 h-9 rounded-full bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
                              <Bot className="w-4 h-4" />
                            </div>
                          ) : (
                            <Avatar src={e.photo} name={e.name} size="sm" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                {flag ? `${flag} ` : ''}
                                {e.name}
                              </span>
                              {e.isBot && (
                                <span className="px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                                  IA
                                </span>
                              )}
                              {e.uid === tournament.creatorId && (
                                <span className="text-[10px] font-semibold text-slate-400">
                                  (Créateur)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded-xl text-xs font-bold ${
                              e.ready
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {e.ready ? 'Prêt' : 'En attente'}
                          </span>
                          {isCreator && e.isBot && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleRemoveBot(e.uid)}
                              aria-label={`Retirer ${e.name}`}
                              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="ios-card p-5 text-center space-y-3">
                <p className="text-xs font-semibold text-[var(--ios-label-secondary)]">
                  Code du championnat
                </p>
                <div className="py-2.5 px-4 rounded-[14px] bg-[var(--ios-bg)] font-mono text-3xl font-bold tracking-[0.2em] select-all">
                  {tournament.code}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    setShareOpen(true);
                  }}
                  className="w-full min-h-[48px] px-4 rounded-[14px] bg-[var(--ios-bg)] hover:bg-[var(--ios-card-secondary)] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-[var(--ios-accent)]" />
                  <span>Partager l&apos;invitation</span>
                </button>
              </div>

              <div className="ios-card p-5 space-y-3">
                {!isEnrolled ? (
                  <button
                    type="button"
                    disabled={actionBusy || tournament.players.length >= tournament.maxPlayers}
                    onClick={() => void handleJoinFromLobby()}
                    className="w-full min-h-[52px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-50 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Users className="w-5 h-5" />
                    <span>
                      {tournament.players.length >= tournament.maxPlayers
                        ? 'Championnat complet'
                        : 'S’inscrire au championnat'}
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleToggleReady()}
                      className={`w-full min-h-[52px] px-5 rounded-[16px] font-semibold text-base flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                        myEntrant?.ready
                          ? 'bg-[var(--ios-success)] text-white'
                          : 'bg-[var(--ios-card-secondary)] text-[var(--ios-label)]'
                      }`}
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      <span>{myEntrant?.ready ? 'Prêt (annuler)' : 'Je suis prêt'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!canLaunch || actionBusy}
                      onClick={() => void handleLaunch()}
                      className="w-full min-h-[52px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-45 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Play className="w-5 h-5" />
                      <span>Lancer le championnat</span>
                    </button>

                    {tournament.readyCount < 3 && (
                      <p className="text-xs text-center text-[var(--ios-label-secondary)]">
                        Minimum 3 joueurs prêts requis ({tournament.readyCount}/3).
                      </p>
                    )}

                    {isCreator && tournament.players.length < tournament.maxPlayers && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleAddBot()}
                        className="w-full min-h-[48px] px-4 rounded-[14px] border border-[var(--ios-separator)] bg-[var(--ios-bg)] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>+ Bot</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleLeave()}
                      className="w-full min-h-[44px] px-4 rounded-[14px] text-[var(--ios-label-secondary)] hover:bg-[var(--ios-bg)] font-semibold text-sm cursor-pointer"
                    >
                      Se retirer
                    </button>

                    {isCreator && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleCancel()}
                        className="w-full min-h-[44px] px-4 rounded-[14px] text-[var(--ios-danger)] hover:bg-[var(--ios-danger)]/10 font-semibold text-sm cursor-pointer"
                      >
                        Annuler le championnat
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* PHASE 2 & 3 : EN COURS OU TERMINÉ */}
        {(tournament.status === 'running' || tournament.status === 'finished') && (
          <div className="space-y-5">
            {/* PODIUM + CONFETTIS QUAND TERMINÉ */}
            {tournament.status === 'finished' && (
              <motion.div
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                className="relative overflow-hidden bg-gradient-to-br from-amber-50 via-white to-blue-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 border border-amber-200 dark:border-amber-700/50 rounded-3xl p-6 sm:p-8 shadow-sm text-center space-y-6"
              >
                {/* Confettis légers */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
                  {CONFETTI_PIECES.map((c, idx) => (
                    <motion.span
                      key={idx}
                      initial={{ y: -20, opacity: 0, rotate: 0 }}
                      animate={{
                        y: [0, 260],
                        opacity: [1, 1, 0],
                        rotate: [0, 180 + idx * 45],
                      }}
                      transition={{
                        duration: 2.6,
                        delay: c.delay,
                        repeat: Infinity,
                        repeatDelay: 2.2,
                      }}
                      style={{ left: c.left }}
                      className={`absolute top-0 w-2.5 h-2.5 rounded-sm ${c.color}`}
                    />
                  ))}
                </div>

                <div className="relative space-y-2">
                  <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 mx-auto flex items-center justify-center shadow-xs">
                    <Crown className="w-7 h-7" />
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
                    {tournament.championName} remporte le championnat !
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {tournament.format === 'league' ? 'Ligue' : 'Élimination directe'} ·{' '}
                    {tournament.players.length} joueurs · Code {tournament.code}
                  </p>
                </div>

                {/* Podium 1er / 2e / 3e */}
                <div className="relative grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto">
                  {podium.map((entry) => {
                    const flag = entry.country ? countryCodeToFlag(entry.country) : '';
                    return (
                      <div
                        key={entry.uid}
                        className={`rounded-2xl p-4 border flex flex-col items-center gap-2 ${
                          entry.rank === 1
                            ? 'bg-amber-100/70 dark:bg-amber-950/40 border-amber-300 dark:border-amber-600'
                            : 'bg-white/90 dark:bg-slate-900/90 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          {entry.rank === 1 ? '🥇 1er' : entry.rank === 2 ? '🥈 2e' : '🥉 3e'}
                        </span>
                        {entry.isBot ? (
                          <div className="w-10 h-10 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 flex items-center justify-center">
                            <Bot className="w-5 h-5" />
                          </div>
                        ) : (
                          <Avatar src={entry.photo} name={entry.name} size="md" />
                        )}
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate max-w-full">
                          {flag ? `${flag} ` : ''}
                          {entry.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{entry.detail}</p>
                      </div>
                    );
                  })}
                </div>

                {tournamentBonusClaim && tournamentBonusClaim.bonus > 0 && (
                  <p className="relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 text-xs font-bold tabular-nums">
                    Bonus classement ({tournamentBonusClaim.place}e place) : +{tournamentBonusClaim.bonus} Elo
                  </p>
                )}

                {exportStatus && (
                  <p className="relative text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    {exportStatus}
                  </p>
                )}

                <div className="relative flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={exportingCard}
                    onClick={() => void handleExportChampionCard()}
                    className="min-h-[48px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-2 cursor-pointer"
                  >
                    {exportingCard ? (
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full bg-white animate-pulse"
                      />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>Carte du champion</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBracketAfterFinish((s) => !s)}
                    className="min-h-[48px] px-5 rounded-[16px] bg-[var(--ios-card)] border border-[var(--ios-separator)] text-[var(--ios-label)] font-semibold text-sm cursor-pointer"
                  >
                    {showBracketAfterFinish ? 'Masquer le tableau' : 'Revoir le tableau'}
                  </button>
                  <button
                    type="button"
                    onClick={onBackHome}
                    className="min-h-[48px] px-5 rounded-[16px] bg-[var(--ios-card-secondary)] text-[var(--ios-label)] font-semibold text-sm cursor-pointer"
                  >
                    Accueil
                  </button>
                </div>
              </motion.div>
            )}

            {/* ALERTE D'INTÉGRITÉ */}
            {!integrity.valid && (
              <div
                role="alert"
                className="bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 rounded-3xl p-5 flex items-start gap-3"
              >
                <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold text-rose-800 dark:text-rose-200">
                    Tableau non conforme — championnat suspendu
                  </h2>
                  <p className="text-sm text-rose-700 dark:text-rose-300">
                    {integrity.reason || 'Le tirage ne correspond pas à la graine enregistrée.'}
                  </p>
                </div>
              </div>
            )}

            {/* BANDEAU D'ÉTAT EN COURS */}
            {tournament.status === 'running' && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-blue-600 dark:text-blue-400">
                    {tournament.format === 'league' ? 'Ligue' : 'Élimination directe'} ·{' '}
                    {tournament.matchesFinished}/{tournament.totalMatches} matchs terminés
                  </p>
                  <p className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                    Tour {tournament.currentRound}/{tournament.totalRounds} · fin estimée dans ~
                    {estimateRemainingMinutes(tournament)} min
                  </p>
                </div>
                {!isEnrolled && tournament.openSpectate && (
                  <span className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5" />
                    Mode spectateur
                  </span>
                )}
              </div>
            )}

            {/* BANNIÈRE FINALE EN DIRECT */}
            {finalLiveMatch && isEnrolled && (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div>
                    <p className="font-display text-sm font-bold text-amber-900 dark:text-amber-200">
                      Finale en direct !
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      {entrantsByUid.get(finalLiveMatch.playerAId)?.name || 'Joueur A'} vs{' '}
                      {entrantsByUid.get(finalLiveMatch.playerBId)?.name || 'Joueur B'}
                    </p>
                  </div>
                </div>
                {finalLiveMatch.gameCode && (
                  <button
                    type="button"
                    onClick={() => setSpectateGameCode(finalLiveMatch.gameCode)}
                    className="min-h-[44px] px-4 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Suivre</span>
                  </button>
                )}
              </div>
            )}

            {/* CARTE MON MATCH ÉPINGLÉE */}
            {tournament.status === 'running' && myActiveMatch && (
              <div className="bg-blue-600 text-white rounded-3xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-blue-100">
                    <Swords className="w-4 h-4" />
                    <span>
                      Mon match · Tour {myActiveMatch.round}
                      {myActiveMatch.attempt > 0 ? ` · Rejeu ${myActiveMatch.attempt + 1}/3` : ''}
                    </span>
                  </div>
                  <p className="font-display text-lg font-bold truncate">
                    {entrantsByUid.get(myActiveMatch.playerAId)?.name || 'À déterminer'} vs{' '}
                    {entrantsByUid.get(myActiveMatch.playerBId)?.name || 'À déterminer'}
                  </p>
                </div>

                {myActiveMatch.status === 'playing' && myActiveMatch.gameCode ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handlePlayMyMatch(myActiveMatch)}
                    className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-white text-blue-700 hover:bg-blue-50 font-bold text-sm flex items-center gap-2 cursor-pointer shrink-0"
                  >
                    <Play className="w-4 h-4" />
                    <span>Jouer</span>
                  </button>
                ) : (
                  <span className="px-3.5 py-2 rounded-2xl bg-white/15 text-xs font-semibold">
                    Préparation du match…
                  </span>
                )}
              </div>
            )}

            {/* TABLEAU OU CLASSEMENT (visible en cours ou si "Revoir le tableau") */}
            {(tournament.status === 'running' || showBracketAfterFinish) && (
              <div className="space-y-4">
                {/* Classement de ligue en haut */}
                {tournament.format === 'league' && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
                      <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                        Classement de la ligue
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
                          <tr>
                            <th className="py-2.5 pl-4 pr-2 font-semibold">#</th>
                            <th className="py-2.5 px-2 font-semibold">Joueur</th>
                            <th className="py-2.5 px-2 text-center font-semibold">J</th>
                            <th className="py-2.5 px-2 text-center font-semibold">V</th>
                            <th className="py-2.5 px-2 text-center font-semibold">N</th>
                            <th className="py-2.5 px-2 text-center font-semibold">D</th>
                            <th className="py-2.5 pl-2 pr-4 text-right font-semibold">Pts</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {standings.map((row, idx) => {
                            const flag = row.country ? countryCodeToFlag(row.country) : '';
                            return (
                              <tr
                                key={row.uid}
                                className={
                                  row.uid === user.uid
                                    ? 'bg-blue-50/50 dark:bg-blue-950/20'
                                    : ''
                                }
                              >
                                <td className="py-2.5 pl-4 pr-2 font-mono font-bold text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-2.5 px-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {row.isBot ? (
                                      <div className="w-7 h-7 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
                                        <Bot className="w-3.5 h-3.5" />
                                      </div>
                                    ) : (
                                      <Avatar src={row.photo} name={row.name} size="sm" />
                                    )}
                                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[140px]">
                                      {flag ? `${flag} ` : ''}
                                      {row.name}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono tabular-nums">{row.played}</td>
                                <td className="py-2.5 px-2 text-center font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                  {row.wins}
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono tabular-nums">{row.draws}</td>
                                <td className="py-2.5 px-2 text-center font-mono tabular-nums text-rose-600 dark:text-rose-400">
                                  {row.losses}
                                </td>
                                <td className="py-2.5 pl-2 pr-4 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                                  {row.points}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Onglets par tour */}
                {roundNumbers.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {roundNumbers.map((r) => {
                      const active = selectedRound === r;
                      const label =
                        tournament.format === 'knockout' && r === tournament.totalRounds
                          ? 'Finale'
                          : `Tour ${r}`;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setSelectedRound(r)}
                          className={`min-h-[44px] px-4 rounded-2xl text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                            active
                              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Cartes de matchs du tour */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {matchesInSelectedRound.map((m) => {
                    const isMine = m.playerAId === user.uid || m.playerBId === user.uid;
                    const canSpectate =
                      m.status === 'playing' &&
                      Boolean(m.gameCode) &&
                      !isMine &&
                      (isEnrolled || tournament.openSpectate);

                    const statusBadge =
                      m.status === 'finished'
                        ? m.resultType === 'bye'
                          ? 'Exempt'
                          : m.resultType === 'draw'
                          ? 'Nul'
                          : m.resultType === 'walkover'
                          ? 'Forfait'
                          : m.resultType === 'tiebreak'
                          ? 'Départage'
                          : m.resultType === 'auto'
                          ? 'Bot auto'
                          : 'Terminé'
                        : m.status === 'playing'
                        ? 'En cours'
                        : 'En attente';

                    return (
                      <div
                        key={m.id}
                        className={`bg-white dark:bg-slate-900 rounded-3xl p-4 border space-y-3 ${
                          isMine && m.status !== 'finished'
                            ? 'border-blue-400 dark:border-blue-500 ring-1 ring-blue-500/20'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono font-semibold text-slate-400">
                            Match {m.slot}
                            {m.attempt > 0 ? ` · Rejeu ${m.attempt + 1}` : ''}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${
                              m.status === 'playing'
                                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                                : m.status === 'finished'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {statusBadge}
                          </span>
                        </div>

                        <div className="space-y-2">
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                            {renderPlayerCell(
                              m.playerAId,
                              m.seedA,
                              m.status === 'finished' && m.winnerId === m.playerAId,
                              m.feederA ? `Vainqueur ${m.feederA}` : 'En attente'
                            )}
                          </div>
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                            {renderPlayerCell(
                              m.playerBId,
                              m.seedB,
                              m.status === 'finished' && m.winnerId === m.playerBId,
                              m.feederB ? `Vainqueur ${m.feederB}` : 'En attente'
                            )}
                          </div>
                        </div>

                        {(isMine && m.status === 'playing' && m.gameCode) || canSpectate ? (
                          <div className="pt-1 flex justify-end">
                            {isMine && m.status === 'playing' && m.gameCode ? (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handlePlayMyMatch(m)}
                                className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Play className="w-3.5 h-3.5" />
                                <span>Jouer</span>
                              </button>
                            ) : (
                              canSpectate && (
                                <button
                                  type="button"
                                  onClick={() => setSpectateGameCode(m.gameCode)}
                                  className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Suivre</span>
                                </button>
                              )
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bulle flottante Chat championnat (joueurs inscrits uniquement) */}
      {isEnrolled && tournament.status !== 'cancelled' && (
        <button
          type="button"
          onClick={() => setChatOpen(true)}
          aria-label="Ouvrir le chat du championnat"
          className="fixed bottom-5 right-5 z-40 min-h-[56px] min-w-[56px] px-4 rounded-full bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all"
        >
          <MessageCircle className="w-6 h-6" />
          {unreadChat > 0 && (
            <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-rose-500 text-white text-xs font-bold font-mono flex items-center justify-center">
              {unreadChat > 99 ? '99+' : unreadChat}
            </span>
          )}
        </button>
      )}

      {/* Alerte "Votre match est prêt" */}
      <BottomSheet
        open={Boolean(matchReadyModal)}
        onClose={() => setMatchReadyModal(null)}
        title="Votre match est prêt"
        maxWidthClass="sm:max-w-sm"
      >
        {matchReadyModal && (
          <div className="text-center space-y-4">
            <div className="w-12 h-12 rounded-[14px] bg-[var(--ios-accent)]/12 text-[var(--ios-accent)] mx-auto flex items-center justify-center">
              <Swords className="w-6 h-6" />
            </div>
            <p className="text-sm text-[var(--ios-label-secondary)]">
              Tour {matchReadyModal.round} ·{' '}
              {entrantsByUid.get(matchReadyModal.playerAId)?.name || 'Joueur A'} vs{' '}
              {entrantsByUid.get(matchReadyModal.playerBId)?.name || 'Joueur B'}
            </p>
            <div className="space-y-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handlePlayMyMatch(matchReadyModal)}
                className="w-full min-h-[52px] px-5 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-5 h-5" />
                <span>Jouer maintenant</span>
              </button>
              <button
                type="button"
                onClick={() => setMatchReadyModal(null)}
                className="w-full min-h-[44px] px-4 rounded-[14px] text-[var(--ios-label-secondary)] font-semibold text-sm cursor-pointer"
              >
                Plus tard
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Modale Partage ?tid= */}
      <BottomSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Inviter au championnat"
      >
        <div className="space-y-4 text-center">
          <div className="py-3 px-4 rounded-[16px] bg-[var(--ios-bg)] font-mono text-3xl font-bold tracking-[0.24em] select-all">
            {tournament.code}
          </div>

          <div className="flex justify-center">
            <div className="p-2.5 rounded-[18px] bg-white border border-[var(--ios-separator)] inline-block">
              <canvas
                ref={qrCanvasRef}
                aria-label={`QR code d'invitation pour ${tournament.code}`}
                className="block"
              />
            </div>
          </div>

          <div className="rounded-[14px] bg-[var(--ios-bg)] border border-[var(--ios-separator)] px-3 py-2 text-xs font-mono text-[var(--ios-label-secondary)] truncate select-all">
            {shareUrl}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  triggerHaptic(10);
                  setShareCopied(true);
                  window.setTimeout(() => setShareCopied(false), 1800);
                } catch {
                  // Ignore clipboard error
                }
              }}
              className="min-h-[48px] px-4 rounded-[14px] bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {shareCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{shareCopied ? 'Copié' : 'Copier'}</span>
            </button>

            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[48px] px-4 rounded-[14px] bg-[var(--ios-success)] text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>
          </div>
        </div>
      </BottomSheet>

      <TournamentSpectateModal
        gameCode={spectateGameCode}
        onClose={() => setSpectateGameCode(null)}
      />

      <TournamentChatSheet
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        tournamentCode={tournament.code}
        tournamentName={tournament.name}
        currentUid={user.uid}
        entrantsByUid={entrantsByUid}
        messages={chatMessages}
        myMessageCount={myChatCount}
        blockedUids={blockedUids}
        onBlockPlayer={handleBlockPlayer}
        onOpenReport={(targetUid, targetName, messageId) => {
          setChatOpen(false);
          setReportState({ open: true, uid: targetUid, name: targetName, messageId });
        }}
      />

      <ReportSheet
        open={reportState.open}
        onClose={() => setReportState({ open: false, uid: '', name: '', messageId: '' })}
        reporterUid={user.uid}
        reportedUid={reportState.uid}
        reportedName={reportState.name}
        gameId={tournament.code}
        messageId={reportState.messageId}
      />
    </div>
  );
}
