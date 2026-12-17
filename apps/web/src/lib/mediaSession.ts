import { BACK_STEP, FORWARD_STEP } from '@lithium/core'
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'
import { appleMobile } from './capabilities'
import { shell } from './connection'
import { sizedSrc, useImageSrc } from './image'
import { nativeAudio } from './nativeAudio'
import { notify } from './notifications'
import { isDesktop } from './desktop'
import { createStore } from './store'

/** Media Session artwork width (px): what Now Playing and lock screens show at most. */
const ARTWORK = 480

/** What plays here, as the system's media controls show and drive it. */
export type NowPlaying = {
  title: string
  /** "Artist · Album", or a show and episode. */
  subtitle?: string | null
  /** Music: the artist and album apart, for the system's own lines (else `subtitle` is the artist line). */
  artist?: string
  album?: string
  /** Server artwork (resolved like any image) and its server. */
  poster?: string | null
  server?: string
  paused: boolean
  position: number
  duration: number
  toggle: () => void
  /** Whether the sound plays now, read from the media element: `paused` is the last render's copy, out of date once iOS paused it while the app slept. */
  playing?: () => boolean
  /** Absent for a live stream (a radio station): no seeking, from any control. */
  seek?: (seconds: number) => void
  /** ⟲ / ⟳ by `seconds` (negative: back), as the player's own buttons do (its skip bubble); else a seek. */
  skip?: (seconds: number) => void
  next?: () => void
  previous?: () => void
  stop?: () => void
  /** For remotes: the item (`s-<server key>-<id>`), what it is, the volume (0 to 1) and how to set it. */
  ref?: string
  kind?: 'video' | 'music'
  volume?: number
  setVolume?: (level: number) => void
}

// ---------- what plays here, for remotes (other apps, the desktop tray) ----------

/** The playing player's latest render (fresh position and handlers), and which player it is. */
let latest: { player: number; now: NowPlaying } | null = null
let sharedPlayers = 0
/** What plays here now, with its latest values; `null` when nothing does. */
export const currentNow = (): NowPlaying | null => latest?.now ?? null
/** Set when what a remote shows changes (a new item, pause, a seek, the volume): not every second. */
export const nowPlaying = createStore<{ now: NowPlaying; at: number } | null>(null)
/** A position this far (s) from where it should be is a seek. */
const SEEK_JUMP = 3

/** Where it should be now, from the last mark, and whether `position` jumped away from it. */
export function jumped(mark: { position: number; at: number; paused: boolean }, position: number, at: number): boolean {
  const should = mark.position + (mark.paused ? 0 : (at - mark.at) / 1000)
  return Math.abs(position - should) > SEEK_JUMP
}

function useSharedNowPlaying(now: NowPlaying | null) {
  const [player] = useState(() => ++sharedPlayers)
  if (now) latest = { player, now }
  const mark = useRef({ position: 0, at: 0, paused: true })
  const publish = () => latest?.player === player && nowPlaying.set({ now: latest.now, at: Date.now() })
  const second = Math.floor(now?.position ?? 0)
  useEffect(() => {
    if (!now) return
    const at = Date.now()
    const seeked = jumped(mark.current, now.position, at)
    mark.current = { position: now.position, at, paused: now.paused }
    if (seeked) publish()
  }, [second])
  useEffect(() => {
    if (now) publish()
  }, [!!now, now?.ref, now?.title, now?.paused, now?.volume, now?.duration, !!now?.next, !!now?.previous])
  useEffect(() => {
    if (!now) return
    return () => {
      // The next song's player may already have taken over (it renders before this one goes).
      if (latest?.player !== player) return
      latest = null
      nowPlaying.set(null)
    }
  }, [!!now])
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

/** Seconds into a song after which "previous" restarts it rather than going back (as every player does). */
const RESTART_AFTER = 3

/** When "previous" last restarted a song: pressed again soon after, it goes back (the position may not show 0 yet). */
let restartedAt = 0

/** "Previous": the song again from its start when it has played a little, or on the first song; else (or pressed again) the one before. */
export function previous(now: NowPlaying, at = Date.now()) {
  const again = at - restartedAt < RESTART_AFTER * 1000
  // Live: nothing to restart, always the one before.
  if (now.previous && (again || now.position <= RESTART_AFTER || !now.seek)) {
    restartedAt = 0
    now.previous()
  } else {
    restartedAt = at
    now.seek?.(0)
  }
}

/** The system's ⟲ / ⟳: the player's own skip where it has one. */
function skipBy(now: NowPlaying, seconds: number) {
  if (now.skip) now.skip(seconds)
  else now.seek?.(Math.max(0, now.position + seconds))
}

/** The handlers a playing item gets; `null` greys a control (no next track at the queue's end). */
export function actionHandlers(now: NowPlaying): Handlers {
  // Songs skip by track: iOS shows ⟲ / ⟳ in place of previous / next whenever they're offered.
  const steps = now.seek && now.kind !== 'music'
  return {
    play: () => !(now.playing?.() ?? !now.paused) && now.toggle(),
    pause: () => (now.playing?.() ?? !now.paused) && now.toggle(),
    seekto: now.seek ? (details) => details.seekTime != null && now.seek!(details.seekTime) : null,
    seekbackward: steps ? (details) => skipBy(now, -(details.seekOffset ?? BACK_STEP)) : null,
    seekforward: steps ? (details) => skipBy(now, details.seekOffset ?? FORWARD_STEP) : null,
    nexttrack: now.next ? () => now.next!() : null,
    previoustrack: () => previous(now),
    stop: now.stop ? () => now.stop!() : null,
  }
}

/** The system time bar's state, or `null` when the length isn't known (a live conversion's start). */
export function positionState(position: number, duration: number): MediaPositionState | null {
  if (!(duration > 0) || !Number.isFinite(duration)) return null
  return { duration, position: Math.min(Math.max(0, position), duration), playbackRate: 1 }
}

/** The desktop app: the web view's handlers go through the same filter as the native ones. */
function viaFilter(now: NowPlaying): Handlers {
  return {
    play: () => desktopKey(now, 'play'),
    pause: () => desktopKey(now, 'pause'),
    seekto: now.seek ? (details) => details.seekTime != null && desktopKey(now, 'seek', details.seekTime) : null,
    nexttrack: () => desktopKey(now, 'next'),
    previoustrack: () => desktopKey(now, 'previous'),
    stop: () => desktopKey(now, 'stop'),
  }
}

const ACTIONS: MediaSessionAction[] = ['play', 'pause', 'seekto', 'seekbackward', 'seekforward', 'nexttrack', 'previoustrack', 'stop']

/** Which player last set the handlers: a player going away clears them only if still its own. */
let owner = 0
/** Between two songs (one player gone, the next loading), how long the keys stay with Lithium. */
const BETWEEN_MS = 10_000

/** Sets (or, with `null`, clears) the system media session's handlers and state. */
export function applyMediaSession(session: MediaSession, now: NowPlaying | null) {
  owner++
  setHandlers(session, now ? (isDesktop ? viaFilter(now) : actionHandlers(now)) : {})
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
  useSharedNowPlaying(now)
  const on = mediaKeys.use()
  // The desktop app reports to the Mac's Now Playing itself (its web view's media session doesn't reliably).
  useDesktopNowPlaying(on && !!now && isDesktop ? now : null)
  // The desktop app's web view is a Now Playing client too: it gets the same handlers, through the
  // same one-press filter, so whichever of the two macOS sends a key to, it acts once.
  // The Android app's web view ignores the media session: its own plugin shows the same. The iPhone
  // app plays its songs itself, so it shows them itself too (a film there is the web view's).
  const mirrored = on && !!now && !!androidMirror && (!nativeAudio || now.kind === 'music')
  const active = on && !!now && !(nativeAudio && mirrored) && typeof navigator !== 'undefined' && 'mediaSession' in navigator
  // One rendition, big enough for Now Playing and the lock screen.
  const artwork = useImageSrc(active || mirrored ? sizedSrc(now!.poster, ARTWORK, 1) : null, now?.server)
  useAndroidSession(mirrored ? now : null, artwork)
  const title = now?.title
  const subtitle = now?.subtitle
  const artist = now?.artist
  const album = now?.album
  const song = now?.ref
  // A system notification when something new starts (whatever the media keys setting).
  const poster = now?.poster
  useEffect(() => {
    if (title) notifyPlaying(title, subtitle, poster)
  }, [title, subtitle])
  useEffect(() => {
    if (!active) return
    // iOS tells songs apart by their cover's address: two with the same one (an album), and CarPlay stays on the first.
    const cover = artwork && appleMobile ? `${artwork}#${encodeURIComponent(song ?? title ?? '')}` : artwork
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: artist ?? subtitle ?? '', album: album ?? '', artwork: cover ? [{ src: cover, sizes: `${ARTWORK}x${ARTWORK}` }] : [] })
    return () => void (navigator.mediaSession.metadata = null)
  }, [active, title, subtitle, artist, album, artwork, song])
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

// ---------- the Android app: its media notification and lock screen ----------

/** What plays, for the Android app's `MediaSessionPlugin` (the notification, the lock screen, the foreground service). */
export type AndroidSessionState = {
  title: string
  artist: string
  album: string
  /** A data: URL (a token server's artwork is a blob only this page can read) or an http(s) one. */
  artwork: string | null
  playing: boolean
  position: number
  duration: number
  actions: MediaSessionAction[]
}

export type AndroidSessionPlugin = {
  update(state: AndroidSessionState): Promise<void>
  stop(): Promise<void>
  /** Android only. */
  requestPermissions?(options: { permissions: ['notifications'] }): Promise<unknown>
  addListener(event: 'action', listener: (event: { action: MediaSessionAction; seekTime?: number }) => void): Promise<PluginListenerHandle>
}

/** What the Android controls show for `now`: a live station (no length) can't seek. */
export function androidState(now: NowPlaying, artwork: string | null): AndroidSessionState {
  const live = !now.seek || !(now.duration > 0) || !Number.isFinite(now.duration)
  return {
    title: now.title,
    artist: now.artist ?? now.subtitle ?? '',
    album: now.album ?? '',
    artwork,
    playing: !now.paused,
    position: live ? 0 : now.position,
    duration: live ? 0 : now.duration,
    actions: [...(live ? [] : (['seekto'] as const)), ...(now.next ? (['nexttrack'] as const) : []), ...(now.previous || !live ? (['previoustrack'] as const) : [])],
  }
}

const NOTIFICATIONS_ASKED = 'lithium-android-notifications-asked'

/**
 * Mirrors what plays to the Android plugin: at once on a change (a song, play/pause, a seek), not
 * every second (the system moves the position on by itself). Its buttons act through the same
 * handlers as the browser's. Between two songs the notification stays a while, so the foreground
 * service (which Android won't start again from the background) keeps running.
 */
export function createAndroidMirror(plugin: AndroidSessionPlugin, wait = BETWEEN_MS) {
  let now: NowPlaying | null = null
  let sent: { key: string; position: number; at: number; paused: boolean } | null = null
  let stopping: ReturnType<typeof setTimeout> | undefined
  void plugin.addListener('action', ({ action, seekTime }) => now && actionHandlers(now)[action]?.({ action, seekTime }))
  return {
    show(next: NowPlaying, artwork: string | null, at = Date.now()) {
      clearTimeout(stopping)
      now = next
      const state = androidState(next, artwork)
      const key = JSON.stringify({ ...state, position: 0 })
      if (sent?.key === key && !jumped(sent, state.position, at)) return
      // Android 13+ asks once whether the app may show notifications (the media one included on some versions).
      if (!sent && state.playing && !askedNotifications()) {
        markAskedNotifications()
        void plugin.requestPermissions?.({ permissions: ['notifications'] }).catch(() => {})
      }
      sent = { key, position: state.position, at, paused: !state.playing }
      void plugin.update(state).catch(() => {})
    },
    leave() {
      now = null
      clearTimeout(stopping)
      stopping = setTimeout(() => {
        sent = null
        void plugin.stop().catch(() => {})
      }, wait)
    },
  }
}

function askedNotifications(): boolean {
  try {
    return localStorage.getItem(NOTIFICATIONS_ASKED) === '1'
  } catch {
    return false
  }
}
function markAskedNotifications() {
  try {
    localStorage.setItem(NOTIFICATIONS_ASKED, '1')
  } catch {
    // Storage off: asked again next time.
  }
}

const androidMirror = shell()?.platform === 'android' ? createAndroidMirror(registerPlugin<AndroidSessionPlugin>('MediaSession')) : nativeAudio ? createAndroidMirror(nativeAudio) : null

/** A blob: artwork as a data: URL the app can read; other URLs as they are (on iPhone too a data: URL where the page can read it: iOS refuses the app plain http). */
function useReadableArtwork(src: string | undefined): string | null {
  const [readable, setReadable] = useState<string | null>(null)
  useEffect(() => {
    if (!src) return setReadable(null)
    const blob = src.startsWith('blob:')
    if (!blob && !nativeAudio) return setReadable(src)
    let live = true
    void fetch(src)
      .then((response) => response.blob())
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result as string)
            reader.onerror = reject
            reader.readAsDataURL(blob)
          }),
      )
      .then((url) => live && setReadable(url))
      .catch(() => live && setReadable(blob ? null : src))
    return () => {
      live = false
    }
  }, [src])
  return readable
}

function useAndroidSession(now: NowPlaying | null, artwork: string | undefined) {
  const readable = useReadableArtwork(now ? artwork : undefined)
  const second = Math.floor(now?.position ?? 0)
  useEffect(() => {
    if (now) androidMirror!.show(now, readable)
  }, [!!now, now?.title, now?.subtitle, now?.paused, second, now?.duration, !!now?.next, !!now?.previous, !!now?.seek, readable])
  useEffect(() => {
    if (now) return () => androidMirror!.leave()
  }, [!!now])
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

// ---------- the desktop app: the Mac's Now Playing ----------

/** What plays in the desktop app, for the media keys to drive (the latest render's), and which player it is. */
let desktopNow: { player: number; now: NowPlaying } | null = null
let players = 0
/** Which report is the latest: a player gone gives the keys back only if none took over since. */
let desktopOwner = 0
let listening = false

/** The last key and when: the same one twice within this many ms is one press. */
let lastKey = { command: '', at: 0 }
const SAME_PRESS_MS = 300

/** A media key or Now Playing control, from the desktop app. */
export function desktopKey(now: NowPlaying, command: string, position = 0, at = Date.now()) {
  // Play, pause and play/pause are one press for this (the web view may say "pause" when the Mac says "toggle").
  const kind = command === 'play' || command === 'pause' ? 'toggle' : command
  if (kind !== 'seek' && kind === lastKey.command && at - lastKey.at < SAME_PRESS_MS) return
  lastKey = { command: kind, at }
  if (command === 'play') return void (now.paused && now.toggle())
  if (command === 'pause') return void (!now.paused && now.toggle())
  if (command === 'toggle') return now.toggle()
  if (command === 'next') return now.next?.()
  if (command === 'previous') return previous(now, at)
  if (command === 'stop') return now.stop?.()
  if (command === 'seek') return now.seek?.(position)
}

async function tellMac(now: NowPlaying | null) {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('media_update', {
    title: now?.title ?? '',
    artist: now?.subtitle ?? '',
    duration: now && Number.isFinite(now.duration) ? now.duration : 0,
    position: now?.position ?? 0,
    state: now ? (now.paused ? 'paused' : 'playing') : 'none',
    next: !!now?.next,
    // Always: on the first song it starts it again.
    previous: !!now,
  })
}

/**
 * Tells the Mac what plays (so its media keys come to Lithium, taken back from another app each
 * time Lithium plays) and drives the player from its keys. Kept between two songs; given back
 * once nothing plays for a while.
 */
function useDesktopNowPlaying(now: NowPlaying | null) {
  const [player] = useState(() => ++players)
  if (now) desktopNow = { player, now }
  const second = Math.floor(now?.position ?? 0)
  useEffect(() => {
    if (!now) return
    desktopOwner++
    if (!listening) {
      listening = true
      void import('@tauri-apps/api/event').then(({ listen }) =>
        listen<{ command: string; position: number }>('media-key', ({ payload }) => desktopNow && mediaKeys.get() && desktopKey(desktopNow.now, payload.command, payload.position)),
      )
    }
    void tellMac(now).catch(() => {})
  }, [!!now, now?.title, now?.subtitle, now?.paused, second, now?.duration, !!now?.next, !!now?.previous])
  useEffect(() => {
    if (!now) return
    return () => {
      const mine = ++desktopOwner
      // The next song's player may already have taken over (it renders before this one goes).
      if (desktopNow?.player === player) desktopNow = null
      setTimeout(() => mine === desktopOwner && void tellMac(null).catch(() => {}), BETWEEN_MS)
    }
  }, [!!now])
}

// ---------- the desktop app: the media keys always to Lithium (opt-in) ----------

const ALWAYS = 'lithium-media-keys-always'
function readAlways(): boolean {
  try {
    return localStorage.getItem(ALWAYS) === 'on'
  } catch {
    return false
  }
}
/** The desktop app takes the keyboard's media keys directly while it's open (other apps don't get them). */
export const mediaKeysAlways = createStore(readAlways())

async function capture(on: boolean): Promise<boolean> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<boolean>('media_capture', { on })
}

/** Turns "always to Lithium" on or off; false when macOS doesn't allow it yet (it asks for Accessibility). */
export async function setMediaKeysAlways(on: boolean): Promise<boolean> {
  const taken = await capture(on && mediaKeys.get())
  const kept = on && taken
  mediaKeysAlways.set(kept)
  try {
    localStorage.setItem(ALWAYS, kept ? 'on' : 'off')
  } catch {
    // Storage off: applies until the app restarts.
  }
  return taken || !on
}

/** At start, and when the media keys are turned off or on: the desktop app takes them as chosen. */
export function installMediaKeysAlways() {
  if (!isDesktop) return
  const apply = () => void capture(mediaKeysAlways.get() && mediaKeys.get()).catch(() => {})
  apply()
  const stop = mediaKeys.subscribe(apply)
  return () => void stop()
}
