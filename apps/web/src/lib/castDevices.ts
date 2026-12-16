import { type PluginListenerHandle, registerPlugin } from '@capacitor/core'
import type { Schemas } from '@lithium/api-client'
import { AIRPLAY, type Capabilities, chromecastCapabilities, unwrap } from '@lithium/core'
import { type CastDriver, type CastItem, type CastKind, type CastOptions, casting, deviceEnded, deviceState, progressSaver, type RemoteState } from './cast'
import { shell } from './connection'
import { api } from './servers'

type PlaybackSession = Schemas['PlaybackSession']

/** The server's address on the LAN (casting devices fetch from it), or null away from home. */
export async function lanAddress(server: string): Promise<string | null> {
  return (await unwrap(api(server).GET('/api/v1/cast/lan'))).url ?? null
}

/** A session for a casting device: its capabilities, and URLs it can fetch on the LAN. */
export function deviceSession(server: string, fileId: number, capabilities: Capabilities, options: CastOptions, image?: boolean) {
  const body = { capabilities, start: options.start ?? 0, audio_stream: options.audio_stream ?? null, subtitle_stream: image ? (options.subtitle_stream ?? null) : null, lan: true }
  return unwrap(api(server).POST('/api/v1/files/{id}/playback', { params: { path: { id: fileId } }, body }))
}

const stopSession = (server: string, session: PlaybackSession) => void api(server).DELETE('/api/v1/playback/{session}', { params: { path: { session: session.session_id } } }).catch(() => {})

/** Saves the person's progress on `item` from a device's state (see `progressSaver`). */
function saver(server: string, item: CastItem) {
  return progressSaver((position, duration) => void api(server).PUT('/api/v1/items/{id}/progress', { params: { path: { id: item.id } }, body: { position, duration } }).catch(() => {}))
}

/** Where a session's timeline starts in the file: conversions start at the asked position. */
const origin = (session: PlaybackSession) => (session.method === 'direct' ? 0 : session.start)

// ---------------------------------------------------------------------------------------------
// AirPlay (WebKit) and the Remote Playback API (Chrome on Android): a hidden <video> whose
// playback the system sends to the device; the element's own controls drive it.

type RoutedVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void
  webkitCurrentPlaybackTargetIsWireless?: boolean
  remote?: { prompt(): Promise<void>; state: string; addEventListener(type: string, listener: () => void): void }
}

/** Safari, iOS and the macOS app's web view: WebKit's AirPlay. */
export const airPlaySupported = () => 'WebKitPlaybackTargetAvailabilityEvent' in window

/** Chrome on Android: casting a video goes through the Remote Playback API. */
export const remotePlaybackSupported = () => /Android/.test(navigator.userAgent) && 'remote' in HTMLMediaElement.prototype

/** Calls `onChange` when AirPlay devices appear or go; returns the unsubscribe. */
export function watchAirPlay(onChange: (available: boolean) => void): () => void {
  const probe = document.createElement('video')
  const listener = (event: Event) => onChange((event as Event & { availability: string }).availability === 'available')
  probe.addEventListener('webkitplaybacktargetavailabilitychanged', listener)
  return () => probe.removeEventListener('webkitplaybacktargetavailabilitychanged', listener)
}

/** A routed cast being set up: its video is loaded; `choose()` (in a click) shows the system picker. */
export type PreparedCast = { choose: () => void; cancel: () => void }

/**
 * Opens a session for AirPlay or Remote Playback and loads it in a hidden video. The system
 * picker needs both the media and a fresh click, so choosing the device is a second step.
 */
export async function prepareRoutedCast(kind: 'airplay' | 'remote', server: string, item: CastItem, fileId: number, options: CastOptions): Promise<PreparedCast> {
  const session = await deviceSession(server, fileId, AIRPLAY, options)
  const video = document.createElement('video') as RoutedVideo
  video.setAttribute('x-webkit-airplay', 'allow')
  video.preload = 'auto'
  video.playsInline = true
  video.hidden = true
  video.src = session.url
  const start = options.start ?? 0
  if (session.method === 'direct') video.addEventListener('loadedmetadata', () => (video.currentTime = start), { once: true })
  document.body.append(video)

  let started = false
  const name = kind === 'airplay' ? 'AirPlay' : 'your device'
  const begin = () => {
    if (started) return
    started = true
    const driver = routedDriver(kind, server, item, session, video)
    casting.set({ kind, server, receiver: { id: null, name }, item, state: null, heard: Date.now(), driver })
    video.play().catch(() => {})
  }
  if (kind === 'airplay') {
    video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
      if (video.webkitCurrentPlaybackTargetIsWireless) begin()
    })
  } else {
    video.remote?.addEventListener('connect', begin)
  }
  const cancel = () => {
    if (started) return
    video.removeAttribute('src')
    video.remove()
    stopSession(server, session)
  }
  const choose = () => {
    if (kind === 'airplay') video.webkitShowPlaybackTargetPicker?.()
    else video.remote?.prompt().catch(cancel)
    // The system picker says nothing when dismissed: give up on the prepared session after a minute.
    setTimeout(cancel, 60_000)
  }
  return { choose, cancel }
}

function routedDriver(kind: CastKind, server: string, item: CastItem, session: PlaybackSession, video: RoutedVideo): CastDriver {
  const save = saver(server, item)
  const state = (): RemoteState => ({ position: origin(session) + video.currentTime, duration: session.duration ?? video.duration ?? 0, paused: video.paused, volume: video.volume })
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    save(state(), true)
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
    stopSession(server, session)
  }
  const driver: CastDriver = {
    reports: false,
    send: async (command) => {
      if (command.action === 'play') await video.play()
      else if (command.action === 'pause') video.pause()
      else if (command.action === 'seek') video.currentTime = Math.max(0, command.value - origin(session))
      else if (command.action === 'volume') video.volume = command.value
      else if (command.action === 'stop') await driver.stop()
      // shortcut: no audio or subtitle switching over AirPlay or Remote Playback; the bar hides them (no tracks in the state).
    },
    stop: async () => {
      end()
      deviceEnded(driver)
    },
  }
  const update = () => {
    if (ended) return
    deviceState(driver, state())
    save(state())
  }
  for (const type of ['timeupdate', 'play', 'pause', 'volumechange', 'durationchange']) video.addEventListener(type, update)
  video.addEventListener('ended', () => void driver.stop())
  // The person disconnected from the system's own controls.
  if (kind === 'airplay') video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => !video.webkitCurrentPlaybackTargetIsWireless && void driver.stop())
  else video.remote?.addEventListener('disconnect', () => void driver.stop())
  return driver
}

// ---------------------------------------------------------------------------------------------
// Google Cast from Chrome: Google's Web Sender SDK and its Default Media Receiver.

/* eslint-disable @typescript-eslint/no-explicit-any -- Google's SDK ships no types; only what's used here is touched. */
declare global {
  interface Window {
    __onGCastApiAvailable?: (available: boolean) => void
    cast?: any
    chrome?: any
  }
}

/** Chrome on a computer (the SDK needs Chrome's Cast support; Android Chrome uses Remote Playback). */
export const googleCastSupported = () => !!window.chrome && /Chrome\//.test(navigator.userAgent) && !/Edg\/|OPR\//.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)

let sdk: Promise<boolean> | null = null

/** Loads Google's Cast SDK once (only in Chrome, only when asked); false when it can't. */
export function loadGoogleCast(): Promise<boolean> {
  sdk ??= new Promise<boolean>((resolve) => {
    window.__onGCastApiAvailable = (found) => {
      // Google can say yes while its framework didn't load (the network went in between).
      const available = found && !!window.cast?.framework
      if (available) {
        window.cast.framework.CastContext.getInstance().setOptions({
          receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
          autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
        })
      }
      resolve(available)
    }
    const script = document.createElement('script')
    script.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'
    script.onerror = () => resolve(false)
    document.head.append(script)
  })
  return sdk
}

/** Calls `onChange` when Cast devices appear or go (after the SDK loaded); returns the unsubscribe. */
export function watchGoogleCast(onChange: (available: boolean) => void): () => void {
  const framework = window.cast?.framework
  if (!framework) return () => {}
  const context = framework.CastContext.getInstance()
  const check = () => onChange(context.getCastState() !== framework.CastState.NO_DEVICES_AVAILABLE)
  check()
  context.addEventListener(framework.CastContextEventType.CAST_STATE_CHANGED, check)
  return () => context.removeEventListener(framework.CastContextEventType.CAST_STATE_CHANGED, check)
}

/** What the default receiver loads: the session's URL and type, title, poster, start and text tracks. */
export function castMedia(session: PlaybackSession, item: CastItem, start: number) {
  const { chrome } = window
  const media = new chrome.cast.media.MediaInfo(session.url, session.method === 'direct' ? 'video/mp4' : 'application/x-mpegURL')
  if (session.method !== 'direct') {
    // Lithium's conversions are fMP4 HLS.
    media.hlsSegmentFormat = chrome.cast.media.HlsSegmentFormat.FMP4
    media.hlsVideoSegmentFormat = chrome.cast.media.HlsVideoSegmentFormat.FMP4
  }
  media.metadata = new chrome.cast.media.GenericMediaMetadata()
  media.metadata.title = item.title
  // The session authorizes its title's poster (the device has no sign-in).
  media.metadata.images = [new chrome.cast.Image(session.url.replace(/[^/]+$/, 'poster.jpg'))]
  media.tracks = session.subtitle_tracks
    .filter((t) => t.url && !t.image)
    .map((t) => {
      const track = new chrome.cast.media.Track(t.index, chrome.cast.media.TrackType.TEXT)
      track.trackContentId = t.url
      track.trackContentType = 'text/vtt'
      track.subtype = chrome.cast.media.TextTrackType.SUBTITLES
      track.name = t.title ?? t.language ?? `Track ${t.index}`
      track.language = t.language ?? undefined
      return track
    })
  const request = new chrome.cast.media.LoadRequest(media)
  request.currentTime = session.method === 'direct' ? start : 0
  return request
}

/** The bar's state from Google's remote player (positions in the file). */
export function googleCastState(player: { currentTime: number; duration: number; isPaused: boolean; volumeLevel: number }, session: PlaybackSession, subtitle: number | null, audio: number | null): RemoteState {
  return {
    position: origin(session) + player.currentTime,
    duration: session.duration ?? origin(session) + player.duration,
    paused: player.isPaused,
    volume: player.volumeLevel,
    audio_stream: audio,
    subtitle_stream: subtitle,
    audio_tracks: session.audio_tracks,
    subtitle_tracks: session.subtitle_tracks.filter((t) => t.url && !t.image),
  }
}

/**
 * Chooses a Cast device (Google's picker; call it in a click) and plays `item` there; the bar
 * then drives it. Throws when the person cancels or the device refuses.
 */
export async function castToGoogle(server: string, item: CastItem, fileId: number, options: CastOptions) {
  const { cast, chrome } = window
  const context = cast.framework.CastContext.getInstance()
  await context.requestSession()
  const device = context.getCurrentSession()
  const ultra = !!device.getCapabilities?.()?.includes?.('VIDEO_4K')
  const save = saver(server, item)
  let session = await deviceSession(server, fileId, chromecastCapabilities(ultra), options)
  let audio = session.audio_stream ?? null
  let subtitle: number | null = null
  const load = async (at: number) => {
    const request = castMedia(session, item, at)
    const wanted = session.subtitle_tracks.find((t) => t.index === options.subtitle_stream && t.url && !t.image)
    if (subtitle === null && wanted) subtitle = wanted.index
    if (subtitle !== null) request.activeTrackIds = [subtitle]
    await device.loadMedia(request)
  }
  await load(options.start ?? 0)

  const player = new cast.framework.RemotePlayer()
  const controller = new cast.framework.RemotePlayerController(player)
  let ended = false
  const driver: CastDriver = {
    reports: false,
    send: async (command) => {
      if (command.action === 'play' || command.action === 'pause') {
        if (player.isPaused === (command.action === 'play')) controller.playOrPause()
      } else if (command.action === 'seek') {
        player.currentTime = Math.max(0, command.value - origin(session))
        controller.seek()
      } else if (command.action === 'volume') {
        player.volumeLevel = command.value
        controller.setVolumeLevel()
      } else if (command.action === 'subtitle') {
        subtitle = command.value ?? null
        await new Promise((resolve, reject) => device.getMediaSession()?.editTracksInfo(new chrome.cast.media.EditTracksInfoRequest(subtitle === null ? [] : [subtitle]), resolve, reject))
      } else if (command.action === 'audio') {
        // The receiver can't switch audio inside a stream: a new session with that track, from here.
        const at = origin(session) + player.currentTime
        const previous = session
        session = await deviceSession(server, fileId, chromecastCapabilities(ultra), { ...options, start: at, audio_stream: command.value })
        audio = command.value
        await load(at)
        stopSession(server, previous)
      } else if (command.action === 'stop') await driver.stop()
    },
    stop: async () => {
      if (ended) return
      ended = true
      save(googleCastState(player, session, subtitle, audio), true)
      context.endCurrentSession(true)
      stopSession(server, session)
      deviceEnded(driver)
    },
  }
  controller.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, () => {
    if (ended) return
    if (!player.isConnected) {
      // Ended from the device or the system's controls.
      void driver.stop()
      return
    }
    const state = googleCastState(player, session, subtitle, audio)
    deviceState(driver, state)
    save(state)
  })
  casting.set({ kind: 'googlecast', server, receiver: { id: null, name: device.getCastDevice()?.friendlyName ?? 'Chromecast' }, item, state: null, heard: Date.now(), driver })
}

// ---------------------------------------------------------------------------------------------
// Google Cast from the Android phone app: its web view has no Cast, so `CastPlugin.java` does it.

type CastPlugin = {
  available(): Promise<{ available: boolean }>
  pick(): Promise<{ name: string }>
  load(options: { url: string; hls: boolean; title: string; poster: string; start: number; subtitles: { id: number; url: string; name: string; language: string | null }[]; subtitle?: number }): Promise<void>
  control(command: { action: string; value?: number | null }): Promise<void>
  addListener(event: 'availability', listener: (event: { available: boolean }) => void): Promise<PluginListenerHandle>
  addListener(event: 'state', listener: (event: { position: number; duration: number; paused: boolean; volume: number }) => void): Promise<PluginListenerHandle>
  addListener(event: 'ended', listener: () => void): Promise<PluginListenerHandle>
}

/** The app's Cast plugin (Android app only; it says unavailable on TVs and without Google Play). */
export const nativeCast = shell()?.platform === 'android' ? registerPlugin<CastPlugin>('Cast') : null

/** Calls `onChange` when Cast devices appear or go, in the Android app; returns the unsubscribe. */
export function watchNativeCast(onChange: (available: boolean) => void): () => void {
  if (!nativeCast) return () => {}
  void nativeCast.available().then((r) => onChange(r.available), () => onChange(false))
  const handle = nativeCast.addListener('availability', (r) => onChange(r.available))
  return () => void handle.then((h) => h.remove())
}

/** Like `castToGoogle`, through the Android app's plugin. */
export async function castToNative(server: string, item: CastItem, fileId: number, options: CastOptions) {
  const plugin = nativeCast
  if (!plugin) throw new Error('Cast isn’t available here.')
  const { name } = await plugin.pick()
  const save = saver(server, item)
  let session = await deviceSession(server, fileId, chromecastCapabilities(false), options)
  let audio = session.audio_stream ?? null
  let subtitle = session.subtitle_tracks.find((t) => t.index === options.subtitle_stream && t.url && !t.image)?.index ?? null
  const subtitles = () => session.subtitle_tracks.filter((t) => t.url && !t.image)
  const load = (at: number) =>
    plugin.load({
      url: session.url,
      hls: session.method !== 'direct',
      title: item.title,
      poster: session.url.replace(/[^/]+$/, 'poster.jpg'),
      start: session.method === 'direct' ? at : 0,
      subtitles: subtitles().map((t) => ({ id: t.index, url: t.url!, name: t.title ?? t.language ?? `Track ${t.index}`, language: t.language ?? null })),
      subtitle: subtitle ?? undefined,
    })
  await load(options.start ?? 0)

  let last: RemoteState = { position: options.start ?? 0, duration: session.duration ?? 0, paused: false, volume: 1 }
  let ended = false
  const handles = [
    plugin.addListener('state', (s) => {
      if (ended) return
      last = { position: origin(session) + s.position, duration: session.duration ?? s.duration, paused: s.paused, volume: s.volume, audio_stream: audio, subtitle_stream: subtitle, audio_tracks: session.audio_tracks, subtitle_tracks: subtitles() }
      deviceState(driver, last)
      save(last)
    }),
    plugin.addListener('ended', () => void driver.stop()),
  ]
  const driver: CastDriver = {
    reports: false,
    send: async (command) => {
      if (command.action === 'seek') await plugin.control({ action: 'seek', value: Math.max(0, command.value - origin(session)) })
      else if (command.action === 'subtitle') {
        subtitle = command.value ?? null
        await plugin.control({ action: 'subtitle', value: subtitle })
      } else if (command.action === 'audio') {
        const previous = session
        session = await deviceSession(server, fileId, chromecastCapabilities(false), { ...options, start: last.position, audio_stream: command.value })
        audio = command.value
        await load(last.position)
        stopSession(server, previous)
      } else if (command.action === 'stop') await driver.stop()
      else await plugin.control(command)
    },
    stop: async () => {
      if (ended) return
      ended = true
      save(last, true)
      for (const handle of handles) void handle.then((h) => h.remove())
      await plugin.control({ action: 'stop' }).catch(() => {})
      stopSession(server, session)
      deviceEnded(driver)
    },
  }
  casting.set({ kind: 'googlecast', server, receiver: { id: null, name }, item, state: null, heard: Date.now(), driver })
}
