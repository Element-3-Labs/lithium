import { createStore } from '@/lib/store'

/**
 * The crossfades: seconds the end of a song overlaps the next (0: none), whether an album's songs
 * stay gapless, and seconds a video's sound overlaps the next video's (its picture switches at its end).
 */
export type Crossfade = { seconds: number; albums: boolean; videos: number }

const KEY = 'lithium-crossfade'
const DEFAULTS: Crossfade = { seconds: 0, albums: true, videos: 0 }

export function parseCrossfade(raw: string | null): Crossfade {
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<Crossfade>) : {}
    const within = (value: unknown, fallback: number) => (typeof value === 'number' && value >= 0 ? Math.min(12, Math.round(value)) : fallback)
    return { seconds: within(saved.seconds, DEFAULTS.seconds), albums: typeof saved.albums === 'boolean' ? saved.albums : DEFAULTS.albums, videos: within(saved.videos, DEFAULTS.videos) }
  } catch {
    return DEFAULTS
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export const crossfade = createStore<Crossfade>(parseCrossfade(read()))

export function setCrossfade(change: Partial<Crossfade>) {
  crossfade.set((c) => ({ ...c, ...change }))
  try {
    localStorage.setItem(KEY, JSON.stringify(crossfade.get()))
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

type Song = { albumId?: number | null; length?: number | null }

/**
 * Seconds the end of `current` overlaps `next`: none without a next song, when the same song plays
 * again, or between songs of one album when albums stay gapless; never more than half of either.
 */
export function crossfadeFor(current: Song, next: Song | undefined, settings: Crossfade, again = false): number {
  if (!next || again || settings.seconds <= 0) return 0
  if (settings.albums && current.albumId != null && current.albumId === next.albumId) return 0
  const half = (song: Song) => (song.length && song.length > 0 ? song.length / 2 : Infinity)
  return Math.max(0, Math.min(settings.seconds, half(current), half(next)))
}

type Video = { length?: number | null }

/** Seconds the end of video `current` overlaps `next` (sound only): none without a next one or when it plays again; never more than half of either. */
export function videoCrossfadeFor(current: Video, next: Video | undefined, settings: Crossfade, again = false): number {
  if (!next || again || settings.videos <= 0) return 0
  const half = (video: Video) => (video.length && video.length > 0 ? video.length / 2 : Infinity)
  return Math.max(0, Math.min(settings.videos, half(current), half(next)))
}

/** Equal-power volume of a song fading in (0 → 1) at `progress` (0–1); the one fading out is `fadeGain(1 - progress)`. */
export const fadeGain = (progress: number) => Math.sin((Math.min(1, Math.max(0, progress)) * Math.PI) / 2)
