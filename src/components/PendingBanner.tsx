import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { triggerHaptic } from '../lib/haptics';

interface PendingBannerProps {
  message: string | null;
  onCancel?: () => void;
  delayMs?: number;
}

export function PendingBanner({
  message,
  onCancel,
  delayMs = 8500,
}: PendingBannerProps) {
  const [showCancel, setShowCancel] = useState(false);

  useEffect(() => {
    if (!message) {
      setShowCancel(false);
      return;
    }
    setShowCancel(false);
    const id = window.setTimeout(() => {
      setShowCancel(true);
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [message, delayMs]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="ios-card px-4 py-3 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <span
          aria-hidden="true"
          className="w-2.5 h-2.5 rounded-full bg-[var(--ios-accent)] ios-skeleton shrink-0"
        />
        <span className="text-sm font-medium text-[var(--ios-label)] truncate">
          {message}
        </span>
      </div>

      {showCancel && onCancel && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            onCancel();
          }}
          aria-label="Annuler l’attente"
          className="min-h-[44px] px-3.5 rounded-full bg-[var(--ios-card-secondary)] hover:opacity-80 text-xs font-semibold text-[var(--ios-label)] flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" />
          <span>Annuler</span>
        </button>
      )}
    </div>
  );
}
