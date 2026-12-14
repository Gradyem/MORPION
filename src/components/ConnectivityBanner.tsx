import { CloudOff } from 'lucide-react';
import { useNetworkStatus } from '../hooks/useNetworkStatus';

interface ConnectivityBannerProps {
  fromCache?: boolean;
  hasPendingWrites?: boolean;
  contextLabel?: string;
}

export function ConnectivityBanner({
  fromCache = false,
  hasPendingWrites = false,
  contextLabel,
}: ConnectivityBannerProps) {
  const isOnline = useNetworkStatus();

  if (isOnline && !hasPendingWrites && !fromCache) {
    return null;
  }

  if (isOnline && !hasPendingWrites) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="ios-card px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2.5 border-[var(--ios-separator)]"
    >
      {!isOnline ? (
        <>
          <CloudOff className="w-4 h-4 shrink-0 text-amber-500" />
          <span className="text-[var(--ios-label)] truncate">
            {contextLabel || 'Hors ligne, en attente de synchronisation'}
          </span>
        </>
      ) : (
        <>
          <span
            aria-hidden="true"
            className="w-2.5 h-2.5 rounded-full bg-[var(--ios-accent)] animate-pulse shrink-0"
          />
          <span className="text-[var(--ios-label)] truncate">
            En attente de synchronisation…
          </span>
        </>
      )}
    </div>
  );
}
