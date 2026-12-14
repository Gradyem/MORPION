interface SkeletonBlockProps {
  className?: string;
}

export function SkeletonBlock({ className = '' }: SkeletonBlockProps) {
  return <div aria-hidden="true" className={`ios-skeleton rounded-2xl ${className}`} />;
}

export function SkeletonBoard() {
  return (
    <div
      aria-label="Chargement du plateau"
      className="w-full max-w-[320px] mx-auto grid grid-cols-3 gap-2.5 p-3 rounded-[24px] bg-[var(--ios-card)] border border-[var(--ios-separator)]"
    >
      {Array.from({ length: 9 }).map((_, idx) => (
        <div
          key={idx}
          className="aspect-square rounded-[18px] ios-skeleton"
        />
      ))}
    </div>
  );
}

export function SkeletonList({ count = 4 }: { count?: number }) {
  return (
    <div aria-label="Chargement" className="space-y-2.5">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="ios-card p-4 flex items-center gap-3"
        >
          <SkeletonBlock className="w-11 h-11 rounded-[14px] shrink-0" />
          <div className="flex-1 space-y-2">
            <SkeletonBlock className="h-3.5 w-2/5 rounded-full" />
            <SkeletonBlock className="h-3 w-3/5 rounded-full" />
          </div>
          <SkeletonBlock className="h-6 w-14 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
}
