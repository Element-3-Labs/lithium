import { storage } from './storage'
import { createStore } from './store'

/**
 * The person's crossfade (web lib/crossfade.ts): seconds the end of a song overlaps the next (0:
 * none), whether an album's songs stay gapless, and seconds a video's sound overlaps the next (its
 * picture switches at its end: `videoFade.tsx`). Kept here and synced as theirs
 * (`setting:crossfade`); the TV's own player crossfades videos, not songs (their other devices do).
 */
export type Crossfade = { seconds: number; albums: boolean; videos: number }

const KEY = 'crossfade'
const DEFAULTS: Crossfade = { seconds: 0, albums: true, videos: 0 }

/** A saved or synced value, with defaults for what's missing or wrong. */
export function parseCrossfade(value: unknown): Crossfade {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<Crossfade>
  const within = (value: unknown, fallback: number) => (typeof value === 'number' && value >= 0 ? Math.min(12, Math.round(value)) : fallback)
  return { seconds: within(saved.seconds, DEFAULTS.seconds), albums: typeof saved.albums === 'boolean' ? saved.albums : DEFAULTS.albums, videos: within(saved.videos, DEFAULTS.videos) }
}

export const crossfade = createStore<Crossfade>(DEFAULTS)

/** A crossfade's length, as its pickers say it. */
export const secondsText = (seconds: number) => (seconds ? `${seconds} ${seconds === 1 ? 'second' : 'seconds'}` : 'Off')
/** The lengths a crossfade picker offers: Off, then 1 to 12 seconds. */
export const CROSSFADE_LENGTHS = Array.from({ length: 13 }, (_, seconds) => ({ value: String(seconds), label: secondsText(seconds) }))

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
