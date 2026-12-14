import { useState } from 'react';
import { CheckCircle2, Flag } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { triggerHaptic } from '../lib/haptics';
import { submitAbuseReport } from '../services/firestoreService';
import type { ReportReason } from '../types/game';

interface ReportSheetProps {
  open: boolean;
  onClose: () => void;
  reporterUid: string;
  reportedUid: string;
  reportedName: string;
  gameId: string;
  messageId: string;
}

const REPORT_OPTIONS: { reason: ReportReason; label: string }[] = [
  { reason: 'harcelement', label: 'Harcèlement' },
  { reason: 'spam', label: 'Spam' },
  { reason: 'arnaque', label: 'Arnaque' },
  { reason: 'autre', label: 'Autre' },
];

export function ReportSheet({
  open,
  onClose,
  reporterUid,
  reportedUid,
  reportedName,
  gameId,
  messageId,
}: ReportSheetProps) {
  const [submittingReason, setSubmittingReason] = useState<ReportReason | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSelectReason(reason: ReportReason) {
    if (submittingReason || !reportedUid) return;
    triggerHaptic(10);
    setErrorMsg(null);
    setSubmittingReason(reason);
    try {
      await submitAbuseReport({
        reporterUid,
        reportedUid,
        gameId,
        messageId,
        reason,
      });
      setSubmitted(true);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSubmittingReason(null);
    }
  }

  function handleClose() {
    setSubmitted(false);
    setErrorMsg(null);
    onClose();
  }

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title={`Signaler ${reportedName || 'ce joueur'}`}
      subtitle="Choisissez un motif."
      maxWidthClass="sm:max-w-sm"
    >
      {submitted ? (
        <div className="py-3 text-center space-y-4">
          <CheckCircle2 className="w-10 h-10 text-[var(--ios-success)] mx-auto" />
          <p className="text-sm font-semibold">
            Signalement envoyé.
          </p>
          <button
            type="button"
            onClick={handleClose}
            className="w-full min-h-[48px] px-4 rounded-[14px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
          >
            Fermer
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {REPORT_OPTIONS.map((opt) => (
            <button
              key={opt.reason}
              type="button"
              disabled={Boolean(submittingReason)}
              onClick={() => void handleSelectReason(opt.reason)}
              className="ios-card-secondary min-h-[52px] px-4 py-3 hover:opacity-85 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submittingReason === opt.reason ? (
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-[var(--ios-danger)] animate-pulse"
                />
              ) : (
                <Flag className="w-4 h-4 text-[var(--ios-danger)]" />
              )}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="mt-3 text-xs text-[var(--ios-danger)] font-semibold text-center">
          {errorMsg}
        </p>
      )}
    </BottomSheet>
  );
}
