import { AlertCircle, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { IOS_SPRING } from './BottomSheet';

interface ErrorToastProps {
  message: string | null;
  onDismiss?: () => void;
}

export function ErrorToast({ message, onDismiss }: ErrorToastProps) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          role="alert"
          initial={{ opacity: 0, y: -12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.96 }}
          transition={IOS_SPRING}
          className="fixed top-3 inset-x-4 z-50 max-w-md mx-auto safe-top pointer-events-none"
        >
          <div className="pointer-events-auto bg-[var(--ios-card)]/95 ios-blur border border-[var(--ios-danger)]/35 rounded-2xl px-3.5 py-2.5 shadow-lg flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-[var(--ios-danger)] shrink-0" />
            <p className="text-xs font-semibold text-[var(--ios-label)] truncate flex-1">
              {message}
            </p>
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Fermer l’alerte"
                className="min-h-[32px] min-w-[32px] rounded-full text-[var(--ios-label-secondary)] hover:bg-[var(--ios-card-secondary)] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
