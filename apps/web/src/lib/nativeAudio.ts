import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core'
import { shell } from './connection'
import type { AndroidSessionPlugin } from './mediaSession'

/**
 * The iPhone and iPad app plays its songs itself (AVPlayer: `NativeAudioPlugin` in
 * SceneDelegate.swift), not in the web view. iOS keeps an app running in the background or locked
 * only while the app's own process plays: the web view's sound comes from another one, so iOS froze
 * Lithium some 30 s after the screen locked and the music faded out. The app also keeps this page
 * awake while a song plays, so the queue goes on.
 */

/** What a song does, from the app. `load` and `turn` say which `load` and which command it knew of. */
export type AudioEvent = {
  id: number
  load: number
  turn: number
  /** `paused` and `playing` also come on their own: a call, headphones unplugged, the lock screen. */
  type: 'ready' | 'time' | 'playing' | 'waiting' | 'paused' | 'ended' | 'error'
  time?: number
  /** Absent for a live station. */
  duration?: number
  /** Loaded up to there (seconds). */
  buffered?: number
  /** As `MediaError.code`. */
  code?: number
  message?: string
}

export type AudioPort = Pick<AndroidSessionPlugin, 'update' | 'stop'> & {
  load(options: { id: number; load: number; turn: number; url: string; muted: boolean }): Promise<void>
  play(options: { id: number; turn: number }): Promise<void>
  /** `slowly`: as a record stops, for the song on one (`startRecord`). An older app pauses at once. */
  pause(options: { id: number; turn: number; slowly?: boolean }): Promise<void>
  seek(options: { id: number; turn: number; to: number }): Promise<void>
  mute(options: { id: number; muted: boolean }): Promise<void>
  release(options: { id: number }): Promise<void>
  /** Lets every song go: the page starts over. */
  reset(): Promise<void>
  /** Starts sending song `id`'s bass (`bass` events), from its next load on too; one song at a time. */
  startBass(options: { id: number }): Promise<void>
  stopBass(): Promise<void>
  /** The same for all of its sound, as bands (`spectrum` events, core `spectrum.ts`). An older app has neither. */
  startSpectrum(options: { id: number }): Promise<void>
  stopSpectrum(): Promise<void>
  /** Song `id` is on the record of "Vinyl": it can slow down, and gathers speed when it plays again. An older app has neither. */
  startRecord(options: { id: number }): Promise<void>
  stopRecord(options: { id: number }): Promise<void>
  addListener: AndroidSessionPlugin['addListener'] &
    ((event: 'audio', listener: (event: AudioEvent) => void) => Promise<PluginListenerHandle>) &
    ((event: 'bass', listener: (event: { id: number; level: number }) => void) => Promise<PluginListenerHandle>) &
    ((event: 'spectrum', listener: (event: { id: number; levels: number[] }) => void) => Promise<PluginListenerHandle>)
}

/** The app's own audio, in the iPhone and iPad app only. */
export const nativeAudio: AudioPort | null =
  typeof window === 'undefined' ? null : (shell()?.audio ?? (shell()?.platform === 'ios' && Capacitor.isPluginAvailable('NativeAudio') ? registerPlugin<AudioPort>('NativeAudio') : null))

const listeners = new Map<number, (event: AudioEvent) => void>()
let last = 0
/** Each element playing in the app, by its song id there. */
const ids = new WeakMap<HTMLMediaElement, number>()
/** The bass of the song listened to (see `nativeBass`), and when it came. */
let bass = { id: 0, level: 0, at: 0 }
/** The same for its bands (see `nativeSound`). */
let sound: { id: number; levels: number[]; at: number } = { id: 0, levels: [], at: 0 }

if (nativeAudio) {
  void nativeAudio.reset()
  void nativeAudio.addListener('audio', (event) => listeners.get(event.id)?.(event))
  void nativeAudio.addListener('bass', ({ id, level }) => void (bass = { id, level, at: performance.now() }))
  void nativeAudio.addListener('spectrum', ({ id, levels }) => void (sound = { id, levels, at: performance.now() }))
}

/**
 * Listens to the bass of `element` playing in the app (the full player's cover): its level now, or
 * null while none comes. Null when it isn't played by the app, or streams as HLS: AVPlayer gives
 * its audio tap nothing then.
 */
export function nativeBass(element: HTMLMediaElement, port = nativeAudio): { level: () => number | null; stop: () => void } | null {
  const id = ids.get(element)
  if (!port || !id || !canHearNative(element)) return null
  void port.startBass({ id }).catch(() => {})
  return {
    // Stale after a quarter of a second (paused, or a song the tap can't hear).
    level: () => (bass.id === id && performance.now() - bass.at < 250 ? bass.level : null),
    stop: () => void port.stopBass().catch(() => {}),
  }
}
/** The same for all of its sound, as bands. An older app says none: the line then has its calm wave. */
export function nativeSound(element: HTMLMediaElement, port = nativeAudio): { bands: () => number[] | null; stop: () => void } | null {
  const id = ids.get(element)
  if (!port || !id || !canHearNative(element)) return null
  void port.startSpectrum({ id }).catch(() => {})
  return {
    bands: () => (sound.id === id && performance.now() - sound.at < 250 ? sound.levels : null),
    stop: () => void port.stopSpectrum().catch(() => {}),
  }
}
/** `element`'s song, played by the app, is on the record of "Vinyl" until the returned function is called. */
export function nativeRecord(element: HTMLMediaElement, port = nativeAudio): () => void {
  const id = ids.get(element)
  if (!port || !id) return () => {}
  void port.startRecord({ id }).catch(() => {})
  return () => void port.stopRecord({ id }).catch(() => {})
}
const slowPauses = new WeakMap<HTMLMediaElement, () => void>()
/** Pauses `element`, played by the app, as a record stops: paused at once for the page. */
export const pauseSlowly = (element: HTMLMediaElement) => slowPauses.get(element)?.()
/** Whether the app can hear `element`'s bass (it plays it, not as HLS). */
export const canHearNative = (element: HTMLMediaElement) => ids.has(element) && !element.src.includes('.m3u8')

const ranges = (end: number): TimeRanges => ({ length: end > 0 ? 1 : 0, start: () => 0, end: () => end })

/**
 * Makes `element` play in the app (`port`) when there is one, else leaves it as it is. It stays an
 * audio element for everything around it (its place in the page, its events, `paused`,
 * `currentTime`…), but the web view never gets its `src`.
 */
export function playInApp(element: HTMLAudioElement, port = nativeAudio): HTMLAudioElement {
  if (!port) return element
  const id = ++last
  ids.set(element, id)
  let src = ''
  let load = 0
  let turn = 0
  /** `src` was set and not sent yet: a `load()` right after it is the same load. */
  let unsent = false
  let muted = false
  let paused = true
  let ended = false
  let time = 0
  let duration = NaN
  let buffered = 0
  let ready = 0
  let error: { code: number; message: string } | null = null

  const fire = (type: string) => element.dispatchEvent(new Event(type))
  const soon = (type: string) => queueMicrotask(() => fire(type))
  const send = () => {
    if (!unsent) return
    unsent = false
    void port.load({ id, load, turn, url: src, muted })
  }
  const restart = () => {
    load++
    paused = true
    ended = false
    time = buffered = ready = 0
    duration = NaN
    error = null
    unsent = !!src
    queueMicrotask(send)
  }

  const heard = (event: AudioEvent) => {
    if (event.load !== load || unsent) return
    if (event.duration !== undefined) duration = event.duration
    if (event.buffered !== undefined) buffered = event.buffered
    if (event.type === 'ready') {
      if (event.duration === undefined) duration = Infinity
      ready = HTMLMediaElement.HAVE_ENOUGH_DATA
      fire('loadedmetadata')
      fire('canplay')
      return
    }
    if (event.type === 'error') {
      error = { code: event.code ?? MediaError.MEDIA_ERR_NETWORK, message: event.message ?? '' }
      return fire('error')
    }
    // Said before the last play, pause or seek reached the app: out of date.
    if (event.turn !== turn) return
    if (event.time !== undefined) time = event.time
    if (event.type === 'time') fire('timeupdate')
    else if (event.type === 'waiting') {
      ready = HTMLMediaElement.HAVE_CURRENT_DATA
      fire('waiting')
    } else if (event.type === 'playing') {
      ready = HTMLMediaElement.HAVE_ENOUGH_DATA
      ended = false
      if (paused) {
        paused = false
        fire('play')
      }
      fire('playing')
    } else if (!paused) {
      paused = true
      ended = event.type === 'ended'
      fire('pause')
      if (ended) fire('ended')
    }
  }

  const pause = (slowly?: true) => {
    if (paused) return
    paused = true
    soon('pause')
    void port.pause({ id, turn: ++turn, ...(slowly && { slowly }) })
  }
  slowPauses.set(element, () => pause(true))

  Object.defineProperties(element, {
    src: {
      get: () => src,
      set: (url: string) => {
        src = new URL(url, location.href).href
        listeners.set(id, heard)
        restart()
      },
    },
    hasAttribute: { value: (name: string) => (name === 'src' ? !!src : HTMLElement.prototype.hasAttribute.call(element, name)) },
    removeAttribute: { value: (name: string) => (name === 'src' ? void (src = '') : HTMLElement.prototype.removeAttribute.call(element, name)) },
    load: {
      value: () => {
        if (src) return void (unsent || restart())
        restart()
        listeners.delete(id)
        void port.release({ id })
      },
    },
    play: {
      value: async () => {
        if (!src) throw new DOMException('No song to play.', 'NotSupportedError')
        send()
        if (paused) {
          paused = false
          ended = false
          soon('play')
          if (ready < HTMLMediaElement.HAVE_FUTURE_DATA) soon('waiting')
        }
        await port.play({ id, turn: ++turn })
      },
    },
    pause: { value: () => pause() },
    currentTime: {
      get: () => time,
      set: (to: number) => {
        time = to
        ended = false
        send()
        void port.seek({ id, turn: ++turn, to })
      },
    },
    muted: {
      get: () => muted,
      set: (on: boolean) => {
        muted = on
        if (src && !unsent) void port.mute({ id, muted })
      },
    },
    paused: { get: () => paused },
    ended: { get: () => ended },
    duration: { get: () => duration },
    readyState: { get: () => ready },
    error: { get: () => error },
    buffered: { get: () => ranges(buffered) },
    seekable: { get: () => ranges(Number.isFinite(duration) ? duration : 0) },
  })
  return element
}
