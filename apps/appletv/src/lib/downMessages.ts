import { storage } from './storage'
import { createStore } from './store'

/**
 * Each server's message for when it doesn't answer (web lib/reachability.ts `messages`), kept on
 * this TV since the server can't send it then: read from `/me` while it answers.
 */
export const downMessages = createStore<Record<string, string>>({})

const KEY = 'downMessages'
let loading: Promise<void> | null = null

/** Reads the kept messages (once). */
export const loadDownMessages = () =>
  (loading ??= storage.get(KEY).then(
    (raw) => {
      try {
        downMessages.set(JSON.parse(raw ?? '{}') as Record<string, string>)
      } catch {
        // Unreadable: the messages start again.
      }
    },
    () => {},
  ))

/** Remembers server `key`'s latest message (null or empty: none). */
export async function setDownMessage(key: string, message: string | null | undefined) {
  await loadDownMessages()
  const current = downMessages.get()
  if ((current[key] ?? '') === (message ?? '')) return
  const { [key]: _old, ...rest } = current
  const next = message ? { ...rest, [key]: message } : rest
  downMessages.set(next)
  void storage.set(KEY, JSON.stringify(next)).catch(() => {})
}
