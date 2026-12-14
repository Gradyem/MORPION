import type { ReactNode } from 'react';

interface CountdownAvatarRingProps {
  active: boolean;
  progress: number;
  remainingSeconds: number;
  defaultColor?: string;
  children: ReactNode;
}

export function CountdownAvatarRing({
  active,
  progress,
  remainingSeconds,
  defaultColor = '#007AFF',
  children,
}: CountdownAvatarRingProps) {
  const size = 46;
  const stroke = 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, progress));
  const dashOffset = circumference * (1 - clamped);

  let ringColor = defaultColor;
  if (active) {
    if (remainingSeconds <= 1) {
      ringColor = '#FF3B30';
    } else if (remainingSeconds <= 3) {
      ringColor = '#FF9500';
    }
  }

  return (
    <div className="relative w-[46px] h-[46px] flex items-center justify-center shrink-0">
      {active && (
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="absolute inset-0 -rotate-90 pointer-events-none"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={stroke}
            className="text-black/10 dark:text-white/15"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={ringColor}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset,stroke] duration-200 ease-linear"
          />
        </svg>
      )}
      <div className="relative z-10 flex items-center justify-center">{children}</div>
    </div>
  );
}
