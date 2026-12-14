import { motion } from 'motion/react';
import { IOS_SPRING } from './BottomSheet';
import { ThemeToggle } from './ThemeToggle';
import { triggerHaptic } from '../lib/haptics';
import type { ThemeMode } from '../hooks/useTheme';

interface LoginScreenProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  errorMessage: string | null;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

const PREVIEW_BOARD = ['X', 'O', '', '', 'X', 'O', '', '', 'X'] as const;

export function LoginScreen({
  onSignIn,
  isSigningIn,
  errorMessage,
  theme,
  onToggleTheme,
}: LoginScreenProps) {
  return (
    <div className="min-h-dvh bg-[var(--ios-bg)] text-[var(--ios-label)] flex flex-col justify-between px-4 py-5 sm:px-8 safe-top safe-bottom">
      <header className="w-full max-w-4xl mx-auto flex items-center justify-between gap-4">
        <span className="font-display text-xl font-bold tracking-tight">
          Morpion
        </span>
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      </header>

      <main className="w-full max-w-4xl mx-auto my-auto py-8 grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14 items-center">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={IOS_SPRING}
          className="space-y-6 text-center lg:text-left"
        >
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--ios-accent)]">
              IA Minimax · Multijoueur · Championnats
            </p>
            <h1 className="font-display text-[32px] sm:text-5xl font-extrabold tracking-tight text-balance leading-[1.08]">
              Jouez au morpion, en solo ou en duel.
            </h1>
            <p className="text-sm sm:text-base text-[var(--ios-label-secondary)] max-w-md mx-auto lg:mx-0 leading-relaxed">
              Affrontez l’IA sur 3 niveaux, défiez un ami par code ou lancez un tournoi.
            </p>
          </div>

          <div className="max-w-sm mx-auto lg:mx-0 space-y-3 pt-1">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                onSignIn();
              }}
              disabled={isSigningIn}
              className="w-full min-h-[54px] px-6 py-3.5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-60 text-white font-semibold text-base flex items-center justify-center gap-3 shadow-sm active:scale-[0.98] transition-all cursor-pointer"
            >
              {isSigningIn ? (
                <>
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full bg-white animate-pulse"
                  />
                  <span>Connexion…</span>
                </>
              ) : (
                <>
                  <svg className="w-5 h-5 shrink-0 bg-white rounded-full p-0.5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Continuer avec Google</span>
                </>
              )}
            </button>

            {errorMessage && (
              <p
                role="alert"
                className="text-xs text-[var(--ios-danger)] font-semibold text-center lg:text-left"
              >
                {errorMessage}
              </p>
            )}

            <p className="text-[11px] text-[var(--ios-label-secondary)] leading-relaxed">
              Votre profil est enregistré de façon sécurisée pour suivre vos parties.
            </p>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={IOS_SPRING}
          className="hidden sm:flex justify-center"
        >
          <div className="ios-card w-full max-w-[320px] p-4 space-y-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--ios-label-secondary)] px-1">
              <span>Vous · X</span>
              <span>O · IA</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5 bg-[var(--ios-bg)] p-2.5 rounded-[20px]">
              {PREVIEW_BOARD.map((cell, idx) => {
                const isDiag = idx === 0 || idx === 4 || idx === 8;
                return (
                  <div
                    key={idx}
                    className={`aspect-square rounded-[14px] flex items-center justify-center font-display text-3xl font-extrabold border ${
                      isDiag
                        ? 'bg-[var(--ios-accent)]/12 border-[var(--ios-accent)] text-[var(--ios-accent)]'
                        : cell === 'O'
                        ? 'bg-[var(--ios-card)] border-[var(--ios-separator)] text-[var(--ios-danger)]'
                        : 'bg-[var(--ios-card)] border-[var(--ios-separator)] text-[var(--ios-label-secondary)]/30'
                    }`}
                  >
                    {cell}
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between text-xs px-1">
              <span className="font-semibold text-[var(--ios-accent)]">Victoire</span>
              <span className="font-mono tabular-nums text-[var(--ios-label-secondary)]">5 coups</span>
            </div>
          </div>
        </motion.div>
      </main>

      <footer className="w-full max-w-4xl mx-auto text-center lg:text-left text-[11px] text-[var(--ios-label-secondary)]">
        Authentification sécurisée Google
      </footer>
    </div>
  );
}
