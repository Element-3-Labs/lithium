import { appleMobile } from '@/lib/capabilities'
import { justWoke, watchWake } from '@/lib/wake'

/**
 * One thing plays at a time: whenever a song or a video starts, every other one pauses. The only
 * overlap is a crossfade's: the song fading out (marked by the fader) keeps playing alongside the
 * one song that takes over from it, and pauses as soon as anything else starts.
 */

type Media = Pick<HTMLMediaElement, 'paused' | 'pause' | 'dataset'>

/** A fading song and the song it hands over to: the first one to start after its fade began. */
const handedTo = new WeakMap<object, object>()

/** The elements to pause when `started` starts: every other one playing, but a fade handing over to it. */
export function othersToPause<T extends Media>(started: T, all: Iterable<T>, ignore: (m: T) => boolean = () => false): T[] {
  const out: T[] = []
  for (const media of all) {
    if (media === started || media.paused || ignore(media)) continue
    if (media.dataset.fading) {
      const to = handedTo.get(media)
      if (!to) handedTo.set(media, started)
      if (!to || to === started) continue
    }
    out.push(media)
  }
  return out
}

/** Media elements that play without being in the page (songs kept in memory, see `audioPool`). */
const detached = new Set<HTMLMediaElement>()
/**
 * Songs kept ready that no player owns (see `nextUp`): only a player may start them. Anything else
 * starting one (the system's media keys or Now Playing, which pick the last element that played
 * when no handler answers) pauses it again at once.
 */
const held = new Set<HTMLMediaElement>()

/**
 * Keeps `media` from playing until `release`d to a player. Muted meanwhile on iPhone and iPad: the
 * lock screen and CarPlay take a song waiting with its sound for the one playing, and say it's paused.
 */
export function hold(media: HTMLMediaElement) {
  held.add(media)
  if (appleMobile) media.muted = true
  track(media)
}

export function release(media: HTMLMediaElement) {
  if (held.delete(media) && appleMobile) media.muted = false
}
/** Elements whose start doesn't count (the pool's silent unlocking plays). */
let isIgnored: (media: HTMLMediaElement) => boolean = () => false

export function ignoreWhen(test: (media: HTMLMediaElement) => boolean) {
  isIgnored = test
}

function started(media: HTMLMediaElement) {
  if (held.has(media)) return media.pause()
  if (isIgnored(media)) return
  // The computer just woke: nothing starts on its own (see `wake`).
  if (justWoke()) return media.pause()
  const all = new Set<HTMLMediaElement>([...detached, ...document.querySelectorAll<HTMLMediaElement>('audio, video')])
  for (const other of othersToPause(media, all, (m) => isIgnored(m) || held.has(m))) other.pause()
}

/** Every song and video in the page or out of it pauses: the computer woke from sleep. */
function pauseAll() {
  for (const media of [...detached, ...document.querySelectorAll<HTMLMediaElement>('audio, video')]) if (!media.paused) media.pause()
}

/** Whether any song or video plays now (in the page or not). */
export const somethingPlays = () => [...detached, ...document.querySelectorAll<HTMLMediaElement>('audio, video')].some((media) => !media.paused && !isIgnored(media))

/** Watches an element that may play outside the page. */
export function track(media: HTMLMediaElement) {
  if (detached.has(media)) return
  detached.add(media)
  media.addEventListener('play', () => started(media))
}

export function untrack(media: HTMLMediaElement) {
  detached.delete(media)
  held.delete(media)
}

// Elements in the page: their `play` events, seen on the way down (they don't bubble).
if (typeof document !== 'undefined') document.addEventListener('play', (event) => event.target instanceof HTMLMediaElement && !detached.has(event.target) && started(event.target), true)
if (typeof document !== 'undefined') watchWake(pauseAll)
