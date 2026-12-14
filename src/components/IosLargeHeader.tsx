import { useEffect, useState, type ReactNode } from 'react';

interface IosLargeHeaderProps {
  title: string;
  trailing?: ReactNode;
  leading?: ReactNode;
}

export function IosLargeHeader({ title, trailing, leading }: IosLargeHeaderProps) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    function onScroll() {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      setCollapsed(y > 28);
    }
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [title]);

  return (
    <>
      <header
        className={`sticky top-0 z-30 safe-top transition-colors duration-200 ${
          collapsed
            ? 'bg-[var(--ios-bg)]/85 ios-blur border-b border-[var(--ios-separator)]'
            : 'bg-transparent'
        }`}
      >
        <div className="max-w-lg mx-auto h-12 px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-[44px]">{leading}</div>
          <span
            className={`font-display text-[17px] font-semibold tracking-tight transition-all duration-200 truncate ${
              collapsed ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1 pointer-events-none'
            }`}
          >
            {title}
          </span>
          <div className="flex items-center justify-end gap-1.5 min-w-[44px]">
            {trailing}
          </div>
        </div>
      </header>

      <div className="max-w-lg mx-auto px-4 pt-0.5 pb-2">
        <h1
          className={`font-display text-[32px] leading-[1.1] font-bold tracking-tight transition-all duration-200 origin-left ${
            collapsed ? 'opacity-0 scale-95 h-0 overflow-hidden' : 'opacity-100 scale-100'
          }`}
        >
          {title}
        </h1>
      </div>
    </>
  );
}
