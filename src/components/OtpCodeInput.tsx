import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { triggerHaptic } from '../lib/haptics';

interface OtpCodeInputProps {
  value: string;
  onChange: (nextCode: string) => void;
  disabled?: boolean;
  label?: string;
}

export function OtpCodeInput({
  value,
  onChange,
  disabled = false,
  label = 'Code à 6 caractères',
}: OtpCodeInputProps) {
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const normalized = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const chars = Array.from({ length: 6 }, (_, i) => normalized[i] || '');

  function setCharAt(idx: number, char: string) {
    const arr = [...chars];
    arr[idx] = char;
    const next = arr.join('').replace(/[^A-Z0-9]/g, '').slice(0, 6);
    onChange(next);
  }

  function handleChange(idx: number, raw: string) {
    const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!cleaned) {
      setCharAt(idx, '');
      return;
    }
    if (cleaned.length > 1) {
      const merged = (normalized.slice(0, idx) + cleaned).slice(0, 6);
      onChange(merged);
      const nextIdx = Math.min(5, merged.length);
      inputRefs.current[nextIdx]?.focus();
      return;
    }
    triggerHaptic(10);
    setCharAt(idx, cleaned);
    if (idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  }

  function handleKeyDown(idx: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      if (chars[idx]) {
        e.preventDefault();
        setCharAt(idx, '');
      } else if (idx > 0) {
        e.preventDefault();
        setCharAt(idx - 1, '');
        inputRefs.current[idx - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      inputRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 5) {
      e.preventDefault();
      inputRefs.current[idx + 1]?.focus();
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData('text')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    if (!pasted) return;
    triggerHaptic(10);
    onChange(pasted);
    const focusIdx = Math.min(5, pasted.length);
    inputRefs.current[focusIdx]?.focus();
  }

  return (
    <div role="group" aria-label={label} className="grid grid-cols-6 gap-2">
      {chars.map((char, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          autoFocus={idx === 0}
          maxLength={6}
          disabled={disabled}
          value={char}
          onChange={(e) => handleChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          aria-label={`Caractère ${idx + 1} sur 6`}
          className={`h-14 w-full rounded-[16px] border text-center font-mono text-2xl font-bold uppercase transition-colors outline-none bg-[var(--ios-bg)] text-[var(--ios-label)] ${
            char
              ? 'border-[var(--ios-accent)] ring-2 ring-[var(--ios-accent)]/20'
              : 'border-[var(--ios-separator)] focus:border-[var(--ios-accent)] focus:ring-2 focus:ring-[var(--ios-accent)]/20'
          }`}
        />
      ))}
    </div>
  );
}
