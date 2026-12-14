import { useState } from 'react';
import { Clock, Eye, Hash, Minus, Plus, Sparkles, Trophy, Users } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { OtpCodeInput } from './OtpCodeInput';
import { triggerHaptic } from '../lib/haptics';
import {
  estimateDuration,
  getDefaultTournamentFormat,
  recommendTurnSeconds,
  TOURNAMENT_TARGET_MINUTES,
  TOURNAMENT_TURN_OPTIONS,
} from '../lib/tournament';
import {
  SCHEMA_LIMITS,
  type TournamentFormat,
  type TournamentTurnSeconds,
} from '../types/game';

interface TournamentCreateModalProps {
  open: boolean;
  defaultCreatorName: string;
  onClose: () => void;
  onCreateTournament: (params: {
    name: string;
    format: TournamentFormat;
    maxPlayers: number;
    turnSeconds: TournamentTurnSeconds;
    openSpectate: boolean;
    startAtDate: Date | null;
  }) => Promise<string | null>;
  onJoinTournament: (code: string) => Promise<string | null>;
}

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function TournamentCreateModal({
  open,
  defaultCreatorName,
  onClose,
  onCreateTournament,
  onJoinTournament,
}: TournamentCreateModalProps) {
  const firstName = defaultCreatorName.trim().split(/\s+/)[0] || 'Morpion';
  const [tab, setTab] = useState<'create' | 'join'>('create');

  const [name, setName] = useState(`Tournoi de ${firstName}`.slice(0, 40));
  const [maxPlayers, setMaxPlayers] = useState(6);
  const [format, setFormat] = useState<TournamentFormat>('league');
  const [formatTouched, setFormatTouched] = useState(false);
  const [turnSeconds, setTurnSeconds] = useState<TournamentTurnSeconds>(10);
  const [targetMinutes, setTargetMinutes] = useState<number>(10);
  const [recommendNotice, setRecommendNotice] = useState<string | null>(null);
  const [openSpectate, setOpenSpectate] = useState(true);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleValue, setScheduleValue] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 10 * 60_000))
  );

  const [joinCode, setJoinCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const estimate = estimateDuration(maxPlayers, format, turnSeconds);

  function handleChangeMaxPlayers(next: number) {
    const clamped = Math.max(
      SCHEMA_LIMITS.TOURNAMENT_MIN_PLAYERS,
      Math.min(SCHEMA_LIMITS.TOURNAMENT_MAX_PLAYERS, next)
    );
    triggerHaptic(10);
    setMaxPlayers(clamped);
    setRecommendNotice(null);
    if (clamped > 6) {
      setFormat('knockout');
    } else if (!formatTouched) {
      setFormat(getDefaultTournamentFormat(clamped));
    }
  }

  function handleApplyRecommendedTurn() {
    triggerHaptic(10);
    const rec = recommendTurnSeconds(maxPlayers, format, targetMinutes);
    if (rec === null) {
      setRecommendNotice('Réduisez le nombre de joueurs');
    } else {
      setTurnSeconds(rec);
      setRecommendNotice(`Chrono réglé sur ${rec} s pour tenir en ${targetMinutes} min.`);
    }
  }

  async function handleSubmitCreate(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    const cleanName = name.trim();
    if (cleanName.length < 1 || cleanName.length > SCHEMA_LIMITS.TOURNAMENT_NAME_MAX) {
      setErrorMsg('Le nom doit contenir entre 1 et 40 caractères.');
      return;
    }

    let startAtDate: Date | null = null;
    if (scheduleEnabled) {
      const parsed = new Date(scheduleValue);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now() + 30_000) {
        setErrorMsg('L’heure de début programmée doit être dans le futur.');
        return;
      }
      startAtDate = parsed;
    }

    triggerHaptic(10);
    setSubmitting(true);
    try {
      const err = await onCreateTournament({
        name: cleanName,
        format,
        maxPlayers,
        turnSeconds,
        openSpectate,
        startAtDate,
      });
      if (err) setErrorMsg(err);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitJoin(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    const cleaned = joinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(cleaned)) {
      setErrorMsg('Entrez un code à 6 caractères.');
      return;
    }

    triggerHaptic(10);
    setSubmitting(true);
    try {
      const err = await onJoinTournament(cleaned);
      if (err) setErrorMsg(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      dismissible={!submitting}
      title="Championnat"
      maxWidthClass="sm:max-w-lg"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 p-1 rounded-[14px] bg-[var(--ios-bg)] border border-[var(--ios-separator)]">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              triggerHaptic(10);
              setErrorMsg(null);
              setTab('create');
            }}
            className={`min-h-[44px] rounded-[11px] text-sm font-semibold transition-all cursor-pointer ${
              tab === 'create'
                ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                : 'text-[var(--ios-label-secondary)]'
            }`}
          >
            Créer
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              triggerHaptic(10);
              setErrorMsg(null);
              setTab('join');
            }}
            className={`min-h-[44px] rounded-[11px] text-sm font-semibold transition-all cursor-pointer ${
              tab === 'join'
                ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                : 'text-[var(--ios-label-secondary)]'
            }`}
          >
            Rejoindre
          </button>
        </div>

        {tab === 'join' ? (
          <form onSubmit={handleSubmitJoin} className="space-y-4">
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-[var(--ios-label-secondary)] text-center">
                Entrez le code à 6 caractères du championnat
              </p>
              <OtpCodeInput
                value={joinCode}
                onChange={(code) => {
                  setErrorMsg(null);
                  setJoinCode(code);
                }}
                disabled={submitting}
                label="Code du championnat"
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-[var(--ios-danger)] font-semibold text-center">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || joinCode.trim().length < 6}
              className="w-full min-h-[52px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-45 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <>
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-white animate-pulse"
                  />
                  <span>Connexion…</span>
                </>
              ) : (
                <>
                  <Hash className="w-5 h-5" />
                  <span>Rejoindre</span>
                </>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmitCreate} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="tournament-name"
                className="block text-xs font-semibold text-[var(--ios-label-secondary)]"
              >
                Nom du championnat
              </label>
              <input
                id="tournament-name"
                type="text"
                maxLength={SCHEMA_LIMITS.TOURNAMENT_NAME_MAX}
                value={name}
                onChange={(e) => {
                  setErrorMsg(null);
                  setName(e.target.value);
                }}
                placeholder="Ex : Coupe du soir"
                className="w-full h-12 px-4 rounded-[14px] border border-[var(--ios-separator)] bg-[var(--ios-bg)] focus:border-[var(--ios-accent)] outline-none text-sm font-medium text-[var(--ios-label)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="ios-card-secondary p-3 space-y-2">
                <span className="text-xs font-semibold text-[var(--ios-label-secondary)] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  Joueurs max (3 à 20)
                </span>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={maxPlayers <= 3 || submitting}
                    onClick={() => handleChangeMaxPlayers(maxPlayers - 1)}
                    aria-label="Diminuer le nombre de joueurs"
                    className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[var(--ios-card)] border border-[var(--ios-separator)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="font-mono text-2xl font-bold tabular-nums">
                    {maxPlayers}
                  </span>
                  <button
                    type="button"
                    disabled={maxPlayers >= 20 || submitting}
                    onClick={() => handleChangeMaxPlayers(maxPlayers + 1)}
                    aria-label="Augmenter le nombre de joueurs"
                    className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[var(--ios-card)] border border-[var(--ios-separator)] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="ios-card-secondary p-3 space-y-2">
                <span className="text-xs font-semibold text-[var(--ios-label-secondary)]">
                  Format
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={maxPlayers > 6 || submitting}
                    onClick={() => {
                      triggerHaptic(10);
                      setFormat('league');
                      setFormatTouched(true);
                      setRecommendNotice(null);
                    }}
                    className={`min-h-[44px] px-2 rounded-[12px] text-xs font-bold transition-all cursor-pointer disabled:opacity-40 ${
                      format === 'league'
                        ? 'bg-[var(--ios-accent)] text-white shadow-xs'
                        : 'bg-[var(--ios-card)] text-[var(--ios-label)] border border-[var(--ios-separator)]'
                    }`}
                  >
                    Ligue
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      triggerHaptic(10);
                      setFormat('knockout');
                      setFormatTouched(true);
                      setRecommendNotice(null);
                    }}
                    className={`min-h-[44px] px-2 rounded-[12px] text-xs font-bold transition-all cursor-pointer ${
                      format === 'knockout'
                        ? 'bg-[var(--ios-accent)] text-white shadow-xs'
                        : 'bg-[var(--ios-card)] text-[var(--ios-label)] border border-[var(--ios-separator)]'
                    }`}
                  >
                    Élimination
                  </button>
                </div>
                {maxPlayers > 6 && (
                  <p className="text-[11px] text-[var(--ios-label-secondary)]">
                    Ligue réservée jusqu&apos;à 6 joueurs.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--ios-label-secondary)] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Chrono par coup
                </span>
                <span className="text-[11px] font-semibold text-[var(--ios-accent)]">
                  10 s conseillé
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {TOURNAMENT_TURN_OPTIONS.map((sec) => {
                  const active = turnSeconds === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        triggerHaptic(10);
                        setTurnSeconds(sec);
                        setRecommendNotice(null);
                      }}
                      className={`min-h-[44px] px-2 rounded-[12px] text-xs font-bold tabular-nums transition-all cursor-pointer ${
                        active
                          ? 'bg-[var(--ios-accent)] text-white shadow-xs'
                          : 'bg-[var(--ios-bg)] border border-[var(--ios-separator)] text-[var(--ios-label)]'
                      }`}
                    >
                      {sec} s
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ios-card-secondary p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--ios-label-secondary)]">
                  Durée cible
                </span>
                <div className="flex items-center gap-1">
                  {TOURNAMENT_TARGET_MINUTES.map((min) => (
                    <button
                      key={min}
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        triggerHaptic(10);
                        setTargetMinutes(min);
                        setRecommendNotice(null);
                      }}
                      className={`min-h-[36px] px-2.5 rounded-[10px] text-xs font-bold cursor-pointer ${
                        targetMinutes === min
                          ? 'bg-[var(--ios-accent)] text-white'
                          : 'bg-[var(--ios-card)] text-[var(--ios-label-secondary)] border border-[var(--ios-separator)]'
                      }`}
                    >
                      {min} min
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold">
                  ~{estimate.typicalTotalMinutes} min (max {estimate.maxTotalMinutes} min) ·{' '}
                  {estimate.concurrentMatches} match{estimate.concurrentMatches > 1 ? 's' : ''}/tour
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleApplyRecommendedTurn}
                  className="min-h-[40px] px-3 rounded-[12px] bg-amber-500/15 text-amber-600 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Chrono conseillé</span>
                </button>
              </div>

              {recommendNotice && (
                <p className="text-xs font-medium text-amber-600 dark:text-amber-300">
                  {recommendNotice}
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <label className="min-h-[48px] px-3.5 py-2 rounded-[14px] border border-[var(--ios-separator)] bg-[var(--ios-bg)] flex items-center justify-between gap-3 cursor-pointer">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Eye className="w-4 h-4 text-[var(--ios-label-secondary)]" />
                  Spectateurs ouverts
                </span>
                <input
                  type="checkbox"
                  checked={openSpectate}
                  onChange={(e) => setOpenSpectate(e.target.checked)}
                  className="w-5 h-5 accent-[var(--ios-accent)] rounded cursor-pointer"
                />
              </label>

              <div className="rounded-[14px] border border-[var(--ios-separator)] bg-[var(--ios-bg)] p-3 space-y-2.5">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-sm font-medium">
                    Heure programmée (optionnelle)
                  </span>
                  <input
                    type="checkbox"
                    checked={scheduleEnabled}
                    onChange={(e) => setScheduleEnabled(e.target.checked)}
                    className="w-5 h-5 accent-[var(--ios-accent)] rounded cursor-pointer"
                  />
                </label>
                {scheduleEnabled && (
                  <input
                    type="datetime-local"
                    value={scheduleValue}
                    onChange={(e) => setScheduleValue(e.target.value)}
                    className="w-full h-11 px-3 rounded-[12px] border border-[var(--ios-separator)] bg-[var(--ios-card)] text-sm text-[var(--ios-label)]"
                  />
                )}
              </div>
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-[var(--ios-danger)] font-semibold text-center">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[52px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-50 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <>
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-white animate-pulse"
                  />
                  <span>Création…</span>
                </>
              ) : (
                <>
                  <Trophy className="w-5 h-5" />
                  <span>Créer le championnat</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </BottomSheet>
  );
}
