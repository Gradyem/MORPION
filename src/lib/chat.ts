import type { MessageKind } from '../types/game';

export const ALLOWED_REACTIONS = ['👏', '😂', '🔥', '😮', '👍'] as const;
export type AllowedReaction = (typeof ALLOWED_REACTIONS)[number];

export interface ChatValidationResult {
  valid: boolean;
  text: string;
  error?: string;
}

/**
 * Valide un message ou une réaction du chat court :
 * - Réaction : un emoji parmi 👏 😂 🔥 😮 👍
 * - Texte : 1 à 140 caractères, sans lien ("http", "www.", ".com")
 */
export function validateChatMessage(
  kind: MessageKind,
  rawText: string
): ChatValidationResult {
  if (kind === 'reaction') {
    const clean = rawText.trim();
    if (!(ALLOWED_REACTIONS as readonly string[]).includes(clean)) {
      return {
        valid: false,
        text: clean,
        error: 'Réaction non autorisée.',
      };
    }
    return { valid: true, text: clean };
  }

  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      text: trimmed,
      error: 'Le message ne peut pas être vide.',
    };
  }
  if (trimmed.length > 140) {
    return {
      valid: false,
      text: trimmed,
      error: 'Le message ne doit pas dépasser 140 caractères.',
    };
  }

  const lowered = trimmed.toLowerCase();
  if (
    lowered.includes('http') ||
    lowered.includes('www.') ||
    lowered.includes('.com')
  ) {
    return {
      valid: false,
      text: trimmed,
      error: 'Les liens ne sont pas autorisés dans le chat.',
    };
  }

  return { valid: true, text: trimmed };
}
