import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Phone, Trash2 } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { getDialCodeForCountry, validateWhatsAppNumber } from '../lib/countries';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { triggerHaptic } from '../lib/haptics';
import {
  removeMyWhatsAppContact,
  shareMyWhatsAppContact,
} from '../services/firestoreService';
import type { GameContact } from '../types/game';

interface WhatsAppShareSheetProps {
  open: boolean;
  onClose: () => void;
  gameCode: string;
  currentUid: string;
  userCountry: string;
  opponentName: string;
  myContact: GameContact | null;
  opponentContact: GameContact | null;
}

export function WhatsAppShareSheet({
  open,
  onClose,
  gameCode,
  currentUid,
  userCountry,
  opponentName,
  myContact,
  opponentContact,
}: WhatsAppShareSheetProps) {
  const [phoneInput, setPhoneInput] = useState(
    () => myContact?.whatsapp || getDialCodeForCountry(userCountry)
  );
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPhoneInput(myContact?.whatsapp || getDialCodeForCountry(userCountry));
      setErrorMsg(null);
    }
  }, [open, myContact, userCountry]);

  async function handleShare(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const check = validateWhatsAppNumber(phoneInput);
    if (!check.valid) {
      setErrorMsg(check.error || 'Numéro invalide.');
      return;
    }

    triggerHaptic(10);
    setErrorMsg(null);
    setBusy(true);
    try {
      await shareMyWhatsAppContact({
        gameCode,
        uid: currentUid,
        rawWhatsapp: check.formatted,
      });
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (busy) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setBusy(true);
    try {
      await removeMyWhatsAppContact(gameCode, currentUid);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyOpponent(number: string) {
    try {
      await navigator.clipboard.writeText(number);
      triggerHaptic(10);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  const displayOpponent = opponentName || 'votre adversaire';
  const bothShared = Boolean(myContact && opponentContact);
  const waDigits = opponentContact ? opponentContact.whatsapp.replace(/^\+/, '') : '';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="WhatsApp"
      subtitle={`Visible uniquement par ${displayOpponent} en cas d’accord mutuel.`}
    >
      <div className="space-y-4">
        {bothShared && opponentContact && (
          <div className="rounded-[18px] bg-[var(--ios-success)]/12 border border-[var(--ios-success)]/25 p-4 space-y-3">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-[var(--ios-success)]">
                Contact de {displayOpponent}
              </p>
              <p className="font-mono text-base font-bold select-all">
                {opponentContact.whatsapp}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`https://wa.me/${waDigits}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-3 rounded-[12px] bg-[var(--ios-success)] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Ouvrir</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyOpponent(opponentContact.whatsapp)}
                className="min-h-[44px] px-3 rounded-[12px] bg-[var(--ios-card)] border border-[var(--ios-separator)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--ios-success)]" />
                    <span>Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copier</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {myContact ? (
          <div className="space-y-3">
            <div className="ios-card-secondary p-4 space-y-1">
              <p className="text-xs font-medium text-[var(--ios-label-secondary)]">
                Votre numéro partagé
              </p>
              <p className="font-mono text-sm font-bold">{myContact.whatsapp}</p>
              {!opponentContact && (
                <p className="text-xs text-[var(--ios-label-secondary)] pt-1">
                  En attente que {displayOpponent} partage aussi le sien.
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRemove()}
              className="w-full min-h-[48px] px-4 rounded-[14px] bg-[var(--ios-danger)]/12 text-[var(--ios-danger)] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              <span>Retirer mon contact</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleShare} className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="whatsapp-input"
                className="block text-xs font-semibold text-[var(--ios-label-secondary)]"
              >
                Numéro WhatsApp (format international)
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[var(--ios-label-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="whatsapp-input"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setPhoneInput(e.target.value);
                  }}
                  placeholder="+33612345678"
                  className="w-full h-12 pl-10 pr-4 rounded-[14px] border border-[var(--ios-separator)] bg-[var(--ios-bg)] focus:border-[var(--ios-accent)] outline-none font-mono text-sm text-[var(--ios-label)]"
                />
              </div>
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-[var(--ios-danger)] font-semibold">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] px-5 rounded-[16px] bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Partager mon WhatsApp</span>
            </button>
          </form>
        )}
      </div>
    </BottomSheet>
  );
}
