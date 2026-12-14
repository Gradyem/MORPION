import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerAction?: ReactNode;
  dismissible?: boolean;
  maxWidthClass?: string;
  children: ReactNode;
}

export const IOS_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 32,
  mass: 0.9,
};

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  headerAction,
  dismissible = true,
  maxWidthClass = 'sm:max-w-md',
  children,
}: BottomSheetProps) {
  useEffect(() => {
    if (!open || !dismissible) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, dismissible, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 ios-blur flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (dismissible) {
              triggerHaptic(10);
              onClose();
            }
          }}
        >
          <motion.div
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={IOS_SPRING}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${maxWidthClass} bg-[var(--ios-card)] text-[var(--ios-label)] rounded-t-[24px] sm:rounded-[24px] border border-[var(--ios-separator)] shadow-2xl flex flex-col max-h-[90dvh] safe-bottom overflow-hidden`}
          >
            <div className="pt-2.5 pb-2 px-5 shrink-0">
              <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto mb-2.5" />
              {(title || headerAction || dismissible) && (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    {title && (
                      <h2 className="font-display text-lg font-bold tracking-tight truncate">
                        {title}
                      </h2>
                    )}
                    {subtitle && (
                      <p className="text-xs text-[var(--ios-label-secondary)] truncate">
                        {subtitle}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {headerAction}
                    {dismissible && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(10);
                          onClose();
                        }}
                        aria-label="Fermer"
                        className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-card-secondary)]/70 hover:bg-[var(--ios-card-secondary)] text-[var(--ios-label-secondary)] flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="overflow-y-auto px-5 pb-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
