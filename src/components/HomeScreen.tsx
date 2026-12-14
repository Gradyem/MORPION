import { useState } from 'react';
import {
  ChevronRight,
  Cpu,
  Hash,
  Play,
  Trophy,
  Users,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { BottomSheet } from './BottomSheet';
import { ConnectivityBanner } from './ConnectivityBanner';
import { ErrorToast } from './ErrorToast';
import { IosLargeHeader } from './IosLargeHeader';
import { OtpCodeInput } from './OtpCodeInput';
import { PendingBanner } from './PendingBanner';
import { ThemeToggle } from './ThemeToggle';
import { TurnModeSelector } from './TurnModeSelector';
import { countryCodeToFlag } from '../lib/countries';
import { triggerHaptic } from '../lib/haptics';
import { getTurnModeLabel } from '../lib/timer';
import type { ThemeMode } from '../hooks/useTheme';
import type { AiLevel, GameDocument, TurnSeconds } from '../types/game';

interface HomeScreenProps {
  userName: string;
  userPhoto: string;
  userCountry: string;
  aiLevel: AiLevel;
  onChangeAiLevel: (level: AiLevel) => void;
  turnSeconds: TurnSeconds;
  onChangeTurnSeconds: (seconds: TurnSeconds) => void;
  resumeGame: GameDocument | null;
  onResumeGame: (game: GameDocument) => void;
  onPlayAi: (level: AiLevel) => Promise<void>;
  onCreateMultiplayer: () => Promise<void>;
  onJoinWithCode: (code: string) => Promise<string | null>;
  onOpenTournament: () => void;
  onOpenLeaderboard: () => void;
  onOpenHistory: () => void;
  onOpenStats: () => void;
  onOpenProfile: () => void;
  onSignOut: () => void;
  pendingMessage: string | null;
  onCancelPending: () => void;
  externalError: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const AI_LEVEL_OPTIONS: { value: AiLevel; label: string }[] = [
  { value: 'easy', label: 'Facile' },
  { value: 'medium', label: 'Moyen' },
  { value: 'hard', label: 'Difficile' },
];

export function HomeScreen({
  userName,
  userPhoto,
  userCountry,
  aiLevel,
  onChangeAiLevel,
  turnSeconds,
  onChangeTurnSeconds,
  resumeGame,
  onResumeGame,
  onPlayAi,
  onCreateMultiplayer,
  onJoinWithCode,
  onOpenTournament,
  onOpenProfile,
  pendingMessage,
  onCancelPending,
  externalError,
  theme,
  onToggleTheme,
}: HomeScreenProps) {
  const [aiSheetOpen, setAiSheetOpen] = useState(false);
  const [friendsSheetOpen, setFriendsSheetOpen] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const isBusy = Boolean(pendingMessage) || isJoining;
  const userFlag = countryCodeToFlag(userCountry);
  const cadenceLabel = getTurnModeLabel(turnSeconds);
  const currentAiLabel =
    AI_LEVEL_OPTIONS.find((o) => o.value === aiLevel)?.label || 'Difficile';

  async function handlePlayAiClick() {
    triggerHaptic(10);
    setActionError(null);
    setAiSheetOpen(false);
    try {
      await onPlayAi(aiLevel);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Impossible de démarrer la partie.');
    }
  }

  async function handleCreateClick() {
    triggerHaptic(10);
    setActionError(null);
    setFriendsSheetOpen(false);
    try {
      await onCreateMultiplayer();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Impossible de créer la partie.');
    }
  }

  async function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setJoinError(null);
    const cleaned = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(cleaned)) {
      setJoinError('Code à 6 caractères requis.');
      return;
    }
    triggerHaptic(10);
    setIsJoining(true);
    try {
      const error = await onJoinWithCode(cleaned);
      if (error) {
        setJoinError(error);
      } else {
        setShowJoinModal(false);
        setRoomCode('');
      }
    } finally {
      setIsJoining(false);
    }
  }

  const displayedError = actionError || externalError;
  const resumeLabel = resumeGame
    ? resumeGame.mode === 'ai'
      ? 'IA'
      : resumeGame.status === 'waiting'
      ? resumeGame.code
      : resumeGame.playerOName || resumeGame.playerXName
    : '';

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] pb-24">
      <ErrorToast message={displayedError} onDismiss={() => setActionError(null)} />

      <IosLargeHeader
        title="Jouer"
        leading={
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              triggerHaptic(10);
              onOpenProfile();
            }}
            aria-label={`Profil de ${userName}`}
            className="min-h-[44px] min-w-[44px] rounded-full flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Avatar src={userPhoto} name={userName} size="sm" />
            {userFlag && (
              <span className="text-base leading-none" aria-hidden="true">
                {userFlag}
              </span>
            )}
          </button>
        }
        trailing={<ThemeToggle theme={theme} onToggle={onToggleTheme} />}
      />

      <main className="max-w-lg mx-auto px-4 pt-2 space-y-3.5">
        <ConnectivityBanner />
        <PendingBanner message={pendingMessage} onCancel={onCancelPending} />

        {resumeGame && (
          <div className="ios-card px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-[var(--ios-success)] shrink-0"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">{resumeLabel}</p>
                <p className="text-xs font-mono tabular-nums text-[var(--ios-label-secondary)]">
                  {resumeGame.moveCount}/9
                  {resumeGame.turnSeconds ? ` · ${getTurnModeLabel(resumeGame.turnSeconds)}` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                triggerHaptic(10);
                onResumeGame(resumeGame);
              }}
              aria-label="Reprendre la partie en cours"
              className="min-h-[44px] px-4 rounded-full bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-[0.97] transition-transform disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Reprendre</span>
            </button>
          </div>
        )}

        <div className="space-y-3">
          {/* Gros bouton IA */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              triggerHaptic(10);
              setAiSheetOpen(true);
            }}
            aria-label={`Jouer contre l’IA Minimax (${currentAiLabel}, ${cadenceLabel})`}
            className="w-full min-h-[104px] rounded-[24px] bg-[var(--ios-accent)] text-white px-5 py-5 flex items-center justify-between gap-4 shadow-[var(--ios-shadow)] active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-55"
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-13 h-13 rounded-[16px] bg-white/20 flex items-center justify-center shrink-0">
                <Cpu className="w-7 h-7" />
              </div>
              <div className="text-left min-w-0">
                <span className="block font-display text-2xl font-bold tracking-tight">
                  IA
                </span>
                <span className="block text-xs font-semibold text-white/80">
                  {currentAiLabel} · {cadenceLabel}
                </span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-white/80 shrink-0" />
          </button>

          {/* Gros bouton Amis */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              triggerHaptic(10);
              setFriendsSheetOpen(true);
            }}
            aria-label={`Créer une partie entre amis (${cadenceLabel})`}
            className="w-full min-h-[100px] ios-card px-5 py-5 flex items-center justify-between gap-4 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-55"
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-13 h-13 rounded-[16px] bg-[#FF3B30]/12 text-[var(--ios-danger)] flex items-center justify-center shrink-0">
                <Users className="w-7 h-7" />
              </div>
              <div className="text-left min-w-0">
                <span className="block font-display text-2xl font-bold tracking-tight">
                  Amis
                </span>
                <span className="block text-xs font-semibold text-[var(--ios-label-secondary)]">
                  {cadenceLabel}
                </span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[var(--ios-label-secondary)] shrink-0" />
          </button>

          {/* Gros bouton Championnat */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              triggerHaptic(10);
              onOpenTournament();
            }}
            aria-label="Créer ou rejoindre un championnat"
            className="w-full min-h-[100px] ios-card px-5 py-5 flex items-center justify-between gap-4 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-55"
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-13 h-13 rounded-[16px] bg-[#FF9500]/15 text-[#FF9500] flex items-center justify-center shrink-0">
                <Trophy className="w-7 h-7" />
              </div>
              <div className="text-left min-w-0">
                <span className="block font-display text-2xl font-bold tracking-tight">
                  Championnat
                </span>
                <span className="block text-xs font-semibold text-[var(--ios-label-secondary)]">
                  3–20 joueurs
                </span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[var(--ios-label-secondary)] shrink-0" />
          </button>

          {/* Bouton secondaire Rejoindre */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              triggerHaptic(10);
              setJoinError(null);
              setShowJoinModal(true);
            }}
            aria-label="Rejoindre une salle avec un code à 6 caractères"
            className="w-full min-h-[54px] rounded-[18px] bg-[var(--ios-card-secondary)]/80 hover:bg-[var(--ios-card-secondary)] text-[var(--ios-label)] font-semibold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-55"
          >
            <Hash className="w-5 h-5 text-[var(--ios-accent)]" />
            <span>Rejoindre</span>
          </button>
        </div>
      </main>

      {/* Feuille IA : niveau + chrono */}
      <BottomSheet
        open={aiSheetOpen}
        onClose={() => setAiSheetOpen(false)}
        title="Contre l’IA"
      >
        <div className="space-y-5 pt-1">
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ios-label-secondary)]">
              Niveau
            </span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[var(--ios-card-secondary)]/75 rounded-[16px]">
              {AI_LEVEL_OPTIONS.map((opt) => {
                const active = aiLevel === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      triggerHaptic(10);
                      onChangeAiLevel(opt.value);
                    }}
                    className={`min-h-[44px] rounded-[12px] text-sm font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                        : 'text-[var(--ios-label-secondary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <TurnModeSelector value={turnSeconds} onChange={onChangeTurnSeconds} />

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handlePlayAiClick()}
            className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] text-white font-semibold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-55"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Jouer</span>
          </button>
        </div>
      </BottomSheet>

      {/* Feuille Amis : chrono + Créer */}
      <BottomSheet
        open={friendsSheetOpen}
        onClose={() => setFriendsSheetOpen(false)}
        title="Entre amis"
      >
        <div className="space-y-5 pt-1">
          <TurnModeSelector value={turnSeconds} onChange={onChangeTurnSeconds} />

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleCreateClick()}
            className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] text-white font-semibold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer disabled:opacity-55"
          >
            <Users className="w-5 h-5" />
            <span>Créer</span>
          </button>
        </div>
      </BottomSheet>

      {/* Feuille Rejoindre : 6 cases de saisie */}
      <BottomSheet
        open={showJoinModal}
        onClose={() => {
          if (!isJoining) setShowJoinModal(false);
        }}
        title="Rejoindre"
        dismissible={!isJoining}
      >
        <form onSubmit={handleJoinSubmit} className="space-y-5 pt-2">
          <OtpCodeInput
            value={roomCode}
            disabled={isJoining}
            onChange={(next) => {
              setJoinError(null);
              setRoomCode(next);
            }}
          />

          {joinError && (
            <p role="alert" className="text-xs font-semibold text-[var(--ios-danger)] text-center">
              {joinError}
            </p>
          )}

          <button
            type="submit"
            disabled={isJoining || roomCode.trim().length < 6}
            className="w-full min-h-[52px] rounded-[18px] bg-[var(--ios-accent)] disabled:opacity-45 text-white font-semibold text-base flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
          >
            {isJoining ? (
              <>
                <span className="w-2 h-2 rounded-full bg-white ios-skeleton" />
                <span>Connexion…</span>
              </>
            ) : (
              <span>Rejoindre</span>
            )}
          </button>
        </form>
      </BottomSheet>
    </div>
  );
}
