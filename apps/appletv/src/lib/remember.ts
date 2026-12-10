import { storage } from './storage'
import { createStore } from './store'

/**
 * What this TV keeps across restarts (web lib/remember.ts), of what it can: the play queue, and
 * where its song was. The TV opens on Home, keeps no scroll for Back and opens no queue panel by itself.
 */
export type Remember = { queue: boolean; position: boolean }

const KEY = 'remember'
const DEFAULTS: Remember = { queue: true, position: true }

export function parseRemember(raw: string | null): Remember {
  try {
    const value = JSON.parse(raw ?? '{}') as Record<string, unknown>
    if (!value || typeof value !== 'object') return DEFAULTS
    return { queue: typeof value.queue === 'boolean' ? value.queue : true, position: typeof value.position === 'boolean' ? value.position : true }
  } catch {
    return DEFAULTS
  }
}

export const remember = createStore<Remember>(DEFAULTS)

let loading: Promise<void> | null = null
/** Reads this TV's choice (once; the queue waits for it before restoring). */
export const loadRemember = () => (loading ??= storage.get(KEY).then((raw) => remember.set(parseRemember(raw)), () => {}))

export function setRemember(change: Partial<Remember>) {
  remember.set((r) => ({ ...r, ...change }))
  void storage.set(KEY, JSON.stringify(remember.get())).catch(() => {})
}
