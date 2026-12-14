import { useState } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { triggerHaptic } from '../lib/haptics';
import type { ThemeMode } from '../hooks/useTheme';

interface TermsScreenProps {
  onAccept: () => Promise<void>;
  onSignOut: () => Promise<void>;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function TermsScreen({
  onAccept,
  onSignOut,
  theme,
  onToggleTheme,
}: TermsScreenProps) {
  const [isOver13, setIsOver13] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isOver13 || submitting) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await onAccept();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer votre accord pour le moment.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex flex-col safe-top safe-bottom">
      <header className="w-full max-w-lg mx-auto px-4 pt-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="min-h-[44px] px-3 -ml-2 rounded-full text-xs font-semibold text-[var(--ios-label-secondary)] hover:text-[var(--ios-label)] flex items-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Déconnexion</span>
        </button>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <form
          onSubmit={handleSubmit}
          className="ios-card w-full max-w-md p-6 space-y-5"
        >
          <div className="w-12 h-12 rounded-[14px] bg-[var(--ios-accent)]/12 text-[var(--ios-accent)] flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Confidentialité
            </h1>
            <div className="text-sm text-[var(--ios-label-secondary)] space-y-1.5 leading-relaxed">
              <p>1. Votre nom, photo et pays sont visibles par vos adversaires.</p>
              <p>2. Votre adresse e-mail reste strictement privée.</p>
              <p>3. Restez respectueux dans le chat ; tout abus peut être signalé.</p>
              <p>4. Le partage WhatsApp exige un accord mutuel.</p>
              <p>5. Vous pouvez effacer vos données à tout moment depuis votre profil.</p>
            </div>
          </div>

          <label className="ios-card-secondary flex items-center gap-3 px-4 py-3 cursor-pointer min-h-[52px]">
            <input
              type="checkbox"
              checked={isOver13}
              onChange={(e) => {
                triggerHaptic(10);
                setIsOver13(e.target.checked);
              }}
              className="w-5 h-5 rounded accent-[var(--ios-accent)] shrink-0 cursor-pointer"
            />
            <span className="text-sm font-semibold">
              J&apos;ai 13 ans ou plus
            </span>
          </label>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-[var(--ios-danger)] font-semibold bg-[var(--ios-danger)]/10 rounded-xl px-3.5 py-2.5"
            >
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={!isOver13 || submitting}
            className="w-full min-h-[52px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-45 text-white font-semibold text-base flex items-center justify-center gap-2 cursor-pointer transition-opacity"
          >
            {submitting ? (
              <>
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-white animate-pulse"
                />
                <span>Enregistrement…</span>
              </>
            ) : (
              <span>Continuer</span>
            )}
          </button>
        </form>
      </main>
    </div>
  );
}
