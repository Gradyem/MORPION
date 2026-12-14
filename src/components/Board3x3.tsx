import { motion } from 'motion/react';
import { triggerHaptic } from '../lib/haptics';
import type { CellValue, GameWinner } from '../types/game';

interface Board3x3Props {
  board: readonly CellValue[];
  onCellClick: (index: number) => void;
  disabled?: boolean;
  winningLine?: readonly number[];
  winner?: GameWinner;
  highlightCell?: number | null;
}

function SymbolX({ isWinning }: { isWinning: boolean }) {
  return (
    <motion.svg
      viewBox="0 0 64 64"
      className="w-11 h-11 sm:w-14 sm:h-14 text-[var(--ios-accent)]"
      fill="none"
      aria-hidden="true"
      animate={isWinning ? { scale: [1, 1.1, 1] } : undefined}
      transition={isWinning ? { type: 'spring', stiffness: 360, damping: 22 } : undefined}
    >
      <motion.path
        d="M16 16 L48 48"
        stroke="currentColor"
        strokeWidth="7.5"
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      />
      <motion.path
        d="M48 16 L16 48"
        stroke="currentColor"
        strokeWidth="7.5"
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.22, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
      />
    </motion.svg>
  );
}

function SymbolO({ isWinning }: { isWinning: boolean }) {
  return (
    <motion.svg
      viewBox="0 0 64 64"
      className="w-11 h-11 sm:w-14 sm:h-14 text-[var(--ios-danger)]"
      fill="none"
      aria-hidden="true"
      animate={isWinning ? { scale: [1, 1.1, 1] } : undefined}
      transition={isWinning ? { type: 'spring', stiffness: 360, damping: 22 } : undefined}
    >
      <motion.circle
        cx="32"
        cy="32"
        r="17"
        stroke="currentColor"
        strokeWidth="7.5"
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
      />
    </motion.svg>
  );
}

export function Board3x3({
  board,
  onCellClick,
  disabled = false,
  winningLine = [],
  winner = '',
  highlightCell = null,
}: Board3x3Props) {
  return (
    <div
      role="grid"
      aria-label="Plateau de morpion 3 par 3"
      className="w-full max-w-[340px] sm:max-w-[380px] mx-auto bg-[var(--ios-card)] p-3 rounded-[24px] border border-[var(--ios-separator)] shadow-[var(--ios-shadow)]"
    >
      <div className="grid grid-cols-3 gap-2.5">
        {board.map((cell, index) => {
          const isOccupied = cell !== '';
          const isWinningCell = winningLine.includes(index);
          const isHighlighted = highlightCell === index;
          const isInteractive = !disabled && !isOccupied;
          const row = Math.floor(index / 3) + 1;
          const col = (index % 3) + 1;

          let cellBg = 'bg-[var(--ios-bg)]';
          let cellBorder = 'border-[var(--ios-separator)]';

          if (isWinningCell) {
            if (winner === 'X') {
              cellBg = 'bg-[#007AFF]/12 dark:bg-[#0A84FF]/20';
              cellBorder = 'border-[var(--ios-accent)] ring-2 ring-[var(--ios-accent)]/30';
            } else if (winner === 'O') {
              cellBg = 'bg-[#FF3B30]/12 dark:bg-[#FF3B30]/20';
              cellBorder = 'border-[var(--ios-danger)] ring-2 ring-[var(--ios-danger)]/30';
            }
          } else if (isHighlighted) {
            cellBg = 'bg-[#FF9500]/12';
            cellBorder = 'border-[#FF9500] ring-2 ring-[#FF9500]/30';
          } else if (winner !== '' && !isWinningCell) {
            cellBg = 'bg-[var(--ios-bg)]/60 opacity-75';
          }

          return (
            <button
              key={index}
              type="button"
              disabled={!isInteractive}
              onClick={() => {
                if (!isInteractive) return;
                triggerHaptic(10);
                onCellClick(index);
              }}
              aria-label={`Case ${index + 1}, ligne ${row}, colonne ${col}, ${
                cell === '' ? 'case vide' : `occupée par ${cell}`
              }`}
              className={`aspect-square min-h-[88px] w-full rounded-[18px] border flex items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ios-accent)] ${cellBg} ${cellBorder} ${
                isInteractive
                  ? 'cursor-pointer hover:brightness-95 dark:hover:brightness-110 active:scale-[0.95]'
                  : 'cursor-default'
              }`}
            >
              {cell === 'X' && <SymbolX isWinning={isWinningCell} />}
              {cell === 'O' && <SymbolO isWinning={isWinningCell} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
