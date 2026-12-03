import { useEffect } from 'react'
import { sizedSrc, useImageSrc } from './image'
import { notify } from './notifications'
import { createStore } from './store'

/** Media Session artwork width (px): what Now Playing and lock screens show at most. */
const ARTWORK = 480

/** What plays here, as the system's media controls show and drive it. */
export type NowPlaying = {
  title: string
  /** "Artist · Album", or a show and episode. */
  subtitle?: string | null
  /** Server artwork (resolved like any image) and its server. */
  poster?: string | null
  server?: string
  paused: boolean
  position: number
  duration: number
  toggle: () => void
  seek: (seconds: number) => void
  next?: () => void
  previous?: () => void
  stop?: () => void
}

const KEY = 'lithium-media-keys'
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

/** This device's choice: media keys and system controls drive Lithium (on unless turned off). */
export const mediaKeys = createStore(read())
export function setMediaKeys(on: boolean) {
  mediaKeys.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

type Handlers = Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>>

/** The handlers a playing item gets; `null` greys a control (no next track at the queue's end). */
export function actionHandlers(now: NowPlaying): Handlers {
  return {
    play: () => now.paused && now.toggle(),
    pause: () => !now.paused && now.toggle(),
    seekto: (details) => details.seekTime != null && now.seek(details.seekTime),
    seekbackward: (details) => now.seek(Math.max(0, now.position - (details.seekOffset ?? 10))),
    seekforward: (details) => now.seek(now.position + (details.seekOffset ?? 10)),
    nexttrack: now.next ? () => now.next!() : null,
    previoustrack: now.previous ? () => now.previous!() : null,
    stop: now.stop ? () => now.stop!() : null,
  }
}

/** The system time bar's state, or `null` when the length isn't known (a live conversion's start). */
export function positionState(position: number, duration: number): MediaPositionState | null {
  if (!(duration > 0) || !Number.isFinite(duration)) return null
  return { duration, position: Math.min(Math.max(0, position), duration), playbackRate: 1 }
}

const ACTIONS: MediaSessionAction[] = ['play', 'pause', 'seekto', 'seekbackward', 'seekforward', 'nexttrack', 'previoustrack', 'stop']

/** Which player last set the handlers: a player going away clears them only if still its own. */
let owner = 0
/** Between two songs (one player gone, the next loading), how long the keys stay with Lithium. */
const BETWEEN_MS = 10_000

/** Sets (or, with `null`, clears) the system media session's handlers and state. */
export function applyMediaSession(session: MediaSession, now: NowPlaying | null) {
  owner++
  setHandlers(session, now ? actionHandlers(now) : {})
  session.playbackState = now ? (now.paused ? 'paused' : 'playing') : 'none'
  const state = now && positionState(now.position, now.duration)
  try {
    session.setPositionState(state ?? undefined)
  } catch {
    // Older engines without position state.
  }
}

function setHandlers(session: MediaSession, handlers: Handlers) {
  for (const action of ACTIONS) {
    try {
      session.setActionHandler(action, handlers[action] ?? null)
    } catch {
      // An action this browser doesn't know.
    }
  }
}

/**
 * A player went away: its keys do nothing until the next player sets its own, rather than none.
 * Without a handler, the system's engine acts by itself on the last element that played (in the
 * desktop app, a song just left and kept paused in memory), which then plays with no player.
 * Given back to the system once no player took over.
 */
export function leaveMediaSession(session: MediaSession) {
  const mine = ++owner
  const nothing = () => {}
  setHandlers(session, Object.fromEntries(ACTIONS.map((a) => [a, nothing])))
  setTimeout(() => mine === owner && applyMediaSession(session, null), BETWEEN_MS)
}

/**
 * While `now` plays, the keyboard's media keys, headphones and the system's controls (Now
 * Playing, the lock screen) play, pause, skip and seek it, unless this device turned them off.
 */
export function useMediaSession(now: NowPlaying | null) {
  const on = mediaKeys.use()
  const active = on && !!now && typeof navigator !== 'undefined' && 'mediaSession' in navigator
  // One rendition, big enough for Now Playing and the lock screen.
  const artwork = useImageSrc(active ? sizedSrc(now!.poster, ARTWORK, 1) : null, now?.server)
  const title = now?.title
  const subtitle = now?.subtitle
  // A system notification when something new starts (whatever the media keys setting).
  const poster = now?.poster
  useEffect(() => {
    if (title) notifyPlaying(title, subtitle, poster)
  }, [title, subtitle])
  useEffect(() => {
    if (!active) return
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: subtitle ?? '', artwork: artwork ? [{ src: artwork, sizes: `${ARTWORK}x${ARTWORK}` }] : [] })
    return () => void (navigator.mediaSession.metadata = null)
  }, [active, title, subtitle, artwork])
  // Re-applied as it plays (whole seconds), so handlers and the time bar follow.
  const second = Math.floor(now?.position ?? 0)
  useEffect(() => {
    if (active) applyMediaSession(navigator.mediaSession, now)
  }, [active, now?.paused, second, now?.duration, !!now?.next, !!now?.previous])
  // Cleared once nothing plays here, or this device turned the keys off: they go back to other apps.
  useEffect(() => {
    if (!active) return
    // Turned off: the keys go back to other apps at once; else held until the next player.
    return () => (mediaKeys.get() ? leaveMediaSession(navigator.mediaSession) : applyMediaSession(navigator.mediaSession, null))
  }, [active])
}

/** The last title reported and when, so two players reporting the same song at once notify once. */
let lastPlaying = { key: '', at: 0 }

function notifyPlaying(title: string, subtitle: string | null | undefined, poster: string | null | undefined) {
  const key = `${title}\n${subtitle ?? ''}`
  const at = Date.now()
  if (key === lastPlaying.key && at - lastPlaying.at < 2000) return
  lastPlaying = { key, at }
  void notify('playback', { title, body: subtitle ?? undefined, icon: sizedSrc(poster, 96) ?? undefined, tag: 'playback' })
}
