import { useState } from 'react';
import { ChevronDown, Clock, Flame, Gauge, Infinity as InfinityIcon, Zap } from 'lucide-react';
import { EXTRA_TURN_SECONDS, TURN_MODE_PRESETS } from '../lib/timer';
import { triggerHaptic } from '../lib/haptics';
import type { TurnSeconds } from '../types/game';

interface TurnModeSelectorProps {
  value: TurnSeconds;
  disabled?: boolean;
  onChange: (seconds: TurnSeconds) => void;
}

function getPresetIcon(seconds: TurnSeconds) {
  switch (seconds) {
    case 0:
      return <InfinityIcon className="w-4 h-4" />;
    case 15:
      return <Gauge className="w-4 h-4" />;
    case 10:
      return <Flame className="w-4 h-4" />;
    case 5:
      return <Zap className="w-4 h-4" />;
    default:
      return <Clock className="w-4 h-4" />;
  }
}

export function TurnModeSelector({
  value,
  disabled = false,
  onChange,
}: TurnModeSelectorProps) {
  const [showMore, setShowMore] = useState(
    (EXTRA_TURN_SECONDS as readonly number[]).includes(value)
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ios-label-secondary)]">
          Chrono
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            triggerHaptic(10);
            setShowMore((s) => !s);
          }}
          aria-label="Afficher plus de durées de chrono"
          className="min-h-[36px] px-2.5 rounded-full text-xs font-semibold text-[var(--ios-accent)] flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <span>Plus</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${showMore ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1.5 p-1 bg-[var(--ios-card-secondary)]/75 rounded-[16px]">
        {TURN_MODE_PRESETS.map((preset) => {
          const active = value === preset.seconds;
          return (
            <button
              key={preset.seconds}
              type="button"
              disabled={disabled}
              onClick={() => {
                triggerHaptic(10);
                onChange(preset.seconds);
              }}
              aria-label={`Chrono ${preset.label}`}
              className={`min-h-[44px] px-1.5 py-2 rounded-[12px] text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer disabled:opacity-50 ${
                active
                  ? 'bg-[var(--ios-card)] text-[var(--ios-label)] shadow-xs'
                  : 'text-[var(--ios-label-secondary)] hover:text-[var(--ios-label)]'
              }`}
            >
              {getPresetIcon(preset.seconds)}
              <span className="whitespace-nowrap truncate max-w-full">{preset.label}</span>
            </button>
          );
        })}
      </div>

      {showMore && (
        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
          {EXTRA_TURN_SECONDS.map((sec) => {
            const active = value === sec;
            return (
              <button
                key={sec}
                type="button"
                disabled={disabled}
                onClick={() => {
                  triggerHaptic(10);
                  onChange(sec);
                }}
                className={`min-h-[44px] px-2 py-2 rounded-[14px] border text-xs font-semibold tabular-nums transition-all cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-[var(--ios-accent)]/12 border-[var(--ios-accent)] text-[var(--ios-accent)]'
                    : 'bg-[var(--ios-bg)] border-[var(--ios-separator)] text-[var(--ios-label)]'
                }`}
              >
                {sec} s
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
