import type { Schemas } from '@lithium/api-client'
import { type Capabilities, initialSubtitle, sameLanguage, unwrap } from '@lithium/core'
import type Hls from 'hls.js'
import { X } from 'lucide-react'
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import Controls from '@/components/player/Controls'
import EpisodeList from '@/components/player/EpisodeList'
import PauseOverlay from '@/components/player/PauseOverlay'
import SettingsPanel, { qualities, type SubtitleSize, subtitleSizes } from '@/components/player/SettingsPanel'
import SkipButton from '@/components/player/SkipButton'
import StreamInfo from '@/components/player/StreamInfo'
import type { PlayerEpisodes, PlayerMarkers, PlayerMeta, PlayerNext } from '@/components/player/types'
import UpNext from '@/components/player/UpNext'
import SubtitleSearch from '@/components/SubtitleSearch'
import { Button } from '@/components/ui/button'
import { useArtworkTheme } from '@/hooks/useArtworkTheme'
import { browserCapabilities } from '@/lib/capabilities'
import { nativePlayer } from '@/lib/nativePlayer'
import { type PlayerAction, playerAction } from '@/lib/playerKeys'
import { bufferedRanges, upNextAt } from '@/lib/playerTime'
import { absolute, activeKey, api, entry } from '@/lib/servers'
import { isTv } from '@/lib/tv'
import { cn } from '@/lib/utils'

type PlaybackSession = Schemas['PlaybackSession']
type Props = {
  item?: Schemas['ItemDetail']
  fileId?: number
  download?: { id: number; title: string; file?: number }
  onClose?: () => void
  onProgress?: (item: Schemas['Item']) => void
  /** The key of the server that has the file (default: the active one); progress is saved there. */
  server?: string
  /** Title, episode or year line, poster and overview (default: the item's own). */
  meta?: PlayerMeta
  /** The season's episodes, for the episode list. */
  episodes?: PlayerEpisodes
  /** The episode after this one, for "Up next". */
  next?: PlayerNext
  markers?: PlayerMarkers
}

type Panel = 'settings' | 'info' | 'episodes'

/** A value remembered on this device; the fallback when storage is unavailable or holds something else. */
function remembered<T>(key: string, fallback: T, valid: (value: unknown) => value is T): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return valid(value) ? value : fallback
  } catch {
    return fallback
  }
}
function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode or storage off: the choice lasts until the page closes.
  }
}
const isVolume = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean'
const isSize = (v: unknown): v is SubtitleSize => typeof v === 'string' && v in subtitleSizes

/** State that async handlers read through `ref.current`, without waiting for a render. */
function useLive<T>(initial: T) {
  const [value, setValue] = useState(initial)
  const ref = useRef(value)
  const set = useCallback((next: T) => {
    ref.current = next
    setValue(next)
  }, [])
  return [value, set, ref] as const
}

/**
 * Native HLS on Safari and the desktop app's WebKit (smooth, and the server sends what Apple's
 * player handles: AAC audio, a media playlist, a start at the beginning), and on devices without
 * Media Source Extensions. hls.js elsewhere: Chrome's built-in HLS can't parse FLAC in fMP4.
 */
function preferNativeHls(element: HTMLMediaElement) {
  const native = element.canPlayType('application/vnd.apple.mpegurl') !== ''
  return native && (navigator.vendor.includes('Apple') || !('MediaSource' in window || 'ManagedMediaSource' in window))
}

/**
 * Plays a library file, or a download while it downloads: the server decides per this browser
 * (direct play, direct stream or transcode), the player follows with native playback or HLS, and
 * offers audio, subtitle and quality choices. Progress is only kept for library items.
 */
export default function MediaPlayer(props: Props) {
  const { item, fileId, download, meta, episodes, next, markers } = props
  const latestProps = useRef(props)
  latestProps.current = props
  const [server] = useState(() => props.server ?? activeKey())
  // The playing title's colours, even after Up next or the episode list switches episodes.
  useArtworkTheme(item?.colors)

  const root = useRef<HTMLDivElement>(null)
  const media = useRef<HTMLMediaElement | null>(null)
  const [session, setSession, sessionRef] = useLive<PlaybackSession | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [paused, setPaused, pausedRef] = useLive(true)
  const [volume, setVolume] = useState(() => remembered('lithium-volume', 1, isVolume))
  const [muted, setMuted] = useState(() => remembered('lithium-muted', false, isBoolean))
  const [size, setSize] = useState(() => remembered<SubtitleSize>('lithium-subtitle-size', 'medium', isSize))
  /** Position in the file (seconds), whatever the session's start. */
  const [position, setPosition, positionRef] = useLive(0)
  const [buffered, setBuffered] = useState<{ start: number; end: number }[]>([])
  const [controlsVisible, setControlsVisible, controlsRef] = useLive(true)
  const [panel, setPanel, panelRef] = useLive<Panel | null>(null)
  /** Focus before a panel opened, to go back to on close. */
  const opener = useRef<Element | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(() => !!document.fullscreenElement)
  /** "Up next" was dismissed; and the episode played to its end. */
  const [cancelled, setCancelled] = useState(false)
  const [ended, setEnded] = useState(false)
  /** The next episode was started by the countdown or the end, so only once. */
  const autoNext = useRef(false)
  const [audioStream, setAudioStream, audioRef] = useLive<number | null>(null)
  const [subtitle, setSubtitle, subtitleRef] = useLive<number | null>(null)
  const [quality, setQuality, qualityRef] = useLive<number | null>(null)
  const [finding, setFinding, findingRef] = useLive(false)
  const audioOnly = item?.kind === 'track'
  const title = meta?.title ?? item?.title ?? download?.title ?? ''
  /** Subtitle search works on library files. */
  const canFind = fileId != null && !download

  const duration = session?.duration ?? 0
  const textSubtitle = session?.subtitle_tracks.find((t) => t.index === subtitle && !t.image) ?? null
  const upNextVisible = !!next && duration > 0 && !error && (ended || (!cancelled && position >= upNextAt(duration, markers?.credits?.start)))
  const intro = markers?.intro
  const skip =
    intro && position >= intro.start && position < intro.end
      ? { label: 'Skip intro', onSkip: () => seek(intro.end) }
      : markers?.credits && position >= markers.credits.start && !upNextVisible
        ? { label: 'Skip credits', onSkip: () => (next ? next.play() : close()) }
        : null

  const hls = useRef<Hls | null>(null)
  const lastReport = useRef(0)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const capabilities = useRef<Capabilities | null>(null)
  /** Last session told to stop, so closing and unmounting stop it only once. */
  const stopped = useRef<string | null>(null)
  /** Bumped by every open and by unmounting: an open that finishes after a newer one stops its session. */
  const generation = useRef(0)

  const offset = () => (sessionRef.current?.method === 'direct' ? 0 : (sessionRef.current?.start ?? 0))

  function stop(id: string | undefined) {
    if (!id || id === stopped.current) return
    stopped.current = id
    void api(server).DELETE('/api/v1/playback/{session}', { params: { path: { session: id } }, keepalive: true })
  }

  function teardown() {
    hls.current?.destroy()
    hls.current = null
    stop(sessionRef.current?.session_id)
  }

  /** Starts (or restarts) playback at `at` seconds with the current choices; returns the new session. */
  async function open(at: number): Promise<PlaybackSession | null> {
    const run = ++generation.current
    setLoading(true)
    setError('')
    const previous = sessionRef.current
    teardown()
    let current: PlaybackSession
    try {
      capabilities.current ??= nativePlayer ? await nativePlayer.capabilities() : browserCapabilities()
      const image = previous?.subtitle_tracks.find((t) => t.index === subtitleRef.current)?.image
      const body = { capabilities: capabilities.current, start: at, audio_stream: audioRef.current, subtitle_stream: image ? subtitleRef.current : null, max_bitrate: qualityRef.current }
      const { download: dl, fileId: id } = latestProps.current
      current = await unwrap(
        dl
          ? api(server).POST('/api/v1/downloads/{id}/playback', { params: { path: { id: dl.id } }, body: { ...body, file: dl.file } })
          : api(server).POST('/api/v1/files/{id}/playback', { params: { path: { id: id ?? 0 } }, body }),
      )
    } catch (e) {
      if (run !== generation.current) return null
      setError((e as Error).message)
      setLoading(false)
      return null
    }
    if (run !== generation.current) {
      stop(current.session_id)
      return null
    }
    setSession(current)
    setAudioStream(current.audio_stream ?? null)
    if (!previous) {
      // First open: follow the user's subtitle preference (forced subtitles by default).
      const language = current.audio_tracks.find((t) => t.index === current.audio_stream)?.language
      setSubtitle(initialSubtitle(current.subtitle_tracks, language, entry(server)?.user ?? { subtitle_mode: 'forced' }))
    }
    setPosition(at)
    if (nativePlayer) {
      void playNative(current, at, run)
      return current
    }
    const element = media.current
    if (!element) return current
    const url = absolute(current.url, server)
    if (current.method === 'direct') {
      element.src = url
      element.addEventListener('loadedmetadata', () => (element.currentTime = at), { once: true })
    } else if (preferNativeHls(element)) {
      element.src = url
    } else {
      const { default: HlsPlayer } = await import('hls.js')
      if (run !== generation.current) return null
      const player = new HlsPlayer({ startPosition: 0, maxBufferLength: 30 })
      hls.current = player
      player.on(HlsPlayer.Events.ERROR, (_event, data) => {
        if (data.fatal) setError('Playback stopped: the stream couldn’t be read.')
      })
      player.loadSource(url)
      player.attachMedia(element)
    }
    element.play().catch(() => {})
    return current
  }

  /**
   * Android app: ExoPlayer plays the session above the web UI (it decodes what the web view can't).
   * Progress is saved as usual; closing it closes this player too.
   */
  async function playNative(current: PlaybackSession, at: number, run: number) {
    if (!nativePlayer) return
    const origin = current.method === 'direct' ? 0 : current.start
    const chosen = current.subtitle_tracks.find((t) => t.index === subtitleRef.current && t.url && !t.image)
    const listener = await nativePlayer.addListener('progress', ({ position }) => {
      setPosition(origin + position)
      void report()
    })
    try {
      const result = await nativePlayer.play({
        url: absolute(current.url, server),
        hls: current.method !== 'direct',
        start: current.method === 'direct' ? at : 0,
        title: latestProps.current.item?.title ?? latestProps.current.download?.title ?? '',
        subtitle: chosen?.url ? absolute(chosen.url, server) : undefined,
        subtitleLanguage: chosen?.language,
      })
      if (run !== generation.current) return
      setPosition(origin + result.position)
      if (result.error) {
        setLoading(false)
        setError(result.error)
        return
      }
      close()
    } finally {
      void listener.remove()
    }
  }

  /** The media element failed (bad stream, unsupported data): say so instead of sitting still. */
  function onMediaError() {
    const element = media.current
    if (!element?.error || !sessionRef.current) return
    setLoading(false)
    setError(sessionRef.current.method === 'direct' ? 'This browser couldn’t read the file.' : 'The converted stream couldn’t be read by this browser.')
  }

  /** Seeks inside what is ready, else restarts the conversion at that point. */
  function seek(target: number) {
    const element = media.current
    const current = sessionRef.current
    if (!element || !current) return
    target = Math.max(0, Math.min(current.duration || target, target))
    const local = target - offset()
    const ready = element.seekable.length ? element.seekable.end(element.seekable.length - 1) : 0
    // Apple's built-in player treats a growing playlist as live and jumps back after seeking
    // inside it: there, every seek starts a new session at the target (hls.js seeks fine).
    const growing = current.method !== 'direct' && !hls.current
    if (current.method === 'direct' || (!growing && local >= 0 && local <= ready)) {
      element.currentTime = local
      setPosition(target)
    } else {
      void open(target)
    }
    reveal()
  }

  async function report(force = false) {
    const { item: current, onProgress } = latestProps.current
    const total = sessionRef.current?.duration ?? 0
    if (!current || !total || (!force && Date.now() - lastReport.current < 10_000)) return
    lastReport.current = Date.now()
    const body = { position: positionRef.current, duration: total }
    const updated = await unwrap(api(server).PUT('/api/v1/items/{id}/progress', { params: { path: { id: current.id } }, body, keepalive: true }))
    onProgress?.(updated)
  }

  function onTime() {
    if (media.current) setPosition(offset() + media.current.currentTime)
    updateBuffered()
    void report()
  }
  function updateBuffered() {
    const element = media.current
    if (!element) return
    const ranges = Array.from({ length: element.buffered.length }, (_, i) => ({ start: element.buffered.start(i), end: element.buffered.end(i) }))
    setBuffered(bufferedRanges(ranges, offset(), sessionRef.current?.duration ?? 0))
  }
  function playNextOnce() {
    if (autoNext.current || !latestProps.current.next) return
    autoNext.current = true
    latestProps.current.next.play()
  }
  function onPlaying() {
    setLoading(false)
    setPaused(false)
    reveal()
  }
  function toggle() {
    const element = media.current
    if (!element) return
    if (element.paused) element.play().catch(() => {})
    else element.pause()
  }
  function toggleMute() {
    setMuted(!muted)
    remember('lithium-muted', !muted)
  }
  function changeVolume(value: number) {
    const clamped = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100
    setVolume(clamped)
    remember('lithium-volume', clamped)
    if (muted && clamped > 0) {
      setMuted(false)
      remember('lithium-muted', false)
    }
  }
  function changeSize(value: SubtitleSize) {
    setSize(value)
    remember('lithium-subtitle-size', value)
  }
  /** The whole page goes full screen: the next episode's player and the panels (portals) stay in it. */
  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen()
    else document.documentElement.requestFullscreen().catch(() => {})
  }
  function nextSubtitle() {
    const options = [null, ...(sessionRef.current?.subtitle_tracks.map((t) => t.index) ?? [])]
    chooseSubtitle(options[(options.indexOf(subtitleRef.current) + 1) % options.length] ?? null)
  }
  function chooseAudio(index: number) {
    if (index === audioRef.current) return
    setAudioStream(index)
    void open(positionRef.current)
  }
  function chooseSubtitle(index: number | null) {
    const tracks = sessionRef.current?.subtitle_tracks
    const wasImage = tracks?.find((t) => t.index === subtitleRef.current)?.image
    setSubtitle(index)
    const isImage = tracks?.find((t) => t.index === index)?.image
    // Image subtitles are drawn into the picture by the server; switching to or from them restarts.
    if (wasImage || isImage) void open(positionRef.current)
  }
  function chooseQuality(value: number | null) {
    if (value === qualityRef.current) return
    setQuality(value)
    void open(positionRef.current)
  }

  /** A subtitle was downloaded: restart where we are and show it. */
  async function subtitleAdded(language: string) {
    const current = await open(positionRef.current)
    const added = current?.subtitle_tracks.filter((t) => t.external && sameLanguage(t.language, language)).at(-1)
    if (added) chooseSubtitle(added.index)
  }

  /**
   * Shows the controls; they hide again after 3 s without input while playing, or after 5 s
   * paused (the pause screen then shows). Never while a panel is open.
   */
  function reveal() {
    setControlsVisible(true)
    clearTimeout(hideTimer.current)
    if (audioOnly) return
    hideTimer.current = setTimeout(
      () => {
        if (!panelRef.current && !findingRef.current) setControlsVisible(false)
      },
      pausedRef.current ? 5000 : 3000,
    )
  }
  function close() {
    void report(true)
    teardown()
    if (document.fullscreenElement) void document.exitFullscreen()
    latestProps.current.onClose?.()
  }
  function openPanel(next: Panel | null) {
    if (next && !panelRef.current) opener.current = document.activeElement
    setPanel(next)
  }
  function restoreFocus(event: Event) {
    event.preventDefault()
    const back = opener.current instanceof HTMLElement && root.current?.contains(opener.current) ? opener.current : root.current
    back?.focus()
    // The opener may be hidden by now (controls auto-hide): keys must still reach the player.
    if (document.activeElement !== back) root.current?.focus()
  }

  function run(action: PlayerAction) {
    const actions: Record<PlayerAction, () => void> = {
      toggle,
      back10: () => seek(positionRef.current - 10),
      forward30: () => seek(positionRef.current + 30),
      volumeUp: () => changeVolume((muted ? 0 : volume) + 0.1),
      volumeDown: () => changeVolume((muted ? 0 : volume) - 0.1),
      fullscreen: () => !audioOnly && fullscreen(),
      mute: toggleMute,
      nextSubtitle,
      info: () => openPanel(panelRef.current === 'info' ? null : 'info'),
      nextEpisode: () => next?.play(),
      closePanel: () => setPanel(null),
      close,
    }
    actions[action]()
  }
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    // Panels and the subtitle dialog render in portals: their keys aren't the player's.
    if (!(event.target instanceof Node) || !root.current?.contains(event.target)) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const state = { controlsVisible: controlsRef.current, tv: isTv(), panelOpen: !!panelRef.current }
    reveal()
    const action = playerAction(event.key, state)
    if (!action) return
    // Buttons click with Space; sliders move with arrows.
    if (event.key === ' ' && event.target instanceof HTMLButtonElement) return
    if (event.key.startsWith('Arrow') && event.target instanceof HTMLInputElement) return
    event.preventDefault()
    run(action)
  }

  // Unmount handlers see the latest functions (they read refs only).
  const unmount = useRef(() => {})
  unmount.current = () => {
    generation.current++
    clearTimeout(hideTimer.current)
    void report(true)
    teardown()
  }
  useEffect(() => {
    const start = item && item.position > 0 && !item.watched ? item.position : 0
    // Keys (Back, Space) reach the player at once, before its controls are ready.
    root.current?.focus()
    void open(start).then(() => root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus())
    return () => unmount.current()
    // Once per player: a new item or file mounts a new player.
  }, [])

  useEffect(() => {
    if (!media.current) return
    media.current.volume = volume
    media.current.muted = muted
  }, [volume, muted, session])

  useEffect(() => {
    const sync = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const mediaProps = {
    ref: (element: HTMLMediaElement | null) => {
      media.current = element
    },
    hidden: !!error,
    playsInline: true,
    crossOrigin: 'anonymous' as const,
    className: 'max-h-full w-full',
    onClick: toggle,
    onTimeUpdate: onTime,
    onPlaying,
    onWaiting: () => setLoading(true),
    onPlay: () => {
      setPaused(false)
      setEnded(false)
    },
    onPause: () => {
      setPaused(true)
      reveal()
      void report(true)
    },
    onProgress: updateBuffered,
    onEnded: () => {
      void report(true)
      setEnded(true)
      reveal()
      if (!cancelled) playNextOnce()
    },
    onError: onMediaError,
    children: textSubtitle?.url && (
      <track key={`${session?.session_id}-${textSubtitle.index}`} kind="subtitles" src={absolute(textSubtitle.url, server)} srcLang={textSubtitle.language ?? undefined} label="Subtitles" default />
    ),
  }

  return (
    <div
      ref={root}
      className={cn('fixed inset-0 z-50 flex flex-col bg-black', !controlsVisible && 'cursor-none')}
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${title}`}
      tabIndex={-1}
      onKeyDownCapture={onKey}
      onPointerMove={reveal}
      onFocus={reveal}
    >
      <style>{`video::cue { font-size: ${subtitleSizes[size]}; line-height: 1.35; background: rgb(0 0 0 / 0.65); color: #fff; }
.player-range { appearance: none; background: transparent; height: 1.5rem; cursor: pointer; }
.player-range::-webkit-slider-runnable-track { height: 4px; background: transparent; }
.player-range::-webkit-slider-thumb { appearance: none; width: 16px; height: 16px; margin-top: -6px; border-radius: 9999px; background: var(--primary); }
.player-range::-moz-range-track { height: 4px; background: transparent; }
.player-range::-moz-range-thumb { width: 16px; height: 16px; border: 0; border-radius: 9999px; background: var(--primary); }
.player-range:focus-visible { outline: none; }
.player-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px var(--ring); }
.player-range:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 4px var(--ring); }`}</style>
      <div className="relative grid flex-1 place-items-center">
        {error && (
          <div className="flex max-w-md flex-col items-center gap-6 px-6 text-center" role="alert">
            <div>
              <p className="text-lg font-medium">This can’t play right now.</p>
              <p className="mt-2 text-white/70">{error}</p>
            </div>
            <div className="flex gap-3">
              <Button data-autofocus onClick={() => void open(positionRef.current)}>
                Try again
              </Button>
              <Button variant="secondary" onClick={close}>
                Back
              </Button>
            </div>
          </div>
        )}
        {audioOnly ? <audio {...mediaProps} /> : <video {...mediaProps} />}
        {loading && !error && (
          <div className="pointer-events-none absolute grid place-items-center" aria-live="polite">
            <span className="size-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />
            <span className="sr-only">Loading</span>
          </div>
        )}
      </div>

      {paused && !controlsVisible && !loading && !error && session && !audioOnly && (
        <PauseOverlay title={title} subtitle={meta?.subtitle} overview={meta?.overview ?? item?.overview} />
      )}

      {error ? (
        <div className="absolute inset-x-0 top-0 z-10 flex px-6 pt-5">
          <Button variant="ghost" size="icon-lg" aria-label="Close player" onClick={close}>
            <X className="size-6" />
          </Button>
        </div>
      ) : (
        <Controls
          visible={controlsVisible}
          title={title}
          subtitle={meta?.subtitle}
          poster={meta?.poster ?? item?.poster_url}
          server={server}
          fileId={download ? undefined : fileId}
          audioOnly={audioOnly}
          paused={paused}
          position={position}
          duration={duration}
          buffered={buffered}
          volume={volume}
          muted={muted}
          fullscreen={isFullscreen}
          onClose={close}
          onSeek={seek}
          onToggle={toggle}
          onNext={next?.play}
          onEpisodes={episodes ? () => openPanel('episodes') : undefined}
          onSettings={() => openPanel('settings')}
          onInfo={() => openPanel('info')}
          onVolume={changeVolume}
          onMute={toggleMute}
          onFullscreen={fullscreen}
        />
      )}

      {skip && !error && <SkipButton label={skip.label} onSkip={skip.onSkip} />}
      {upNextVisible && next && (
        <UpNext next={{ ...next, play: playNextOnce }} counting={!cancelled && !paused} onCancel={cancelled || ended ? undefined : () => setCancelled(true)} />
      )}

      <SettingsPanel
        open={panel === 'settings'}
        onOpenChange={(open) => setPanel(open ? 'settings' : null)}
        session={session}
        audioOnly={audioOnly}
        audio={audioStream}
        subtitle={subtitle}
        quality={quality}
        size={size}
        onAudio={chooseAudio}
        onSubtitle={chooseSubtitle}
        onQuality={chooseQuality}
        onSize={changeSize}
        onCloseAutoFocus={restoreFocus}
        onFind={
          canFind
            ? () => {
                setPanel(null)
                setFinding(true)
              }
            : undefined
        }
      />
      <StreamInfo
        open={panel === 'info'}
        onOpenChange={(open) => setPanel(open ? 'info' : null)}
        session={session}
        server={server}
        fileId={download ? undefined : fileId}
        size={item?.files.find((f) => f.id === fileId)?.size}
        quality={qualities.find((q) => q.value === quality)?.label ?? 'Original'}
        onCloseAutoFocus={restoreFocus}
      />
      {episodes && <EpisodeList open={panel === 'episodes'} onOpenChange={(open) => setPanel(open ? 'episodes' : null)} episodes={episodes} onCloseAutoFocus={restoreFocus} />}
      {canFind && fileId != null && <SubtitleSearch server={server ?? undefined} open={finding} onOpenChange={setFinding} fileId={fileId} onAdded={(language) => void subtitleAdded(language)} />}
    </div>
  )
}
