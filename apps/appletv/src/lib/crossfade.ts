import { storage } from './storage'
import { createStore } from './store'

/**
 * The person's crossfade (web lib/crossfade.ts): seconds the end of a song overlaps the next (0:
 * none), and whether an album's songs stay gapless. Kept here and synced as theirs
 * (`setting:crossfade`); the TV's own player doesn't crossfade, their other devices do.
 */
export type Crossfade = { seconds: number; albums: boolean }

const KEY = 'crossfade'
const DEFAULTS: Crossfade = { seconds: 0, albums: true }

/** A saved or synced value, with defaults for what's missing or wrong. */
export function parseCrossfade(value: unknown): Crossfade {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<Crossfade>
  const seconds = typeof saved.seconds === 'number' && saved.seconds >= 0 ? Math.min(12, Math.round(saved.seconds)) : DEFAULTS.seconds
  return { seconds, albums: typeof saved.albums === 'boolean' ? saved.albums : DEFAULTS.albums }
}

export const crossfade = createStore<Crossfade>(DEFAULTS)

/** Reads this TV's choice (once, at launch). */
export async function loadCrossfade() {
  const raw = await storage.get(KEY).catch(() => null)
  try {
    crossfade.set(parseCrossfade(raw ? JSON.parse(raw) : null))
  } catch {
    crossfade.set(DEFAULTS)
  }
}

export function setCrossfade(change: Partial<Crossfade>) {
  crossfade.set((c) => parseCrossfade({ ...c, ...change }))
  // Storage failing: the choice lasts until the app restarts.
  void storage.set(KEY, JSON.stringify(crossfade.get())).catch(() => {})
}
