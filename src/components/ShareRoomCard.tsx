import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, MessageCircle, Share2 } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { triggerHaptic } from '../lib/haptics';

interface ShareRoomCardProps {
  code: string;
}

export function ShareRoomCard({ code }: ShareRoomCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?code=${code}`
      : `/?code=${code}`;

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `Rejoins ma partie de Morpion avec le code ${code} : ${shareUrl}`
  )}`;

  useEffect(() => {
    if (!sheetOpen || !canvasRef.current) return;
    void QRCode.toCanvas(canvasRef.current, shareUrl, {
      width: 176,
      margin: 1,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });
  }, [sheetOpen, shareUrl]);

  async function handleCopy() {
    triggerHaptic(10);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <>
      <div className="ios-card p-5 text-center space-y-3.5">
        <div className="py-2.5 px-4 rounded-[16px] bg-[var(--ios-bg)] border border-[var(--ios-separator)] font-mono text-3xl font-bold tracking-[0.22em] text-[var(--ios-label)] tabular-nums select-all">
          {code}
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            setSheetOpen(true);
          }}
          aria-label="Partager le code et le lien d'invitation"
          className="w-full min-h-[48px] px-4 py-2.5 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
        >
          <Share2 className="w-4 h-4" />
          <span>Partager</span>
        </button>
      </div>

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Inviter"
        subtitle={`Salle ${code}`}
      >
        <div className="space-y-4 text-center pt-1">
          <div className="py-3 px-4 rounded-[16px] bg-[var(--ios-bg)] border border-[var(--ios-separator)] font-mono text-4xl font-bold tracking-[0.24em] tabular-nums select-all">
            {code}
          </div>

          <div className="flex justify-center">
            <div className="p-2.5 rounded-[18px] bg-white border border-[var(--ios-separator)] inline-block">
              <canvas
                ref={canvasRef}
                aria-label={`QR code d'invitation pour la salle ${code}`}
                className="block"
              />
            </div>
          </div>

          <div className="rounded-[14px] bg-[var(--ios-bg)] border border-[var(--ios-separator)] px-3 py-2 text-xs font-mono text-[var(--ios-label-secondary)] truncate select-all">
            {shareUrl}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              aria-label="Copier le lien"
              className="min-h-[48px] px-4 py-2.5 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Copié</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copier</span>
                </>
              )}
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => triggerHaptic(10)}
              aria-label="Partager sur WhatsApp"
              className="min-h-[48px] px-4 py-2.5 rounded-[16px] bg-[var(--ios-success)] text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
