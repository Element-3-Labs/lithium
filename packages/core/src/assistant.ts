import type { ApiClient, Schemas } from '@lithium/api-client'
import { unwrap } from './api'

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
  apply: 'Apply',
}

export const actionLabel = (action: AssistantAction) => action.label.trim() || ACTION_LABELS[action.kind]

/** A change an admin's assistant prepared: a card with Apply and Cancel, not a button. */
export const isChange = (action: AssistantAction) => action.kind === 'apply'

const VERBS: Record<string, string> = { POST: 'Do', PUT: 'Set', PATCH: 'Change', DELETE: 'Delete' }

/** What a prepared change sends, as lines to read: what it does to which API path, then each field it sets. */
export function changeDetails(action: AssistantAction): string[] {
  const method = (action.method ?? '').toUpperCase()
  const lines = [`${VERBS[method] ?? method} ${action.path ?? ''}`.trim()]
  const shown = (value: unknown) => (value === null ? 'none' : typeof value === 'object' ? JSON.stringify(value) : String(value))
  const walk = (value: unknown, key: string) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of Object.entries(value)) walk(v, key ? `${key}.${k}` : k)
    } else {
      lines.push(`${key}: ${Array.isArray(value) ? value.map(shown).join(', ') : shown(value)}`)
    }
  }
  if (action.body && typeof action.body === 'object') walk(action.body, '')
  return lines
}

/** Makes a prepared change, once the admin pressed Apply: the server checks it again. */
export async function applyChange(api: ApiClient, action: AssistantAction): Promise<string> {
  const done = await unwrap(api.POST('/api/v1/assistant/apply', { body: { method: action.method ?? '', path: action.path ?? '', body: action.body ?? null } }))
  return done.result
}

/** The permission to send questions to a model's service: one per person and model (its name too: renamed, it may be another service). */
export const aiConsentKey = (server: string, uid: string, model: { id: number; name: string }) => `${server}/${uid}/${model.id}/${model.name}`

/** What is asked before anything goes to a model's service, and said again in Settings. */
export const AI_CONSENT = {
  title: (model: string) => `Send your questions to ${model}?`,
  body: 'To answer, your server sends this AI model your questions, what you’re looking at or playing, the titles it looks up in your libraries, and, for recaps and picks for the household, what you and your profiles watched or played. If the model belongs to an outside service, that service receives them under its own privacy policy.',
  withdraw: 'You can change your mind in Settings → AI assistant.',
}
