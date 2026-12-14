import { useEffect, useRef, useState } from 'react';
import { Flag, MessageCircle, Send, ShieldAlert, UserX } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { ALLOWED_REACTIONS, validateChatMessage } from '../lib/chat';
import { getFriendlyErrorMessage } from '../lib/firebase';
import { triggerHaptic } from '../lib/haptics';
import { sendGameChatMessage } from '../services/firestoreService';
import type { ChatMessage, MessageKind } from '../types/game';

const CHAT_DISCLAIMER_KEY = 'morpion_chat_disclaimer_ack_v1';

function hasAcknowledgedDisclaimer(): boolean {
  try {
    return window.localStorage.getItem(CHAT_DISCLAIMER_KEY) === '1';
  } catch {
    return false;
  }
}

function saveDisclaimerAck(): void {
  try {
    window.localStorage.setItem(CHAT_DISCLAIMER_KEY, '1');
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

interface GameChatSheetProps {
  open: boolean;
  onClose: () => void;
  gameCode: string;
  currentUid: string;
  opponentUid: string;
  opponentName: string;
  messages: ChatMessage[];
  myMessageCount: number;
  blockedUids: Set<string>;
  onBlockOpponent: () => Promise<void>;
  onOpenReport: (messageId?: string) => void;
}

export function GameChatSheet({
  open,
  onClose,
  gameCode,
  currentUid,
  opponentUid,
  opponentName,
  messages,
  myMessageCount,
  blockedUids,
  onBlockOpponent,
  onOpenReport,
}: GameChatSheetProps) {
  const [disclaimerAck, setDisclaimerAck] = useState<boolean>(hasAcknowledgedDisclaimer);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blocking, setBlocking] = useState(false);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const visibleMessages = messages.filter((m) => !blockedUids.has(m.uid));
  const isOpponentBlocked = Boolean(opponentUid && blockedUids.has(opponentUid));

  useEffect(() => {
    if (open && listEndRef.current) {
      listEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, visibleMessages.length]);

  async function handleSend(kind: MessageKind, rawText: string) {
    if (sending) return;
    const validation = validateChatMessage(kind, rawText);
    if (!validation.valid) {
      setErrorMsg(validation.error || 'Message invalide.');
      return;
    }

    triggerHaptic(10);
    setErrorMsg(null);
    setSending(true);
    try {
      await sendGameChatMessage({
        gameCode,
        uid: currentUid,
        nextIndex: myMessageCount + 1,
        kind,
        rawText: validation.text,
      });
      if (kind === 'text') {
        setDraft('');
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setSending(false);
    }
  }

  async function handleBlockClick() {
    if (!opponentUid || blocking) return;
    setBlocking(true);
    setErrorMsg(null);
    try {
      await onBlockOpponent();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err));
    } finally {
      setBlocking(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={opponentName || 'Chat'}
      subtitle={`${myMessageCount}/100 messages`}
      headerAction={
        <div className="flex items-center gap-1">
          {opponentUid && !isOpponentBlocked && (
            <button
              type="button"
              disabled={blocking}
              onClick={() => void handleBlockClick()}
              aria-label="Bloquer ce joueur"
              title="Bloquer ce joueur"
              className="min-h-[44px] min-w-[44px] rounded-full text-[var(--ios-label-secondary)] hover:bg-[var(--ios-card-secondary)] flex items-center justify-center cursor-pointer"
            >
              <UserX className="w-4 h-4" />
            </button>
          )}
          {opponentUid && (
            <button
              type="button"
              onClick={() => onOpenReport('')}
              aria-label="Signaler ce joueur"
              title="Signaler ce joueur"
              className="min-h-[44px] min-w-[44px] rounded-full text-[var(--ios-danger)] hover:bg-[var(--ios-danger)]/10 flex items-center justify-center cursor-pointer"
            >
              <Flag className="w-4 h-4" />
            </button>
          )}
        </div>
      }
    >
      {!disclaimerAck ? (
        <div className="py-4 text-center space-y-4">
          <div className="w-12 h-12 rounded-[14px] bg-amber-500/12 text-amber-500 mx-auto flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <p className="text-sm font-medium text-[var(--ios-label)] leading-relaxed">
            Restez respectueux. Ne partagez ni mot de passe ni argent.
          </p>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              saveDisclaimerAck();
              setDisclaimerAck(true);
            }}
            className="w-full min-h-[48px] px-5 rounded-[16px] bg-[var(--ios-accent)] text-white font-semibold text-sm cursor-pointer"
          >
            Compris
          </button>
        </div>
      ) : (
        <div className="flex flex-col space-y-3">
          <div className="max-h-[42dvh] min-h-[180px] overflow-y-auto space-y-2.5 pr-1">
            {isOpponentBlocked && (
              <p className="text-xs text-center text-[var(--ios-label-secondary)] bg-[var(--ios-bg)] rounded-xl px-3 py-2">
                Vous avez bloqué {opponentName}. Ses messages sont masqués.
              </p>
            )}

            {visibleMessages.length === 0 ? (
              <div className="min-h-[160px] flex flex-col items-center justify-center text-center gap-3 py-4">
                <div className="w-11 h-11 rounded-[14px] bg-[var(--ios-bg)] text-[var(--ios-label-secondary)] flex items-center justify-center">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <p className="text-sm text-[var(--ios-label-secondary)]">
                  Aucun message pour le moment.
                </p>
                <button
                  type="button"
                  disabled={sending || myMessageCount >= 100}
                  onClick={() => void handleSend('reaction', '👏')}
                  className="min-h-[44px] px-4 rounded-full bg-[var(--ios-bg)] text-sm font-semibold cursor-pointer"
                >
                  Envoyer 👏
                </button>
              </div>
            ) : (
              visibleMessages.map((msg, idx) => {
                const isMine = msg.uid === currentUid;
                const isReaction = msg.kind === 'reaction';
                return (
                  <div
                    key={msg.id || `${msg.uid}-${idx}`}
                    className={`flex items-end gap-1.5 ${
                      isMine ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <div
                      className={`max-w-[78%] rounded-[18px] px-3.5 py-2 ${
                        isReaction
                          ? 'text-2xl bg-[var(--ios-bg)]'
                          : isMine
                          ? 'bg-[var(--ios-accent)] text-white text-sm'
                          : 'bg-[var(--ios-bg)] text-[var(--ios-label)] text-sm'
                      }`}
                    >
                      <span className="break-words">{msg.text}</span>
                    </div>
                    {!isMine && msg.id && (
                      <button
                        type="button"
                        onClick={() => onOpenReport(msg.id)}
                        aria-label="Signaler ce message"
                        className="min-h-[36px] min-w-[36px] rounded-full text-[var(--ios-label-secondary)] hover:text-[var(--ios-danger)] flex items-center justify-center cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          <div className="pt-2 border-t border-[var(--ios-separator)] flex items-center justify-between gap-1.5">
            {ALLOWED_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                disabled={sending || myMessageCount >= 100}
                onClick={() => void handleSend('reaction', emoji)}
                aria-label={`Réagir ${emoji}`}
                className="flex-1 min-h-[44px] rounded-[12px] bg-[var(--ios-bg)] hover:bg-[var(--ios-card-secondary)] text-xl flex items-center justify-center active:scale-95 transition-transform cursor-pointer disabled:opacity-45"
              >
                {emoji}
              </button>
            ))}
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs text-[var(--ios-danger)] font-semibold">
              {errorMsg}
            </p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend('text', draft);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <input
                type="text"
                maxLength={140}
                value={draft}
                onChange={(e) => {
                  setErrorMsg(null);
                  setDraft(e.target.value);
                }}
                placeholder="Message…"
                disabled={myMessageCount >= 100}
                className="w-full h-11 pl-3.5 pr-14 rounded-full border border-[var(--ios-separator)] bg-[var(--ios-bg)] focus:border-[var(--ios-accent)] outline-none text-sm text-[var(--ios-label)]"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono tabular-nums text-[var(--ios-label-secondary)] pointer-events-none">
                {draft.trim().length}/140
              </span>
            </div>
            <button
              type="submit"
              disabled={sending || draft.trim().length === 0 || myMessageCount >= 100}
              aria-label="Envoyer"
              className="min-h-[44px] min-w-[44px] rounded-full bg-[var(--ios-accent)] hover:opacity-95 disabled:opacity-45 text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </BottomSheet>
  );
}
