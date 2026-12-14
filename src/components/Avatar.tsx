import { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  accent?: 'blue' | 'rose' | 'slate';
}

export function Avatar({ src, name, size = 'md', accent = 'slate' }: AvatarProps) {
  const [imgError, setImgError] = useState(false);

  const initials =
    (name || 'J')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'J';

  const sizeClasses =
    size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
      ? 'w-14 h-14 text-lg'
      : 'w-10 h-10 text-sm';

  const fallbackClasses =
    accent === 'blue'
      ? 'bg-[#007AFF]/12 text-[#007AFF] dark:text-[#0A84FF] border-[#007AFF]/25'
      : accent === 'rose'
      ? 'bg-[#FF3B30]/12 text-[#FF3B30] border-[#FF3B30]/25'
      : 'bg-[var(--ios-card-secondary)] text-[var(--ios-label)] border-[var(--ios-separator)]';

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClasses} rounded-full object-cover border border-[var(--ios-separator)] shrink-0 bg-[var(--ios-card-secondary)]`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${sizeClasses} ${fallbackClasses} rounded-full border font-display font-bold flex items-center justify-center shrink-0 select-none`}
    >
      {initials}
    </div>
  );
}
