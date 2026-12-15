import type { Schemas } from '@lithium/api-client'

export type AssistantAnswer = Schemas['AssistantAnswer']
export type AssistantAction = Schemas['AssistantAction']

/** One question to the assistant and what came back (an answer, or why there's none). */
export type Exchange = { question: string; answer?: AssistantAnswer; error?: string }

/** The conversation as the server takes it: each question and answer in turn, the new question last. */
export function messagesOf(exchanges: Exchange[], question: string): Schemas['AssistantMessage'][] {
  return [
    ...exchanges.flatMap((e): Schemas['AssistantMessage'][] => [
      { role: 'user', text: e.question },
      ...(e.answer ? [{ role: 'assistant' as const, text: e.answer.reply }] : []),
    ]),
    { role: 'user', text: question },
  ]
}

/** How long away from a show before Resume offers "Previously on…". */
export const RECAP_AFTER_DAYS = 14

/** Whether a show last played at `lastPlayedAt` (ISO) has been left long enough for a recap. */
export function needsRecap(lastPlayedAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastPlayedAt) return false
  const at = Date.parse(lastPlayedAt)
  return Number.isFinite(at) && now - at >= RECAP_AFTER_DAYS * 86_400_000
}

/** A button's words when the model gave none. */
export const ACTION_LABELS: Record<AssistantAction['kind'], string> = {
  play: 'Play',
  shuffle: 'Shuffle',
  queue: 'Add to queue',
  radio: 'Start radio',
  save_playlist: 'Save as playlist',
  request: 'Request',
  follow: 'Add to wanted',
  rematch: 'Fix the match',
  open: 'Open',
}

export const actionLabel = (action: AssistantAction) => action.label.trim() || ACTION_LABELS[action.kind]
