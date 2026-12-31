import { holdLayout, volumeOnDevice } from '@/lib/phone'
import { startsGesture, usePinch } from '@/hooks/useTrackpad'
import { voice, voiceVolume } from '@/lib/voice'
import type { Schemas } from '@lithium/api-client'
import { BACK_STEP, bufferedRanges, type Capabilities, FORWARD_STEP, initialSubtitle, QUIET_MS, isSubtitleSize, loadWatch, qualities, SCRUB_SETTLE_MS, sameLanguage, skipAt, type SkipTally, skipTally, type SubtitleSize, syncNotice, episodeDone, trackLabel, unwrap, upNextAt, languageName } from '@lithium/core'
import type Hls from 'hls.js'
import { AudioLines, Captions, Cast, FastForward, Gauge, Info, Maximize, Music, Pause, Play, RotateCcw, RotateCw, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import CastButton, { castPickerOpen } from '@/components/CastButton'
import AppPicker from '@/components/AppPicker'
import Controls from '@/components/player/Controls'
import MusicBar, { type MusicBarProps } from '@/components/player/MusicBar'
import NowPlaying, { type NowPlayingProps } from '@/components/player/NowPlaying'
import { openNowPlaying } from '@/lib/nowPlaying'
import { sleepGain, sleepTimer } from '@/lib/sleepTimer'
import EpisodeList from '@/components/player/EpisodeList'
import PauseOverlay from '@/components/player/PauseOverlay'
import SettingsPanel, { subtitleSizes } from '@/components/player/SettingsPanel'
import SkipBubble from '@/components/player/SkipBubble'
import SkipButton from '@/components/player/SkipButton'
import StreamInfo from '@/components/player/StreamInfo'
import type { PlayerEpisodes, PlayerMarkers, PlayerMeta, PlayerNext } from '@/components/player/types'
import PostPlay from '@/components/player/PostPlay'
import UpNext from '@/components/player/UpNext'
import SubtitleSearch from '@/components/SubtitleSearch'
import TileBadge from '@/components/TileBadge'
import { Button } from '@/components/ui/button'
import { useArtworkTheme } from '@/hooks/useArtworkTheme'
import { browserCapabilities } from '@/lib/capabilities'
import { type CastControl, type CastQueue, type Incoming, REPORT_EVERY, reportDue } from '@/lib/cast'
import { useMediaSession } from '@/lib/mediaSession'
import { type PaletteItem, usePaletteCommands } from '@/lib/commandPalette'
import { nativePlayer, playsNatively } from '@/lib/nativePlayer'
import { type PlayerInfo, playerDiagnostics, recordPlayer } from '@/lib/diagnosticsLog'
import { type PlayerAction, playerAction } from '@/lib/playerKeys'
import { showOnly } from '@/lib/textTracks'
import { ApiError, failureKind, GIVE_UP_MS, gainSplit, RECONNECT_SHOWN_MS, higherQuality, lowerQuality, retryable, retryDelay, reopenDelay, reopenNow, cacheTrusted, STALL_MS, STEADY_MS, timeAgo, tooSlow, aheadOf, endWait, type Wait, waitKind } from '@lithium/core'
import { onComeback } from '@/lib/reachability'
import { toast } from 'sonner'
import { audioDetails, audioFormat } from '@/components/title/TrackList'
import { ServerImg } from '@/lib/image'
import { readyLeaf } from '@/lib/offline/catalog'
import { localSession, LOCAL_SESSION } from '@/lib/offline/player'
import { queueProgress, unreachable } from '@/lib/offline/progress'
import { noteWatchState } from '@/lib/watchState'
import { giveAudio, takeAudio } from '@/lib/audioPool'
import { applyCurve, attached, setLevel, type Curve, curveFor, type Equalizer, equalizerChoice, equalizers, loadEqualizer, MAX_GAIN, OFF, serverCurve } from '@/lib/equalizer'
import { fadeIn, fadeOut, fadeOutVideo } from '@/lib/fader'
import { slowDown, slowing, speedUp } from '@/lib/turntable'
import { versionLabel } from '@/lib/sources'
import { REACT } from '@/visualizers/covers/manifest'
import { optionOf } from '@/visualizers/options'
import { claimNextUp, fromStart, heldWhole, keepPlayed, peekNextUp, wholeConverted, wholeSong } from '@/lib/nextUp'
import { appleMobile } from '@/lib/capabilities'
import { useSubtitleTiming } from '@/lib/subtitleTiming'
import { absolute, activeKey, api, entry } from '@/lib/servers'
import { readAheadUrl, stopReadAhead, streamState } from '@/lib/readAhead'
import { useSubtitleUrl } from '@/lib/subtitleUrl'
import { session as userSession } from '@/lib/session'
import { assistantInfo, assistantReady } from '@/lib/assistant'
import { useEvents } from '@/lib/events'
import { useTogetherSync } from '@/lib/together'
import { localChanged } from '@/lib/userSync'
import { STREAM_STEPS } from '@/lib/stream'
import { isTv, onTv } from '@/lib/tv'
import { isPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'
import { dockedBar } from '@/lib/floatingUi'

type PlaybackSession = Schemas['PlaybackSession']
type Props = {
  item?: Schemas['ItemDetail']
  fileId?: number
  /** A streaming library's title: played by its item (`/items/{id}/playback`), not a file. */
  streams?: boolean
  /** Chosen before playing ("Play with…"): the audio track, the subtitles (`null`: off), the quality; or the server's file rather than this device's copy. */
  initial?: { audio?: number | null; subtitle?: number | null; subtitleImage?: boolean; quality?: number | null; fromServer?: boolean }
  /** `audio`: the file is music, played in the music bar. */
  download?: { id: number; title: string; file?: number; audio?: boolean }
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
  /** Opened by "Up next", the end screen or Skip credits: the controls stay hidden as it starts. */
  quiet?: boolean
  markers?: PlayerMarkers
  /** Music: the track before this one in the queue. */
  previous?: () => void
  /** Music: the queue this track plays in, handed to a speaker by "Play on…". */
  castQueue?: CastQueue
  /** Music: load without playing (a queue restored after a restart). */
  startPaused?: boolean
  /** Music: follows play and pause, for the track rows. */
  onPausedChange?: (paused: boolean) => void
  /** Music: set to this player's play/pause, so track rows can pause it. */
  toggleRef?: { current: (() => void) | null }
  /** The queue's video: shown small in the bar, playing on, rather than full screen. */
  minimized?: boolean
  /** The queue's video: closing puts it in the bar (`minimized`), playing on, rather than stopping it. */
  onMinimize?: () => void
  /** Minimized: opens the full player again. */
  onExpand?: () => void
  /** The queue: what happens at the end (in place of "Up next"). */
  onEnded?: () => void
  /** Music: the queue entry this plays, to take its song if it was prepared ahead (see `nextUp`). */
  nextUpKey?: string
  /** Music, at the end: plays the next song on in this element (see `continueIn`); true when it did. */
  continueIn?: (element: HTMLAudioElement) => boolean
  /** Seconds this song's (or video's sound) end overlaps the next (a crossfade); none by default. A video's picture stays to its end. */
  crossfade?: number
  /** Music: the queue moved on early, at the start of a crossfade of these seconds. */
  onCrossfade?: (seconds: number) => void
  /** Music: seconds this song rises from silence (the second half of a crossfade). */
  fadeIn?: number
  /** Music: where the song starts, asked once as it opens (a restored queue); from the start otherwise. */
  resumeAt?: () => number | undefined
  /** Music: the volume leveling gain (dB) for this song (see `levelGain`); none by default. */
  gain?: number
  /** Music: where the song is, as it plays. */
  onPosition?: (seconds: number) => void
  /** Music: what tells one play from the next in the queue. */
  songKey?: string
  /** Music: given what the full-screen player shows, at each change; that player is then the caller's (one for every song). */
  onSong?: (song: NowPlayingProps) => void
  /** The queue's buttons (repeat, shuffle, the queue panel), in the bar or the controls. */
  actions?: ReactNode
  /** Cast to this screen: plays through the grant as the caster, and reports state instead of progress. */
  cast?: Incoming
  /** Cast mode: set to this player's handler of the caster's commands. */
  controlRef?: { current: ((command: CastControl) => void) | null }
}

type Panel = 'settings' | 'info' | 'episodes'

/** A value remembered on this device; the fallback when storage is unavailable or holds something else. */
export function remembered<T>(key: string, fallback: T, valid: (value: unknown) => value is T): T {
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
export const isVolume = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1
export const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean'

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
/** Seconds from a song's end within which a stopped clock counts as its end (see `watchEnd`). */
const END_SLACK = 1.5
/** How long that clock must stay still. */
const END_STALL_MS = 2000
/** Seconds before its end a song gives way to the next on iPhone and iPad (`timeupdate` comes about every 0.25 s). */
const HAND_OVER_EARLY = 0.3

/**
 * hls.js tuned for bad networks: about 10 minutes loaded ahead (a tunnel plays on from it), capped
 * by size on phones and TVs; failed loads retried with growing waits, including when no answer came
 * at all (hls.js otherwise retries those only when the device says it's offline); waits that match
 * the server's (it holds a playlist up to 20 s while a conversion starts).
 */
function hlsConfig() {
  const small = onTv() || appleMobile || isPhone()
  const retry = (times: number) => ({
    maxNumRetry: times,
    retryDelayMs: 1000,
    maxRetryDelayMs: 8000,
    backoff: 'exponential' as const,
    shouldRetry: (_config: unknown, count: number, timeout: boolean, response?: { code?: number }) => count < times && (timeout || retryable(response?.code)),
  })
  const policy = (firstByte: number, load: number, times: number) => ({ default: { maxTimeToFirstByteMs: firstByte, maxLoadTimeMs: load, timeoutRetry: retry(times), errorRetry: retry(times) } })
  return {
    startPosition: 0,
    maxBufferLength: 600,
    maxMaxBufferLength: 600,
    maxBufferSize: (small ? 150 : 600) * 1000 * 1000,
    backBufferLength: 60,
    fragLoadPolicy: policy(20_000, 120_000, 6),
    playlistLoadPolicy: policy(25_000, 30_000, 4),
    manifestLoadPolicy: policy(25_000, 30_000, 4),
  }
}

function preferNativeHls(element: HTMLMediaElement) {
  const native = element.canPlayType('application/vnd.apple.mpegurl') !== ''
  return native && (navigator.vendor.includes('Apple') || !('MediaSource' in window || 'ManagedMediaSource' in window))
}

/**
 * Plays a library file, or a download while it downloads: the server decides per this browser
 * (direct play, direct stream or transcode), the player follows with native playback or HLS, and
 * offers audio, subtitle and quality choices. Progress is only kept for library items.
 */
/** The music's share of its volume while a voice command is heard. */
const DUCKED = 0.12


/** Trackpad pixels per 5 s of scrubbing. */
const SCRUB_PX = 40
export default function MediaPlayer(props: Props) {
  const { item, fileId, download, meta, episodes, next, quiet } = props
  const latestProps = useRef(props)
  latestProps.current = props
  const [server] = useState(() => props.server ?? activeKey())
  // The playing title's colours, even after Up next or the episode list switches episodes. A
  // song's are QueuePlayer's, which stays mounted from one song to the next.
  useArtworkTheme(item?.kind === 'track' ? undefined : item?.colors)
  // A video keeps the layout while it plays: a phone turned on its side would swap the page under it, closing it.
  const song = item?.kind === 'track'
  useEffect(() => (song ? undefined : holdLayout()), [song])

  const root = useRef<HTMLDivElement>(null)
  const media = useRef<HTMLMediaElement | null>(null)
  const [session, setSession, sessionRef] = useLive<PlaybackSession | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  /** A stream starting: what it is doing ("Finding a source…"). */
  const [streamStep, setStreamStep] = useState('')
  useEvents((event) => {
    if (!props.streams || event.type !== 'item.stream' || event.data?.item_id !== item?.id) return
    if (event.server && server && event.server !== server) return
    setStreamStep(STREAM_STEPS[event.data?.state as string] ?? '')
  })
  const [paused, setPaused, pausedRef] = useLive(true)
  const [volume, setVolume] = useState(() => remembered('lithium-volume', 1, isVolume))
  const [muted, setMuted] = useState(() => remembered('lithium-muted', false, isBoolean))
  // What a fade-in rises to, read as it goes (the person may change it meanwhile).
  const volumeRef = useRef(volume)
  volumeRef.current = volume
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const [size, setSize] = useState(() => remembered<SubtitleSize>('lithium-subtitle-size', 'medium', isSubtitleSize))
  /** Position in the file (seconds), whatever the session's start. */
  const [position, setPosition, positionRef] = useLive(0)
  const [buffered, setBuffered] = useState<{ start: number; end: number }[]>([])
  const [controlsVisible, setControlsVisible, controlsRef] = useLive(!quiet)
  /** What a touch on the video does, decided as it starts (moving the finger already shows the controls). */
  const tap = useRef<'show' | 'hide' | null>(null)
  const [panel, setPanel, panelRef] = useLive<Panel | null>(null)
  /** Focus before a panel opened, to go back to on close. */
  const opener = useRef<Element | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(() => !!document.fullscreenElement)
  /** "Up next" was dismissed; and the episode played to its end. */
  const [cancelled, setCancelled] = useState(false)
  const [ended, setEnded] = useState(false)
  /** The post-play screen (an episode done, the next one a click away); counting at the natural end only. */
  const [postPlay, setPostPlay] = useState<{ counting: boolean } | null>(null)
  /** The next episode was started by the countdown or the end, so only once. */
  const autoNext = useRef(false)
  const [audioStream, setAudioStream, audioRef] = useLive<number | null>(props.initial?.audio ?? null)
  const [subtitle, setSubtitle, subtitleRef] = useLive<number | null>(props.initial?.subtitle ?? null)
  const [quality, setQuality, qualityRef] = useLive<number | null>(props.initial?.quality ?? null)
  /** How the media plays, for issue reports. */
  const engine = useRef<PlayerInfo['engine']>('video')
  const [finding, setFinding, findingRef] = useLive(false)
  /** Cast mode: "Cast from …" shows for a few seconds. */
  const [castFrom, setCastFrom] = useState(!!props.cast)
  const audioOnly = item?.kind === 'track' || !!download?.audio
  // A song prepared ahead (its session started, its opening buffered): taken at the first open.
  const [prepared] = useState(() => (audioOnly && props.nextUpKey ? peekNextUp(props.nextUpKey) : null))
  // Music plays in an element this player owns: the prepared one, or a new one. At a crossfade it
  // leaves with the fader and keeps playing after this player is gone.
  const [audioElement] = useState(() => (audioOnly ? (prepared?.element ?? takeAudio()) : null))
  // Music plays through the person's equalizer on this server: its curve for this song's genres.
  const eqs = equalizers.use()
  // Its volume leveling: through that chain here; on an iPhone (no chain when locked) and for a
  // boost on a TV, converted in by the server (`gain_db`); a cut on a TV, ExoPlayer's volume.
  const leveling = appleMobile ? { volume: 1, server: props.gain ?? 0 } : gainSplit(props.gain ?? 0, !playsNatively(audioOnly))
  const songCardId = useId()
  useEffect(() => {
    if (!audioElement || !server) return
    loadEqualizer(server)
    const curve = curveFor(eqs[server] ?? OFF, item?.genres ?? [], item?.family_genres ?? [])
    applyCurve(audioElement, { ...curve, preamp: curve.preamp + (props.gain ?? 0) - leveling.server })
  }, [eqs, item?.id, props.gain])
  /** An iPhone or iPad: the curve the server converts this song through, as text, and the one it plays with. */
  const sound = JSON.stringify(audioOnly && server && item ? serverCurve(server, item) : null)
  const playsWith = useRef<string | null>(null)
  // The equalizer changed: the song goes on through the new curve, once it stops changing (a slider moves a lot).
  useEffect(() => {
    if (playsWith.current === null || playsWith.current === sound) return
    const later = setTimeout(() => {
      const paused = media.current?.paused ?? false
      void open(positionRef.current).then((next) => next && paused && media.current?.pause())
    }, 500)
    return () => clearTimeout(later)
  }, [sound, session])
  /** Handed to the fader: its session stops when the fade ends, not with this player. */
  const handedOff = useRef(false)
  /** Rising from silence: the volume follows the fade, not the volume control. */
  const fadingIn = useRef(false)
  const title = meta?.title ?? item?.title ?? download?.title ?? ''
  /** Subtitle search works on library files. */
  const canFind = fileId != null && !download

  // Before the stream says, the file's known length (no 0:00 flash when a song starts).
  const duration = session?.duration ?? item?.length ?? 0
  // Watch together: a group on this title drives play, pause and position (see `lib/together`).
  const group = useTogetherSync(server, download ? undefined : item?.id, {
    play: () => void media.current?.play().catch(() => {}),
    pause: () => media.current?.pause(),
    seek: (seconds) => seek(seconds, true),
    paused: () => media.current?.paused ?? true,
    position: () => positionRef.current,
  })
  // The keyboard's media keys, headphones and the system's Now Playing drive this player.
  useMediaSession(
    session && !error
      ? {
          title,
          subtitle: meta?.subtitle,
          // Both or neither: the subtitle names them together.
          ...(meta?.artist && meta.album && { artist: meta.artist.name, album: meta.album.name }),
          poster: meta?.poster ?? item?.poster_url,
          server: server ?? undefined,
          paused,
          position,
          duration,
          toggle,
          playing: () => !!media.current && !media.current.paused && !slowing(media.current),
          seek,
          skip: skipBy,
          next: next ? () => next.play() : undefined,
          previous: props.previous,
          stop: close,
          // Downloads and previews aren't library items: other apps can't take them over.
          ref: item && server && !download ? `s-${server}-${item.id}` : undefined,
          kind: audioOnly ? 'music' : 'video',
          volume: muted ? 0 : volume,
          setVolume: changeVolume,
        }
      : null,
  )
  // What issue reports say about this player; gone with it.
  const [diagnosticsElement] = useState(() => () => media.current)
  useEffect(() => {
    playerDiagnostics.set({
      item: item ? { id: item.id, kind: item.kind, title: item.title } : null,
      engine: engine.current,
      session: session && { id: session.session_id, method: session.method, reasons: session.reasons, start: session.start, duration: session.duration ?? null, audio: audioStream, subtitle },
      quality,
      error,
      paused,
      position: () => positionRef.current,
      element: diagnosticsElement,
    })
  }, [item, session, audioStream, subtitle, quality, error, paused])
  useEffect(() => () => playerDiagnostics.set((now) => (now?.element === diagnosticsElement ? null : now)), [])
  useEffect(() => {
    if (session) recordPlayer(paused ? 'pause' : 'play', { position: Math.round(positionRef.current) })
  }, [paused])
  useEffect(() => {
    if (error) recordPlayer('player-error', { message: error })
  }, [error])
  // Back in front: the sound may have been paused or started meanwhile (a call, the lock screen)
  // without this page hearing it, asleep. Play / Pause here and on the lock screen follow the sound again.
  useEffect(() => {
    const awake = () => {
      const element = media.current
      if (document.visibilityState !== 'visible' || !element || element.paused === pausedRef.current) return
      setPaused(element.paused)
      latestProps.current.onPausedChange?.(element.paused)
    }
    document.addEventListener('visibilitychange', awake)
    return () => document.removeEventListener('visibilitychange', awake)
  }, [])
  useEffect(() => {
    if (session) recordPlayer('tracks', { audio: audioStream, subtitle, quality })
  }, [audioStream, subtitle, quality])

  const textSubtitle = session?.subtitle_tracks.find((t) => t.index === subtitle && !t.image) ?? null
  const timing = useSubtitleTiming(server ?? undefined, session?.session_id, audioOnly ? null : textSubtitle)
  const subtitleUrl = useSubtitleUrl(!textSubtitle?.url ? null : session?.session_id === LOCAL_SESSION ? textSubtitle.url : absolute(textSubtitle.url, server) + (timing.version ? `?v=${timing.version}` : ''), session?.session_id === LOCAL_SESSION, () => positionRef.current)
  // The intro and credits the server found in the file (a caller may know them instead).
  const markers = props.markers ?? session?.markers ?? undefined
  const upNextVisible = !audioOnly && !props.onEnded && !!next && duration > 0 && !error && (ended || (!cancelled && position >= upNextAt(duration, markers?.credits?.start)))
  const postPlays = !audioOnly && !props.onEnded && !!next && !error
  const skipTo = skipAt(position, markers, upNextVisible)
  const skip = skipTo && { label: skipTo.label, onSkip: () => (skipTo.to !== 'next' ? skipPast(skipTo.to) : next ? next.play() : close()) }
  /** Skip intro or credits: jumps without bringing up the controls (the picture is what's wanted), keys still on the player. */
  function skipPast(to: number) {
    seek(to, true)
    // The player keeps the keys (Skip goes away); taking the focus shows the controls, so it comes first.
    root.current?.focus({ preventScroll: true })
    clearTimeout(hideTimer.current)
    setControlsVisible(false)
  }

  const hls = useRef<Hls | null>(null)
  // The chosen subtitle's <track>: shown once it is in the video, even where `default` isn't applied (Firefox,
  // for a track added after the first), and turned off before it leaves: Firefox keeps drawing the cue of a
  // showing track that is removed.
  const showTrack = useCallback((element: HTMLTrackElement) => {
    // Its parent, not `media`: a child's ref is set before its parent's.
    const video = element.parentElement
    if (video instanceof HTMLMediaElement) showOnly(video, element.track)
    return () => {
      element.track.mode = 'disabled'
    }
  }, [])
  const lastReport = useRef(0)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** The ⟲ / ⟳ skips in a row, shown in the skip bubble until 800 ms after the last one. */
  const [skipped, setSkipped] = useState<SkipTally | null>(null)
  const skippedRef = useRef<SkipTally | null>(null)
  const skipTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** Until when playing again (after a skip with the controls hidden) leaves them hidden. */
  // Until then, the stream opening (or reopened by a skip) doesn't bring up hidden controls.
  const [quietAtStart] = useState(() => (quiet ? Date.now() + QUIET_MS : 0))
  const quietUntil = useRef(quietAtStart)
  const capabilities = useRef<Capabilities | null>(null)
  /** The original file failed to decode once: conversions from then on. */
  const convertInstead = useRef(false)
  /** Since when the player can't get data from the server (0: it can); the retries so far; the next one. */
  const troubleSince = useRef(0)
  /** When the server first failed to answer, in this run of failures (see `outOfReach`). */
  const unreachableSince = useRef(0)
  const attempt = useRef(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** Trying to reach the server again while what was buffered plays: said so, not an error. */
  const [reconnecting, setReconnecting] = useState(false)
  /** The quality is the player's to choose (the person left it on Auto): it lowers it on a slow connection. */
  const autoQuality = useRef(props.initial?.quality == null)
  /** When playback ran dry lately with the server answering (a slow connection), and since when it plays smoothly. */
  const stallTimes = useRef<number[]>([])
  const smoothSince = useRef(0)
  /** Playback has started since the last open (a stall before that is the start's own loading). */
  const started = useRef(false)
  /** This song held whole in memory (for its session): it plays on from there if the connection drops. */
  const whole = useRef<{ session: string; url: string } | null>(null)
  /** The file was found unreadable once since it last played: tried again once before converting it. */
  const decodeRetried = useRef(false)
  /** hls.js stopped loading after a failure: retried until it loads again, even while the buffer plays. */
  const loadStopped = useRef(false)
  /** When the last open asked for its stream: the log says how long it took to sound (a slow start's report). */
  const openedAt = useRef(0)
  /** This device's copy didn't play here: the server's file instead, from where it stopped. */
  const skipLocal = useRef(!!props.initial?.fromServer)
  /** The server was lost mid-play (a tunnel) while its copy finished downloading: the copy plays on. */
  const lostServer = useRef(false)
  /** The iPhone app: its player opened this stream before the conversion was finished, and it's finished now. */
  const stale = useRef(false)
  /** Playback waiting for data from the server: checked after a few seconds (see `onWaiting`). */
  const stall = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** The wait for data in progress, told to the server once it ends (`lib waits`: the Logs page shows it). */
  const wait = useRef<Wait | null>(null)
  const endWatch = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** This song's end was handled (by `ended`, or by the clock stopping just before it). */
  const finished = useRef(false)
  /** Last session told to stop, so closing and unmounting stop it only once. */
  const stopped = useRef<string | null>(null)
  /** Bumped by every open and by unmounting: an open that finishes after a newer one stops its session. */
  const generation = useRef(0)
  /** When hls.js asked for the segment now on its way (0: none is). */
  const segmentSince = useRef(0)
  /** A stream was asked for and hasn't been answered: nothing else opens one meanwhile. */
  const opening = useRef(false)
  /** What hls.js knows of the connection's speed, in bits/s (0: nothing yet). */
  const speed = useRef((): number => 0)
  /** The stream plays through the iPhone's read-ahead cache. */
  const cached = useRef(false)
  /** Streams opened in a row that never played (`reopenDelay`, `cacheTrusted`). */
  const failedOpens = useRef(0)
  /** The video element, still here as the player unmounts (React clears `media` first). */
  const video = useRef<HTMLMediaElement | null>(null)

  const offset = () => (sessionRef.current?.method === 'direct' ? 0 : (sessionRef.current?.start ?? 0))

  /** The wait in progress ended (played again, or the stream reopened): the server logs it. A video's only. */
  function endOfWait(reopened: boolean) {
    const current = wait.current
    wait.current = null
    const session = sessionRef.current
    if (!current || !session || session.session_id === LOCAL_SESSION || audioOnly) return
    const report = endWait(current, Date.now(), reopened)
    if (!report) return
    const url = absolute(`/api/v1/playback/${encodeURIComponent(session.session_id)}/waits`, server)
    void fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report), keepalive: true }).catch(() => {})
  }

  function stop(id: string | undefined) {
    // A copy played from this device has no session on the server.
    if (!id || id === stopped.current || id === LOCAL_SESSION) return
    stopped.current = id
    stopReadAhead(id)
    // Offline (switching to this device's copy), the server never hears it: its sessions expire.
    void api(server).DELETE('/api/v1/playback/{session}', { params: { path: { session: id } }, keepalive: true }).catch(() => {})
  }

  function teardown() {
    hls.current?.destroy()
    hls.current = null
    stop(sessionRef.current?.session_id)
  }

  /** Starts (or restarts) playback at `at` seconds with the current choices; returns the new session. */
  async function open(at: number): Promise<PlaybackSession | null> {
    const run = ++generation.current
    // Reopened while waiting: that wait is told, with the session it waited on.
    if (wait.current) endOfWait(true)
    openedAt.current = performance.now()
    setLoading(true)
    setError('')
    const previous = sessionRef.current
    opening.current = true
    teardown()
    let current: PlaybackSession
    try {
      capabilities.current ??= playsNatively(audioOnly) ? await nativePlayer!.capabilities() : browserCapabilities()
      // Image subtitles are drawn in by the server: asked for at once when chosen before playing.
      const image = previous ? previous.subtitle_tracks.find((t) => t.index === subtitleRef.current)?.image : latestProps.current.initial?.subtitleImage
      const body = { capabilities: capabilities.current, start: at, audio_stream: audioRef.current, subtitle_stream: image ? subtitleRef.current : null, max_bitrate: qualityRef.current, gain_db: leveling.server || null }
      const { download: dl, fileId: id, streams, item: streamed, cast } = latestProps.current
      // The song prepared ahead: its session, its element already buffering.
      const ready = prepared && !previous && at === 0 ? prepared : null
      // Its element is this player's in any case (held until claimed: see `onePlaying`).
      if (prepared) {
        claimNextUp(prepared.key)
        prepared.element.muted = mutedRef.current
      }
      // A title kept on this device always plays from its copy (the app's local server), online or not.
      const local = ready || skipLocal.current ? null : !cast && !dl && !streams && streamed ? await localSession(server ?? activeKey() ?? '', streamed.id) : null
      // The person's equalizer and leveling go with the request there: known first (3 s at most), or the song would start twice.
      const converts = appleMobile && audioOnly && server && streamed && !ready && !local
      if (converts) {
        // Then a tick, for `gain` to be rendered with them.
        await Promise.race([loadEqualizer(server).then(() => new Promise((resolve) => setTimeout(resolve))), new Promise((resolve) => setTimeout(resolve, 3000))])
        body.gain_db = latestProps.current.gain || null
      }
      const curve = converts ? serverCurve(server, streamed) : (ready?.curve ?? null)
      // This device's copy plays as it is: the curve doesn't apply, so a new one doesn't restart it.
      playsWith.current = local || ready?.session.session_id === LOCAL_SESSION ? null : JSON.stringify(curve)
      // The server waits up to 20 s for a conversion's first part: a request that hangs longer is lost.
      // A streaming library's title is different: the server may try several releases for minutes.
      const signal = streams ? undefined : AbortSignal.timeout(30_000)
      current = ready ? ready.session : local ?? await unwrap(
        cast
          ? api(server).POST('/api/v1/cast/grants/{grant}/playback', { params: { path: { grant: cast.grant } }, body, signal })
          : dl
            ? api(server).POST('/api/v1/downloads/{id}/playback', { params: { path: { id: dl.id } }, body: { ...body, file: dl.file }, signal })
            : streams && streamed
              ? api(server).POST('/api/v1/items/{id}/playback', { params: { path: { id: streamed.id } }, body, signal })
              : api(server).POST('/api/v1/files/{id}/playback', { params: { path: { id: id ?? 0 } }, body: { ...body, equalizer: curve }, signal }),
      )
    } catch (e) {
      if (run !== generation.current) return null
      opening.current = false
      // Out of reach, timed out, or the server busy: tried again, with growing waits, for a while.
      // A streaming library's title already tried its releases on the server: its refusal is the answer.
      const status = e instanceof ApiError ? e.status : 0
      if ((latestProps.current.streams ? status === 0 : retryable(status)) && stillTrying()) {
        recordPlayer('open-retry', { message: (e as Error).message, attempt: attempt.current })
        if (status === 0) outOfReach()
        clearTimeout(retryTimer.current)
        retryTimer.current = setTimeout(() => run === generation.current && void open(at), retryDelay(attempt.current++))
        return null
      }
      giveUp((e as Error).message)
      return null
    }
    if (run !== generation.current) {
      stop(current.session_id)
      return null
    }
    opening.current = false
    setSession(current)
    started.current = false
    cached.current = false
    loadStopped.current = false
    setAudioStream(current.audio_stream ?? null)
    if (!previous) {
      // First open: follow the user's subtitle preference (forced subtitles by default).
      // The caster's choice when casting from a player; else the user's subtitle preference (forced by default).
      const language = current.audio_tracks.find((t) => t.index === current.audio_stream)?.language
      const initial = latestProps.current.initial
      const chosen = latestProps.current.cast?.subtitle_stream ?? (initial && 'subtitle' in initial ? initial.subtitle : undefined)
      setSubtitle(chosen !== undefined ? chosen : initialSubtitle(current.subtitle_tracks, language, entry(server)?.user ?? { subtitle_mode: 'forced' }))
    }
    setPosition(at)
    recordPlayer('session', { method: current.method, reasons: current.reasons, start: at, ms: Math.round(performance.now() - openedAt.current) })
    if (playsNatively(audioOnly)) {
      engine.current = 'exoplayer'
      void playNative(current, at, run)
      return current
    }
    const element = media.current
    if (!element) return current
    const url = current.session_id === LOCAL_SESSION ? current.url : absolute(current.url, server)
    if (current === prepared?.session) {
      // Already set and buffering: it plays now (from the start, if it played before and stopped;
      // one continued in the element of the song before is already playing).
      if (element.paused && element.currentTime > 0) element.currentTime = 0
      // Continued in the element of the song before, it plays already: no `play` event comes to say so
      // (the lock screen would show Play).
      if (!element.paused) {
        setPaused(false)
        setLoading(false)
        latestProps.current.onPausedChange?.(false)
      }
    } else if (current.method === 'direct') {
      engine.current = 'video'
      element.src = url
      element.addEventListener('loadedmetadata', () => (element.currentTime = at), { once: true })
      // A song streams at once, and is loaded whole meanwhile (see `recover`).
      if (audioOnly && current.session_id !== LOCAL_SESSION) {
        const id = current.session_id
        void wholeSong(url).then((blob) => blob && sessionRef.current?.session_id === id && (whole.current = { session: id, url: blob }))
      }
    } else if (preferNativeHls(element) && (appleMobile || (!attached(element) && !equalizers.get()[server ?? '']?.enabled && !props.gain && !optionOf(REACT).get()))) {
      // (With the equalizer on, a leveling gain or the cover listening to the bass, hls.js: Safari's own HLS gives Web Audio silence.)
      engine.current = 'native-hls'
      // The iPhone app: a video through its read-ahead cache (AVPlayer alone loads a minute ahead).
      const stream = audioOnly || !cacheTrusted(failedOpens.current) ? url : await readAheadUrl(url)
      if (run !== generation.current) return null
      cached.current = stream !== url
      element.src = stream
      // A converted session starts where it was asked (its time 0): Safari may join it further on.
      fromStart(element)
    } else {
      let HlsPlayer: typeof Hls | undefined
      while (!HlsPlayer) {
        try {
          HlsPlayer = (await import('hls.js')).default
        } catch (e) {
          if (run !== generation.current) return null
          // Its code didn't come: asked again like the rest, or the player would wait for ever.
          if (!stillTrying()) {
            giveUp('Lost the connection to the server.')
            return null
          }
          recordPlayer('engine-retry', { message: (e as Error).message, attempt: attempt.current })
          outOfReach()
          await new Promise((resolve) => setTimeout(resolve, retryDelay(attempt.current++)))
        }
        if (run !== generation.current) return null
      }
      const player = new HlsPlayer(hlsConfig())
      hls.current = player
      engine.current = 'hls.js'
      let mediaRecovered = 0
      player.on(HlsPlayer.Events.ERROR, (_event, data) => {
        recordPlayer('hls-error', { type: data.type, details: data.details, fatal: data.fatal, response: data.response?.code })
        // Refused, it's no longer on its way (hls.js asks again on its own, for up to half a minute).
        if (data.frag && data.details !== HlsPlayer.ErrorDetails.INTERNAL_ABORTED) segmentSince.current = 0
        // No stream there any more: asking again changes nothing.
        const gone = failureKind({ status: data.response?.code }) === 'gone'
        if (!data.fatal && !gone) return
        // Data that didn't decode: hls.js resets the decoder once in a while; again soon after, a new session.
        if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR && Date.now() - mediaRecovered > 10_000) {
          mediaRecovered = Date.now()
          player.recoverMediaError()
          return
        }
        const status = data.type === HlsPlayer.ErrorTypes.NETWORK_ERROR ? data.response?.code : 404
        loadStopped.current = true
        void recover(`hls ${data.details}`, failureKind({ status }))
      })
      let estimated = false
      segmentSince.current = 0
      speed.current = () => 0
      player.on(HlsPlayer.Events.FRAG_LOADING, (_event, { frag }) => {
        segmentSince.current = Date.now()
        // A slow segment tells the speed itself, before it is whole; else hls.js's estimate, once it has one.
        speed.current = () => {
          const { loaded, loading } = frag.stats
          const seconds = ((loading.end || performance.now()) - loading.first) / 1000
          if (loading.first && seconds >= 1) return (loaded * 8) / seconds
          return estimated && Number.isFinite(player.bandwidthEstimate) ? player.bandwidthEstimate : 0
        }
      })
      player.on(HlsPlayer.Events.FRAG_BUFFERED, (_event, { frag }) => void (estimated ||= frag.sn !== 'initSegment'))
      player.on(HlsPlayer.Events.FRAG_LOADED, () => {
        segmentSince.current = 0
        if (!loadStopped.current) return
        loadStopped.current = false
        settled()
      })
      player.loadSource(url)
      player.attachMedia(element)
      // A converted song from its start is loaded whole meanwhile too (see `recover`).
      if (audioOnly && !current.start) {
        const id = current.session_id
        void wholeConverted(url).then((blob) => blob && sessionRef.current?.session_id === id && (whole.current = { session: id, url: blob }))
      }
    }
    // A start the browser refuses (no click yet, after a restart) leaves a paused player, not a spinner.
    if (!latestProps.current.startPaused) element.play().catch((e: DOMException) => e.name === 'NotAllowedError' && (setLoading(false), setPaused(true)))
    // Loaded to wait, paused: ready for Play now (iPhone and iPad load nothing before a play, so no `canplay` comes).
    else setLoading(false)
    // The second half of a crossfade: rises from silence to the person's volume.
    const rise = latestProps.current.fadeIn
    if (rise && !previous && !fadingIn.current) {
      fadingIn.current = true
      fadeIn(element, rise, () => (mutedRef.current ? 0 : volumeRef.current))
      setTimeout(() => (fadingIn.current = false), rise * 1000)
    }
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
        volume: leveling.volume,
      })
      if (run !== generation.current) return
      setPosition(origin + result.position)
      // The server went away, or no longer has the stream (it restarted): opened again where it was,
      // at once if it had played, else after growing waits (`open` waits for the server itself).
      if (result.error && result.lost) {
        if (origin + result.position > at + 1) {
          failedOpens.current = 0
          troubleSince.current = 0
        } else failedOpens.current++
        if (stillTrying()) {
          recordPlayer('reopen', { reason: 'native player lost the stream', failed: failedOpens.current })
          retryTimer.current = setTimeout(() => run === generation.current && void open(origin + result.position), reopenDelay(failedOpens.current))
          return
        }
      }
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

  /**
   * The server is lost mid-play (a tunnel, a dead zone) while this device keeps the title: it
   * plays on from the device's copy, at the same place, paused or not. False when it can't.
   */
  function playOnFromDevice(): boolean {
    const { cast, download: dl, streams, item: streamed } = latestProps.current
    const current = sessionRef.current
    if (lostServer.current || playsNatively(audioOnly) || !current || current.session_id === LOCAL_SESSION || cast || dl || streams || !streamed) return false
    if (!readyLeaf(server ?? activeKey() ?? '', streamed.id)) return false
    lostServer.current = true
    const paused = media.current?.paused ?? false
    void open(positionRef.current).then((next) => next && paused && media.current?.pause())
    return true
  }

  /** Whether the player keeps trying (the trouble began less than `GIVE_UP_MS` ago); counts the trouble from now if new. */
  function stillTrying(): boolean {
    troubleSince.current ||= Date.now()
    return Date.now() - troubleSince.current < GIVE_UP_MS
  }

  /**
   * The server didn't answer: "Reconnecting…" once it has failed to answer for `RECONNECT_SHOWN_MS`,
   * so at least twice in a row (one slow answer shows the spinner only).
   */
  function outOfReach() {
    unreachableSince.current ||= Date.now()
    if (Date.now() - unreachableSince.current >= RECONNECT_SHOWN_MS) setReconnecting(true)
  }

  /** Stops trying: the error, with Try again; a song in a queue gives way to the next one instead. */
  function giveUp(message: string) {
    clearTimeout(retryTimer.current)
    troubleSince.current = 0
    unreachableSince.current = 0
    attempt.current = 0
    setReconnecting(false)
    setLoading(false)
    const next = latestProps.current.onEnded
    if (audioOnly && next) {
      toast(`Skipped “${latestProps.current.item?.title ?? 'a song'}”: ${message}`)
      next()
      return
    }
    setError(message)
  }

  /** Data flows again: the trouble is over (once loading goes on too, if it had stopped). */
  function settled() {
    if (!troubleSince.current && !reconnectingRef.current) return
    if (loadStopped.current) return setReconnecting(false)
    recordPlayer('recovered', { ms: troubleSince.current ? Date.now() - troubleSince.current : 0, attempts: attempt.current })
    clearTimeout(retryTimer.current)
    troubleSince.current = 0
    unreachableSince.current = 0
    attempt.current = 0
    setReconnecting(false)
  }

  /**
   * Playback can't get what it needs from the server (a request failed, or it ran dry): one path for
   * every cause. This device's copy when it has one; else, the server checked: out of reach, it waits
   * (growing waits, sooner when the network or the server is back) while what was buffered plays;
   * reachable, it goes on loading where it was, or opens a new session there if the old one is gone
   * (or the element gave up). Data that doesn't decode is converted instead. An error only after
   * `GIVE_UP_MS` without the server.
   */
  async function recover(reason: string, hint: 'network' | 'gone' | 'decode' = 'network') {
    const current = sessionRef.current
    if (!current || current.session_id === LOCAL_SESSION || (opening.current && reason !== 'back')) return
    const playing = media.current
    // A song held whole in memory needs no server.
    if (playing && heldWhole(playing.src)) return
    if (playing && whole.current?.session === current.session_id && hint !== 'decode') {
      const at = playing.currentTime
      const wasPaused = playing.paused
      recordPlayer('song from memory', { at: Math.round(at) })
      // A converted song: hls.js lets the element go first (it would reset what's set after it).
      hls.current?.destroy()
      hls.current = null
      engine.current = 'video'
      playing.src = whole.current.url
      playing.addEventListener('loadedmetadata', () => {
        playing.currentTime = at
        if (!wasPaused) void playing.play().catch(() => {})
      }, { once: true })
      return
    }
    if (playOnFromDevice()) return
    recordPlayer('recover', { reason, hint, attempt: attempt.current })
    clearTimeout(retryTimer.current)
    // What was loaded ahead still plays: the time without the server counts from when it runs out.
    const playingOn = !!media.current && !media.current.paused && media.current.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    if (playingOn) troubleSince.current = Date.now()
    if (!stillTrying()) return giveUp('Lost the connection to the server.')
    if (playingOn) setReconnecting(false)
    const reached = navigator.onLine && (await fetch(absolute('/api/v1/health', server), { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false))
    if (sessionRef.current !== current) return
    if (reached) unreachableSince.current = 0
    if (!reached) {
      outOfReach()
      retryTimer.current = setTimeout(() => void recoverRef.current(reason, hint), retryDelay(attempt.current++))
      return
    }
    const status = hint === 'gone' ? 404 : await fetch(absolute(current.url, server), { method: 'HEAD', signal: AbortSignal.timeout(5000) }).then((r) => r.status, () => 0)
    if (sessionRef.current !== current) return
    if (status === 0) {
      outOfReach()
      retryTimer.current = setTimeout(() => void recoverRef.current(reason, hint), retryDelay(attempt.current++))
      return
    }
    const element = media.current
    // As the person left it (the element itself may never have started: it had no data).
    const reopen = () => {
      if (!started.current) failedOpens.current++
      const paused = pausedRef.current
      void open(positionRef.current).then((next) => next && paused && media.current?.pause())
    }
    // The iPhone's read-ahead cache may be what failed (iOS closed it while the app was away), not
    // the stream: opened again, then without the cache.
    if (hint === 'decode' && status !== 404 && cached.current) {
      recordPlayer('reopen', { reason: 'through the cache', failed: failedOpens.current })
      reopen()
      return
    }
    // Chrome says "not supported" too when a file's first bytes never came (a dropped request): the
    // same file once more before deciding this browser can't read it.
    if (hint === 'decode' && status !== 404 && current.method === 'direct' && !decodeRetried.current) {
      decodeRetried.current = true
      recordPlayer('reopen', { reason: 'unreadable once' })
      const paused = pausedRef.current
      void open(positionRef.current).then((next) => next && paused && media.current?.pause())
      return
    }
    // The file is there but this browser can't read it: converted, from where it stopped.
    if (hint === 'decode' && status !== 404) {
      if (current.method === 'direct' && !convertInstead.current && capabilities.current) {
        convertInstead.current = true
        capabilities.current = { ...capabilities.current, containers: [] }
        void open(positionRef.current)
        return
      }
      return giveUp(current.method === 'direct' ? 'This browser couldn’t read the file.' : 'The converted stream couldn’t be read by this browser.')
    }
    // A file played as it is, still there: the browser goes on loading it (a failed load says so, as an error).
    if (status !== 404 && current.method === 'direct' && element && !element.error) return
    // Still there and hls.js still attached: it goes on loading where it stopped, the buffer kept.
    if (status !== 404 && hls.current && element && !element.error) {
      // Nothing played yet: from its start, said outright (-1 would join a growing stream at its end, as live).
      hls.current.startLoad(element.currentTime > 0 ? -1 : 0)
      // Checked again shortly: loading that fails again comes back here through hls.js's error.
      if (loadStopped.current) retryTimer.current = setTimeout(() => loadStopped.current && void recoverRef.current(reason, hint), retryDelay(attempt.current++) + 5000)
      return
    }
    // Streams that never play aren't opened one after the other: growing waits.
    const delay = reopenDelay(failedOpens.current)
    if (delay) retryTimer.current = setTimeout(() => sessionRef.current === current && reopen(), delay)
    else reopen()
  }
  const recoverRef = useRef(recover)
  recoverRef.current = recover
  const reconnectingRef = useRef(false)
  reconnectingRef.current = reconnecting

  /**
   * A segment asked for a moment ago is on its way: loading again now would throw away what came of
   * it, and on a slow link that happens each time. After 10 s it counts as lost.
   */
  const segmentComing = () => !!hls.current && !loadStopped.current && Date.now() - segmentSince.current < 10_000

  /** Playback ran dry: if it stays dry a moment, the server is checked (see `recover`) or the quality lowered. */
  function onWaiting() {
    setLoading(true)
    group.buffering(true)
    clearTimeout(stall.current)
    const waiting = media.current
    if (waiting && !wait.current) {
      const ranges = Array.from({ length: waiting.buffered.length }, (_, i) => ({ start: waiting.buffered.start(i), end: waiting.buffered.end(i) }))
      wait.current = { since: Date.now(), kind: waitKind(started.current, waiting.seeking), position: positionRef.current, ahead: aheadOf(ranges, waiting.currentTime) }
    }
    if (sessionRef.current?.session_id === LOCAL_SESSION || lostServer.current || heldWhole(media.current?.src)) return
    const element = media.current
    let since = Date.now()
    const run = generation.current
    let first = true
    const check = async () => {
      if (!element || media.current !== element || element.paused || element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return
      // Its stream is still being opened: the wait for its data starts then.
      if (opening.current) {
        since = Date.now()
        stall.current = setTimeout(() => void check(), STALL_MS)
        return
      }
      const reached = navigator.onLine && (await fetch(absolute('/api/v1/health', server), { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false))
      if (media.current !== element || element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return
      // Another check opened a stream meanwhile: that one gets its own.
      if (run !== generation.current) return
      // The server answers but the data comes too slowly: a lower quality, when it's the player's to choose.
      // (A file played as it is starts at once on a link that carries it: a slow start counts too. So
      // does a converted one's whose data comes slower than it plays, not one still being converted.)
      const speed = measuredSpeed()
      const counts = started.current || sessionRef.current?.method === 'direct' || (speed > 0 && speed < (qualityRef.current ?? latestProps.current.item?.bitrate ?? 0))
      if (reached && counts && !element.seeking && slowConnection(since)) return
      if (reached && segmentComing()) {
        stall.current = setTimeout(() => void check(), STALL_MS)
        return
      }
      if (first || !reached) void recover(reached ? 'stalled' : 'stalled, server out of reach')
      // A file whose load went quiet without an error (the browser waits on a dead connection): opened anew.
      else if (sessionRef.current?.method === 'direct' && Date.now() - since > 20_000) {
        recordPlayer('reopen', { reason: 'direct load quiet' })
        const paused = pausedRef.current
        void open(positionRef.current).then((next) => next && paused && media.current?.pause())
        return
      }
      first = false
      // Still dry a moment later: checked again (a long stall on a slow link lowers the quality).
      if (reached) stall.current = setTimeout(() => void check(), STALL_MS)
    }
    stall.current = setTimeout(() => void check(), STALL_MS)
  }

  /**
   * Playback ran dry at `at` with the server answering: twice in a short while (or once for long),
   * the quality goes one step down, or to what the measured speed carries. Whether it did.
   */
  function slowConnection(at: number): boolean {
    const current = sessionRef.current
    const { cast, item: playing } = latestProps.current
    if (!autoQuality.current || audioOnly || cast || !current) return false
    stallTimes.current = [...stallTimes.current, at]
    smoothSince.current = 0
    if (!tooSlow(stallTimes.current, Date.now(), Date.now() - at)) return false
    const lower = lowerQuality(qualityRef.current, playing?.bitrate ?? 20_000_000, measuredSpeed())
    if (lower === undefined) return false
    stallTimes.current = []
    recordPlayer('quality-down', { from: qualityRef.current, to: lower, measured: measuredSpeed() })
    setQuality(lower)
    toast('Lower quality while the connection is slow')
    const paused = pausedRef.current
    void open(positionRef.current).then((next) => next && paused && media.current?.pause())
    return true
  }

  /** The speed hls.js measured, in bits/s (0: unknown, as with a file played directly). */
  const measuredSpeed = () => (hls.current ? speed.current() : 0)

  /** Smooth for a while at a speed with room to spare: the quality goes back up a step (Auto only). */
  function smoothConnection() {
    if (!autoQuality.current || qualityRef.current == null || !hls.current) return
    const now = Date.now()
    smoothSince.current ||= now
    if (now - smoothSince.current < STEADY_MS) return
    const higher = higherQuality(qualityRef.current, latestProps.current.item?.bitrate ?? 20_000_000, measuredSpeed())
    smoothSince.current = now
    if (higher === undefined) return
    recordPlayer('quality-up', { from: qualityRef.current, to: higher, measured: measuredSpeed() })
    setQuality(higher)
    const paused = pausedRef.current
    void open(positionRef.current).then((next) => next && paused && media.current?.pause())
  }

  /** The media element failed: this device's copy, or the server's file, or the recovery path. */
  function onMediaError() {
    const element = media.current
    if (!element?.error || !sessionRef.current) return
    recordPlayer('media-error', { code: element.error.code, message: element.error.message })
    // The copy kept on this device didn't play: the server has it, from where it stopped.
    if (sessionRef.current.session_id === LOCAL_SESSION) {
      if (!skipLocal.current && navigator.onLine) {
        skipLocal.current = true
        void open(positionRef.current)
        return
      }
      setLoading(false)
      setError('The copy on this device couldn’t be read.')
      return
    }
    // A failed load of a file whose session ended looks like unreadable data too: `recover` tells them apart.
    void recover('media error', failureKind({ mediaError: element.error.code }))
  }

  /** The iPhone app: the same stream again, now finished: Apple's player then loads it to its end, and skips stay in it. */
  function openFinished(element: HTMLMediaElement, at: number) {
    stale.current = false
    recordPlayer('opened again finished', { at: Math.round(at) })
    element.addEventListener('loadedmetadata', () => (element.currentTime = at), { once: true })
    element.src = element.currentSrc
    void element.play().catch(() => {})
  }

  /** Seeks inside what is ready, else restarts the conversion at that point; `quiet` leaves hidden controls hidden. */
  function seek(target: number, quiet = false) {
    const element = media.current
    const current = sessionRef.current
    if (!element || !current) return
    recordPlayer('seek', { from: Math.round(positionRef.current), to: Math.round(target) })
    target = Math.max(0, Math.min(current.duration || target, target))
    const local = target - offset()
    const ready = element.seekable.length ? element.seekable.end(element.seekable.length - 1) : 0
    // Apple's built-in player treats a growing playlist as live (its length: infinite) and jumps back
    // after seeking inside it: there, a seek starts a new session at the target until the conversion
    // is finished (hls.js seeks fine).
    const growing = current.method !== 'direct' && !hls.current && !Number.isFinite(element.duration)
    // Finished since: it still says it's growing until it's opened again, there.
    if (growing && stale.current && local >= 0 && !element.paused) {
      openFinished(element, local)
      setPosition(target)
    } else if (current.method === 'direct' || (!growing && local >= 0 && local <= ready)) {
      element.currentTime = local
      setPosition(target)
    } else {
      void open(target)
    }
    group.seeked(target)
    if (quiet) quietUntil.current = Date.now() + QUIET_MS
    else reveal()
  }

  /**
   * ⟲ 10 / ⟳ 30 (buttons, keys, palette, system controls): seeks, and the skip bubble adds it up.
   * Hidden controls stay hidden.
   */
  function skipBy(seconds: number) {
    const tally = skipTally(skippedRef.current, seconds, positionRef.current, sessionRef.current?.duration ?? 0, Date.now())
    skippedRef.current = tally
    setSkipped(tally)
    clearTimeout(skipTimer.current)
    skipTimer.current = setTimeout(() => {
      skippedRef.current = null
      setSkipped(null)
    }, SCRUB_SETTLE_MS)
    seek(tally.target, !controlsRef.current)
  }

  async function report(force = false, stopped = false) {
    const { item: current, onProgress, cast } = latestProps.current
    // A copy played from this device: its length comes from the element.
    const total = sessionRef.current?.duration || media.current?.duration || 0
    if (cast) {
      // The server saves it as the caster's progress and tells the caster's remote.
      if (!sessionRef.current || !reportDue(lastReport.current, Date.now(), force)) return
      lastReport.current = Date.now()
      const element = media.current
      const { audio_tracks, subtitle_tracks } = sessionRef.current
      const body = {
        grant: cast.grant,
        position: positionRef.current,
        duration: total,
        paused: element?.paused ?? pausedRef.current,
        stopped,
        volume: element ? (element.muted ? 0 : element.volume) : 1,
        audio_stream: audioRef.current,
        subtitle_stream: subtitleRef.current,
        audio_tracks,
        subtitle_tracks,
      }
      // A missed report is followed by the next one (every couple of seconds).
      await api(server).PUT('/api/v1/cast/state', { body, keepalive: true }).catch(() => {})
      return
    }
    if (!current || !total || (!force && Date.now() - lastReport.current < 10_000)) return
    lastReport.current = Date.now()
    const body = { position: positionRef.current, duration: total }
    try {
      // A server out of reach can leave it hanging (a tunnel): kept on the device after 15 s instead.
      const updated = await unwrap(api(server).PUT('/api/v1/items/{id}/progress', { params: { path: { id: current.id } }, body, keepalive: true, signal: AbortSignal.timeout(15_000) }))
      onProgress?.(updated)
      noteWatchState(server ?? activeKey() ?? '', updated)
    } catch (e) {
      // The server can't be reached (offline, a tunnel) or fails (restarting): kept on the device,
      // sent when it's back. Refused (the title gone): nothing to keep.
      if (!unreachable(e) && !(e instanceof ApiError && e.status >= 500)) return
      void queueProgress(server ?? activeKey() ?? '', current.id, body.position, body.duration)
    }
  }

  function onTime() {
    const element = media.current
    // Between two streams the element says 0: not where the film is.
    if (element?.readyState === HTMLMediaElement.HAVE_NOTHING) return
    // A crossfade: the end of this song overlaps the next one, which the queue starts now.
    const overlap = latestProps.current.crossfade ?? 0
    // A converted video lists only what's converted so far: its end is the session's.
    const end = element instanceof HTMLVideoElement && sessionRef.current?.duration ? sessionRef.current.duration - offset() : element?.duration
    if (element && end && overlap > 0 && !handedOff.current && !element.paused && end > 0 && end - element.currentTime <= overlap) {
      handedOff.current = true
      const session = sessionRef.current?.session_id
      void report(true)
      if (element instanceof HTMLVideoElement) {
        // Its stream goes with its picture, at its end, not with this player.
        const stream = hls.current
        hls.current = null
        fadeOutVideo(element, end - element.currentTime, () => (stream?.destroy(), stop(session)))
      } else fadeOut(element, element.duration - element.currentTime, () => stop(session))
      latestProps.current.onCrossfade?.(overlap)
      latestProps.current.onEnded?.()
      return
    }
    if (element) {
      setPosition(offset() + element.currentTime)
      latestProps.current.onPosition?.(offset() + element.currentTime)
      watchEnd(element)
      // Its time moves, so it plays: a `play` missed around a song change (gone to the player
      // before, or before this one listened) would leave Play on the lock screen and here. Not one slowing down to its pause.
      if (!element.paused && pausedRef.current && !slowing(element)) {
        setPaused(false)
        setLoading(false)
        latestProps.current.onPausedChange?.(false)
      }
      // Its time moves with data ahead: no spinner (a song continued in the element of the one
      // before, prepared or crossfaded, gets no `playing` to clear the one its start showed).
      else if (!element.paused && element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) setLoading(false)
      if (!element.paused && element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
        settled()
        smoothConnection()
      }
    }
    updateBuffered()
    void report()
  }
  /**
   * Safari's own HLS can stall a breath before a converted song's end and never say `ended`: near
   * the end, a clock that stops moving ends the song (and the queue goes on).
   */
  function watchEnd(element: HTMLMediaElement) {
    const total = sessionRef.current?.duration ?? element.duration
    const left = total - (offset() + element.currentTime)
    if (!audioOnly || !(total > 0) || !Number.isFinite(total) || left > END_SLACK) return
    // iPhone and iPad, locked, won't start anything once the sound has stopped, even in the same
    // element: the next song takes over just before the end, while this one still sounds.
    if (appleMobile && left <= HAND_OVER_EARLY && !element.paused && !finished.current && latestProps.current.continueIn) {
      recordPlayer('handed over before the end')
      element.dispatchEvent(new Event('ended'))
      return
    }
    clearTimeout(endWatch.current)
    const at = element.currentTime
    endWatch.current = setTimeout(() => {
      if (media.current !== element || element.paused || finished.current || element.currentTime !== at) return
      recordPlayer('stalled at the end')
      element.dispatchEvent(new Event('ended'))
    }, END_STALL_MS)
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
    // The first picture after an open is its start's wait (no `waiting` comes before it everywhere).
    if (openedAt.current && !wait.current) wait.current = { since: Date.now() - (performance.now() - openedAt.current), kind: 'start', position: positionRef.current, ahead: 0 }
    endOfWait(false)
    if (openedAt.current) recordPlayer('sounding', { ms: Math.round(performance.now() - openedAt.current), engine: engine.current })
    openedAt.current = 0
    started.current = true
    failedOpens.current = 0
    decodeRetried.current = false
    clearTimeout(stall.current)
    setLoading(false)
    setPaused(false)
    group.buffering(false)
    if (Date.now() > quietUntil.current) reveal()
  }
  /** Try again, after an error: as from scratch (the wait counts anew). */
  function tryAgain() {
    troubleSince.current = 0
    unreachableSince.current = 0
    attempt.current = 0
    void open(positionRef.current)
  }
  function toggle() {
    const element = media.current
    if (!element) return
    const play = element.paused || slowing(element)
    group.playing(play)
    if (element.paused) return void element.play().catch(() => {})
    // On the record of "Vinyl", the song slows down first: paused already, for the person.
    if (play) speedUp(element)
    else if (!slowDown(element)) return element.pause()
    setPaused(!play)
    latestProps.current.onPausedChange?.(!play)
  }
  // A volume change asked by voice ("plus fort", "mute"): this player applies it.
  const asked = voiceVolume.use()
  useEffect(() => {
    if (!asked) return
    if (asked.mute) {
      setMuted(true)
      remember('lithium-muted', true)
    } else if (asked.by) changeVolume(volumeRef.current + asked.by)
  }, [asked?.at])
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
    localChanged('subtitle_size')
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
    // This device's copy holds its languages: switched in place where the web view can (WebKit).
    const tracks = (media.current as (HTMLMediaElement & { audioTracks?: ArrayLike<{ enabled: boolean }> }) | null)?.audioTracks
    if (sessionRef.current?.session_id === LOCAL_SESSION) {
      if (tracks) for (let i = 0; i < tracks.length; i++) tracks[i]!.enabled = i === index
      return
    }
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
    // Chosen by the person: kept, whatever the connection does.
    autoQuality.current = false
    if (value === qualityRef.current) return
    setQuality(value)
    void open(positionRef.current)
  }

  /** A subtitle was downloaded: restart where we are and show it. */
  // Subtitles in the person's language, translated by their assistant when the file has none.
  const [translating, setTranslating] = useState(false)
  assistantInfo.use()
  const wantedLanguage = userSession.user.get()?.subtitle_language || navigator.language.slice(0, 2)
  const textTracks = session?.subtitle_tracks.filter((t) => !t.image && t.url) ?? []
  const toTranslate = textTracks.find((t) => t.index === subtitle) ?? textTracks[0]
  const canTranslate = !!session && !download && !!server && assistantReady() && !!toTranslate && !session.subtitle_tracks.some((t) => sameLanguage(t.language, wantedLanguage))
  async function translateSubtitles() {
    const name = toTranslate?.url && /\/subtitles\/([^/]+)\.vtt/.exec(toTranslate.url)?.[1]
    if (!session || !name) return
    setTranslating(true)
    toast('Translating the subtitles. It takes a minute or two.')
    try {
      await unwrap(api(server).POST('/api/v1/playback/{session}/subtitles/{name}/translate', { params: { path: { session: session.session_id, name } }, body: { language: wantedLanguage } }))
      await subtitleAdded(wantedLanguage)
      toast.success('Translated subtitles added.')
    } catch (e) {
      toast.error(`Couldn’t translate them: ${(e as Error).message}`)
    } finally {
      setTranslating(false)
    }
  }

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
    void report(true, true)
    teardown()
    if (document.fullscreenElement) void document.exitFullscreen()
    latestProps.current.onClose?.()
  }
  /** Closes the full player: into the bar, playing on, for the queue's video (`onMinimize`); stopped otherwise. */
  function putAway() {
    // Closed once the episode counts as watched: the next one is offered first (closing again closes).
    if (postPlays && !postPlay && episodeDone(positionRef.current, duration, markers?.credits?.start)) {
      media.current?.pause()
      setPanel(null)
      return setPostPlay({ counting: false })
    }
    const minimize = latestProps.current.onMinimize
    if (!minimize) return close()
    if (document.fullscreenElement) void document.exitFullscreen()
    setPanel(null)
    minimize()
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

  // The command palette's commands while this video plays (the music bar has its own).
  const paletteItems: PaletteItem[] = []
  if (!audioOnly && session) {
    const cmd = (key: string, label: string, icon: PaletteItem['icon'], go: () => unknown, shortcut?: string, hint?: string): PaletteItem => ({ id: `player:${key}`, group: '', label, icon, run: go, shortcut, hint })
    const playing = (on: boolean) => (on ? 'Current' : undefined)
    paletteItems.push(
      cmd('toggle', paused ? 'Play' : 'Pause', paused ? Play : Pause, toggle, 'K'),
      cmd('back', 'Back 10 seconds', RotateCcw, () => skipBy(-BACK_STEP), 'J'),
      cmd('forward', 'Forward 30 seconds', RotateCw, () => skipBy(FORWARD_STEP), 'L'),
      ...(skip ? [cmd('skip', skip.label, FastForward, skip.onSkip)] : []),
      ...(next ? [cmd('next', `Next episode: ${next.title}`, SkipForward, () => next.play(), 'N')] : []),
      ...(session.audio_tracks.length > 1
        ? session.audio_tracks.map((t) => cmd(`audio:${t.index}`, `Audio: ${trackLabel(t, t.name)}`, AudioLines, () => chooseAudio(t.index), undefined, playing(t.index === audioStream)))
        : []),
      ...(session.subtitle_tracks.length
        ? [
            cmd('subtitles:off', 'Subtitles: Off', Captions, () => chooseSubtitle(null), undefined, playing(subtitle === null)),
            ...session.subtitle_tracks.map((t) => cmd(`subtitles:${t.index}`, `Subtitles: ${trackLabel(t, `Track ${t.index}`)}`, Captions, () => chooseSubtitle(t.index), undefined, playing(t.index === subtitle))),
          ]
        : []),
      ...(props.cast ? [] : qualities.map((q) => cmd(`quality:${q.value ?? 'original'}`, `Quality: ${q.label}`, Gauge, () => chooseQuality(q.value), undefined, playing(q.value === quality)))),
      ...(item && !props.cast ? [cmd('cast', 'Play on…', Cast, () => castPickerOpen.set('player'))] : []),
      cmd('mute', muted ? 'Unmute' : 'Mute', muted ? Volume2 : VolumeX, toggleMute, 'M'),
      cmd('fullscreen', isFullscreen ? 'Exit full screen' : 'Full screen', Maximize, fullscreen, 'F'),
      cmd('info', 'Stream info', Info, () => openPanel('info'), 'I'),
      cmd('close', 'Close the player', X, close, 'Esc'),
    )
  }
  usePaletteCommands('player', `Now playing · ${title}`, paletteItems)

  function run(action: PlayerAction) {
    const actions: Record<PlayerAction, () => void> = {
      toggle,
      back10: () => skipBy(-BACK_STEP),
      forward30: () => skipBy(FORWARD_STEP),
      volumeUp: () => changeVolume((muted ? 0 : volume) + 0.1),
      volumeDown: () => changeVolume((muted ? 0 : volume) - 0.1),
      fullscreen: () => !audioOnly && fullscreen(),
      mute: toggleMute,
      nextSubtitle,
      info: () => openPanel(panelRef.current === 'info' ? null : 'info'),
      nextEpisode: () => next?.play(),
      closePanel: () => setPanel(null),
      close: putAway,
    }
    actions[action]()
  }
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    // Panels and the subtitle dialog render in portals: their keys aren't the player's.
    if (!(event.target instanceof Node) || !root.current?.contains(event.target)) return
    // Post-play takes only Back: its buttons take the rest.
    if (postPlay) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
      return
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return
    // On the player or a control (hidden, they keep the focus), not on Skip or Up next over the picture.
    const onControls = event.target === root.current || !!(event.target as Element).closest('[data-controls]')
    const state = { controlsVisible: controlsRef.current, tv: isTv(), panelOpen: !!panelRef.current, onControls }
    const action = playerAction(event.key, state)
    // A skip with the controls hidden leaves them hidden (its bubble shows); any other key shows them.
    const onSkip = (event.key === 'Enter' || event.key === ' ') && !!(event.target as Element).closest('[data-skip]')
    if (action !== 'back10' && action !== 'forward30' && !onSkip) reveal()
    if (!action) return
    // Space plays or pauses even on a button; sliders move with arrows.
    if (event.key.startsWith('Arrow') && event.target instanceof HTMLInputElement) return
    event.preventDefault()
    run(action)
  }

  // The network or the server is back while the player waits to retry: now, not at the next wait's end.
  useEffect(
    () =>
      onComeback((key) => {
        if (!troubleSince.current || (key && key !== (server ?? activeKey()))) return
        attempt.current = 0
        void recoverRef.current('back')
      }),
    [],
  )

  // Paused, the session would end after a minute unused: a light request keeps it while the player is open.
  useEffect(() => {
    if (!paused || !session || session.session_id === LOCAL_SESSION || props.cast) return
    const keep = setInterval(() => void fetch(absolute(session.url, server), { method: 'HEAD', signal: AbortSignal.timeout(5000) }).catch(() => {}), 20_000)
    return () => clearInterval(keep)
  }, [paused, session])

  // A clock that stops while playing, with no `waiting` said (some browsers, some streams): treated as one.
  // A converted stream that stops loading while it plays (a request lost on the way: Apple's player
  // waits on it until the buffer runs dry): opened again at once (see `loadWatch`). Not a file played
  // directly: browsers stop loading one for minutes once they have enough.
  useEffect(() => {
    if (!session || session.session_id === LOCAL_SESSION) return
    let last = -1
    let still = 0
    // Once a stop: `onWaiting` goes on checking.
    let acted = false
    const loads = loadWatch()
    const watch = setInterval(() => {
      const element = media.current
      if (!element || element.paused || element.ended || element.seeking || !started.current) {
        loads.reset()
        return void (still = 0)
      }
      if (Math.abs(element.currentTime - last) > 5) loads.reset()
      if (session.method !== 'direct') {
        const now = element.currentTime
        const range = Array.from({ length: element.buffered.length }, (_, i) => i).find((i) => element.buffered.start(i) <= now + 0.5 && element.buffered.end(i) >= now)
        const loaded = range === undefined ? now : element.buffered.end(range)
        // The file's end in the stream's time: a growing conversion's own duration is only what's listed so far.
        const end = (sessionRef.current?.duration ?? Infinity) - offset()
        if (loads.stuck(loaded, end, now)) {
          loads.reset()
          recordPlayer('loading stuck')
          void recoverRef.current('loading stuck')
          return
        }
      }
      if (element.currentTime !== last) {
        last = element.currentTime
        still = 0
        acted = false
        return
      }
      still += 1000
      if (!acted && still > STALL_MS && !segmentComing() && element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        acted = true
        recordPlayer('clock stopped')
        void recoverRef.current('clock stopped')
      }
    }, 1000)
    return () => clearInterval(watch)
  }, [session])

  // The device goes offline while the server's file plays: on from this device's copy.
  const goneOffline = useRef(playOnFromDevice)
  goneOffline.current = playOnFromDevice
  useEffect(() => {
    const lost = () => void goneOffline.current()
    window.addEventListener('offline', lost)
    return () => window.removeEventListener('offline', lost)
  }, [])

  // The iPhone app: the server lost the stream (it restarted) while its cache plays on: a new one,
  // once little is left of what's held. And a stream AVPlayer opened before its conversion was
  // finished, which it's about to stop loading: the same one again, where it was (it now loads to its end).
  useEffect(() => {
    if (!session || audioOnly) return
    stale.current = false
    const check = setInterval(async () => {
      const element = media.current
      if (!cached.current || !element || element.paused) return
      const state = await streamState(session.session_id, element.currentTime)
      const left = (session.duration ?? Infinity) - offset() - element.currentTime
      if (sessionRef.current !== session) return
      stale.current = !!state?.stale && !Number.isFinite(element.duration)
      if (stale.current && state?.due) return openFinished(element, element.currentTime)
      if (!state?.gone || sessionRef.current !== session || !reopenNow(state.held, left)) return
      // Once: asked again before the new one is open (a slow disk), it would start over each time.
      clearInterval(check)
      void recoverRef.current('stream gone', 'gone')
    }, 3000)
    return () => clearInterval(check)
  }, [session])

  // Unmount handlers see the latest functions (they read refs only).
  const unmount = useRef(() => {})
  const mounted = useRef(false)
  const opened = useRef(false)
  unmount.current = () => {
    generation.current++
    clearTimeout(hideTimer.current)
    clearTimeout(skipTimer.current)
    clearTimeout(stall.current)
    clearTimeout(endWatch.current)
    clearTimeout(retryTimer.current)
    void report(true)
    // Handed to the fader: it stops the session when the fade ends. A song left otherwise stays
    // ready a while (its element and session), so Previous plays it at once.
    const left = sessionRef.current
    if (handedOff.current) hls.current?.destroy()
    else if (audioElement && left && !error && props.nextUpKey && keepPlayed(props.nextUpKey, server ?? activeKey() ?? '', left, audioElement)) stopped.current = left.session_id
    else {
      teardown()
      if (audioElement) giveAudio(audioElement)
      // A video element left with its stream goes on asking for it (Safari's HLS, for minutes), on
      // connections the next one needs.
      else if (video.current) {
        video.current.removeAttribute('src')
        video.current.load()
      }
    }
  }
  useEffect(() => {
    // A song starts over; a film or an episode resumes; a cast starts where the caster said.
    const { cast } = props
    if (cast) setAudioStream(cast.audio_stream)
    const start = cast ? cast.start : item?.kind === 'track' ? (props.resumeAt?.() ?? 0) : item && item.position > 0 && !item.watched ? item.position : 0
    if (audioOnly) {
      // The bar sits under the page: focus stays where the person is (the track row). Opened once,
      // and left only when really gone: React's development double mount would pause the song
      // (handed back as the one just left) and start it again.
      mounted.current = true
      if (!opened.current) void open(start)
      opened.current = true
      return () => {
        mounted.current = false
        queueMicrotask(() => !mounted.current && unmount.current())
      }
    }
    // Keys (Back, Space) reach the player at once, before its controls are ready; not from the bar.
    if (!latestProps.current.minimized) root.current?.focus()
    void open(start).then(() => !latestProps.current.minimized && root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus())
    return () => unmount.current()
    // Once per player: a new item or file mounts a new player.
  }, [])

  // Opened again from the bar: keys reach the player, and its controls show.
  const wasMinimized = useRef(props.minimized)
  useEffect(() => {
    if (wasMinimized.current && !props.minimized) {
      root.current?.focus()
      reveal()
    }
    wasMinimized.current = props.minimized
  }, [props.minimized])

  // While a voice command is heard, the music steps back (as Siri does), so the words come through.
  // Listening, and while the command is worked out: the music steps back until it's done.
  const listening = (voice.use()?.phase ?? 'done') !== 'done'
  // The sleep timer: the music fades over its last seconds, then pauses.
  const sleep = sleepTimer.use()
  const [sleepLevel, setSleepLevel] = useState(1)
  useEffect(() => {
    setSleepLevel(1)
    if (!audioOnly || !sleep || !('at' in sleep)) return
    const timer = setInterval(() => {
      const gain = sleepGain(sleep)
      setSleepLevel(gain)
      if (gain > 0) return
      clearInterval(timer)
      media.current?.pause()
      sleepTimer.set(null)
    }, 250)
    return () => clearInterval(timer)
  }, [sleep])
  useEffect(() => {
    if (!media.current) return
    // A phone or tablet sets the volume with its own buttons: full here, never muted.
    const device = volumeOnDevice()
    const off = muted && !device
    media.current.muted = off
    if (fadingIn.current) return
    const base = device ? 1 : volume
    const level = (listening ? base * DUCKED : base) * sleepLevel
    // Through the equalizer, the volume is its last gain (WebKit ignores the element's own then).
    if (setLevel(media.current, off ? 0 : level)) media.current.volume = 1
    else media.current.volume = level
  }, [volume, muted, session, listening, sleepLevel])

  // Cast mode: every change reaches the caster's remote at once.
  useEffect(() => {
    if (props.cast) void report(true)
  }, [paused, audioStream, subtitle, volume, muted, session])
  useEffect(() => {
    if (!props.cast) return
    const timer = setTimeout(() => setCastFrom(false), 5000)
    // Paused, the media sends no time updates: keep the remote sure this screen is there.
    const heartbeat = setInterval(() => void report(), REPORT_EVERY)
    return () => {
      clearTimeout(timer)
      clearInterval(heartbeat)
    }
  }, [])

  useEffect(() => {
    const sync = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const mediaProps = {
    ref: (element: HTMLMediaElement | null) => {
      media.current = element
      if (element) video.current = element
    },
    hidden: !!error,
    playsInline: true,
    // A file played as it is loads as far ahead as the browser allows (a tunnel plays on from it).
    preload: 'auto' as const,
    crossOrigin: 'anonymous' as const,
    className: 'max-h-full w-full',
    // A finger can't hover: a tap shows the controls, or hides them when shown. A click plays or pauses.
    onPointerDown: (event: PointerEvent) => {
      tap.current = event.pointerType === 'touch' ? (controlsRef.current ? 'hide' : 'show') : null
    },
    onClick: () => {
      if (!tap.current) return toggle()
      if (tap.current === 'show') return reveal()
      clearTimeout(hideTimer.current)
      setControlsVisible(false)
    },
    onTimeUpdate: onTime,
    onPlaying,
    onWaiting,
    // Loaded but not playing (started paused, or the start was refused): ready, so no spinner.
    onCanPlay: () => media.current?.paused && setLoading(false),
    onPlay: () => {
      setPaused(false)
      latestProps.current.onPausedChange?.(false)
      setEnded(false)
      finished.current = false
    },
    onPause: () => {
      // A failed element pauses itself: not the person's pause (the recovery plays on where it was).
      if (media.current?.error) return
      setPaused(true)
      // Paused while waiting for data (the system stopped it, the app put away): nothing loads now.
      if (media.current?.paused) setLoading(false)
      latestProps.current.onPausedChange?.(true)
      reveal()
      void report(true)
    },
    onProgress: updateBuffered,
    onEnded: () => {
      clearTimeout(endWatch.current)
      if (finished.current) return
      finished.current = true
      recordPlayer('ended')
      void report(true)
      setEnded(true)
      reveal()
      // The next song plays on in this element: it's the next player's now, this one lets it be.
      if (audioElement && latestProps.current.continueIn?.(audioElement)) {
        handedOff.current = true
        stop(sessionRef.current?.session_id)
        media.current = null
      }
      if (latestProps.current.onEnded) latestProps.current.onEnded()
      else if (postPlays) setPostPlay({ counting: !cancelled })
    },
    onError: onMediaError,
    children: textSubtitle?.url && subtitleUrl && (
      // A new timing, or the rest of its cues, reloads it (a new element: shown again by `showTrack`).
      <track key={subtitleUrl} kind="subtitles" src={subtitleUrl} srcLang={textSubtitle.language ?? undefined} label="Subtitles" default ref={showTrack} />
    ),
  }

  if (props.toggleRef) props.toggleRef.current = toggle
  if (props.controlRef) {
    props.controlRef.current = (command) => {
      const element = media.current
      if (command.action === 'play' || command.action === 'pause') group.playing(command.action === 'play')
      if (command.action === 'play') element?.play().catch(() => {})
      else if (command.action === 'pause') element?.pause()
      else if (command.action === 'seek') seek(command.value)
      else if (command.action === 'audio') chooseAudio(command.value)
      else if (command.action === 'subtitle') chooseSubtitle(command.value ?? null)
      else if (command.action === 'volume') changeVolume(command.value)
      else close()
    }
  }
  // A trackpad on the video: two fingers sideways scrub (5 s each 40 px, fingers right go forward),
  // a pinch out fills the screen (cropping the picture), a pinch in fits it again.
  const [fill, setFill] = useState(false)
  usePinch(root, (way) => setFill(way === 'out'), !audioOnly)
  const skipRef = useRef(skipBy)
  skipRef.current = skipBy
  useEffect(() => {
    const el = root.current
    if (!el || audioOnly) return
    let sum = 0
    let sideways = false
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      if (startsGesture(event)) {
        sum = 0
        sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      }
      if (!sideways) return
      event.preventDefault()
      sum -= event.deltaX
      while (Math.abs(sum) >= SCRUB_PX) {
        skipRef.current(Math.sign(sum) * 5)
        sum -= Math.sign(sum) * SCRUB_PX
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [audioOnly])

  if (audioOnly) {
    const poster = meta?.poster ?? item?.poster_url
    const song = item && {
      item,
      title,
      subtitle: meta?.subtitle,
      poster,
      server: server ?? undefined,
      converted: !!session && session.method !== 'direct',
      offline: session?.session_id === LOCAL_SESSION,
      equalizer: eqs[server ?? ''] ?? OFF,
    }
    const bar: MusicBarProps = {
        label: `Now playing: ${title}`,
        songKey: props.songKey,
        title,
        poster,
        server: server ?? undefined,
        to: meta?.album?.to,
        links: [meta?.artist, meta?.album].filter((part) => !!part),
        subtitle: meta?.subtitle,
        source: meta?.source,
        paused,
        loading,
        error: error && (
          <>
            <span className="truncate text-muted-foreground">{error}</span>
            <Button variant="secondary" size="sm" onClick={tryAgain}>
              Try again
            </Button>
          </>
        ),
        position,
        duration,
        buffered,
        volume,
        muted,
        onPrevious: props.previous,
        onToggle: toggle,
        onNext: next?.play,
        onSeek: seek,
        onVolume: changeVolume,
        onMute: toggleMute,
        onClose: close,
        closeLabel: 'Stop and close the player',
        actions: (
          <>
            {props.actions}
            <AppPicker />
            {server && item && !download && props.castQueue && (
              // Hands the queue over, at this song and where it is; the music stops here.
              <CastButton compact pickerKey="player" server={server} item={item} queue={props.castQueue} options={() => ({ start: positionRef.current })} onCast={close} />
            )}
          </>
        ),
    }
    const full: NowPlayingProps = { ...bar, details: song && <SongFacts {...song} bare />, itemId: download ? undefined : item?.id, audio: item?.kind === 'track' ? audioElement : null }
    return (
      <>
        <MusicBar {...bar} barRef={root} cardId={songCardId} card={song && <SongCard id={songCardId} {...song} />} onExpand={openNowPlaying}>
          <AudioSlot element={audioElement!} media={mediaProps} />
        </MusicBar>
        {props.onSong ? <TellSong to={props.onSong} song={full} /> : <NowPlaying {...full} />}
      </>
    )
  }

  // Into the body: a page wrapper with its own stacking context would leave bars (z-40) above it.
  // Minimized (the queue's video, put in the bar): the same element and video, laid out as a bar,
  // so it plays on without a restart.
  const mini = !!props.minimized
  return createPortal(
    <div
      ref={root}
      className={mini ? dockedBar : cn('fixed inset-0 z-50 flex flex-col bg-black', !controlsVisible && !postPlay && 'cursor-none')}
      role={mini ? 'region' : 'dialog'}
      aria-modal={mini ? undefined : true}
      data-player={mini ? undefined : true}
      aria-label={`Playing ${title}`}
      tabIndex={-1}
      onKeyDownCapture={mini ? undefined : onKey}
      onPointerMove={mini ? undefined : reveal}
      // Not the focus landing in a player opened quietly ("Up next").
      onFocus={mini ? undefined : () => Date.now() > quietUntil.current && reveal()}
    >
      <style>{`video::cue { font-size: ${subtitleSizes[size]}; line-height: 1.35; background: rgb(0 0 0 / 0.65); color: #fff; }`}</style>
      <div className={mini ? 'mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8' : 'contents'}>
      <div className={mini ? 'relative grid h-12 flex-none place-items-center overflow-hidden rounded-md bg-black aspect-video' : 'relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] place-items-center'}>
        {error && !mini && (
          <div className="flex max-w-md flex-col items-center gap-6 px-6 text-center" role="alert">
            <div>
              <p className="text-lg font-medium">This can’t play right now.</p>
              <p className="mt-2 text-white/70">{error}</p>
            </div>
            <div className="flex gap-3">
              <Button data-autofocus onClick={tryAgain}>
                Try again
              </Button>
              <Button variant="secondary" onClick={close}>
                Back
              </Button>
            </div>
          </div>
        )}
        {/* Fits the window both ways (a phone on its side is shorter than the picture), letterboxed. */}
        <video {...mediaProps} className={cn('size-full', fill || mini ? 'object-cover' : 'object-contain')} />
        {loading && !error && (
          <div className="pointer-events-none absolute grid place-items-center gap-4" aria-live="polite">
            <span className={cn('animate-spin rounded-full border-white/20 border-t-white', mini ? 'size-5 border-2' : 'size-10 border-4')} />
            {mini ? (
              <span className="sr-only">{reconnecting ? 'Reconnecting…' : 'Loading'}</span>
            ) : reconnecting ? (
              <span className="rounded-full bg-black/70 px-4 py-1.5 text-sm">Reconnecting…</span>
            ) : streamStep ? (
              <span className="rounded-full bg-black/70 px-4 py-1.5 text-sm">{streamStep}</span>
            ) : (
              <span className="sr-only">Loading</span>
            )}
          </div>
        )}
        {mini && <button type="button" className="absolute inset-0 rounded-md focus-visible:[outline-offset:-3px]" aria-label={`Open ${title} full screen`} onClick={props.onExpand} />}
      </div>
      {mini && (
        <>
          <button type="button" className="min-w-0 flex-1 rounded-sm text-left" onClick={props.onExpand}>
            <span className="block truncate font-medium">{title}</span>
            {error ? <span className="block truncate text-sm text-destructive">{error}</span> : meta?.subtitle && <span className="block truncate text-sm text-muted-foreground">{meta.subtitle}</span>}
          </button>
          <Button size="icon" className="size-11 rounded-full" aria-label={error ? `Try ${title} again` : paused ? `Play ${title}` : `Pause ${title}`} onClick={error ? tryAgain : toggle}>
            {error ? <RotateCcw className="size-5" /> : paused ? <Play className="size-5 fill-current" /> : <Pause className="size-5 fill-current" />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next" disabled={!next} onClick={next?.play}>
            <SkipForward className="size-5 fill-current" />
          </Button>
          {props.actions}
          <Button variant="ghost" size="icon" aria-label="Stop and clear the queue" onClick={close}>
            <X className="size-5" />
          </Button>
        </>
      )}
      </div>

      {!mini && (
      <>
      {(timing.syncing || timing.outcome) && !error && (
        <p role="status" className={cn('pointer-events-none absolute right-6 z-20 flex items-center gap-2.5 rounded-full bg-black/70 px-4 py-2 text-sm text-white transition-[top]', controlsVisible ? 'top-20' : 'top-6')}>
          {timing.syncing && <span className="size-4 animate-spin rounded-full border-2 border-white/25 border-t-white" aria-hidden />}
          {syncNotice(timing.syncing, timing.outcome)}
        </p>
      )}

      {castFrom && props.cast && (
        <p role="status" className="pointer-events-none absolute inset-x-0 top-6 z-20 mx-auto w-fit rounded-full bg-black/70 px-5 py-2 text-white">
          Cast from {props.cast.from.user} · {props.cast.from.device}
        </p>
      )}

      {paused && !controlsVisible && !loading && !error && session && !postPlay && (
        <PauseOverlay title={title} subtitle={meta?.subtitle} overview={meta?.overview ?? item?.overview} />
      )}

      {error ? (
        <div className="absolute inset-x-0 top-0 z-10 flex px-6 pt-[calc(1.25rem+env(safe-area-inset-top))]">
          <Button variant="ghost" size="icon-lg" aria-label="Close player" onClick={close}>
            <X className="size-6" />
          </Button>
        </div>
      ) : postPlay ? null : (
        <Controls
          visible={controlsVisible}
          title={title}
          subtitle={meta?.subtitle}
          poster={meta?.poster ?? item?.poster_url}
          server={server}
          audioOnly={audioOnly}
          offline={session?.session_id === LOCAL_SESSION}
          fileId={download ? undefined : fileId}
          to={meta?.to ?? (item && server && !props.cast ? `/title/s-${encodeURIComponent(server)}-${item.id}` : undefined)}
          subtitleTo={meta?.subtitleTo}
          cardId={songCardId}
          card={
            item &&
            !audioOnly && (
              <VideoCard
                id={songCardId}
                item={item}
                title={title}
                subtitle={meta?.subtitle}
                poster={meta?.poster ?? item.poster_url}
                server={server ?? undefined}
                fileId={download ? undefined : fileId}
                session={session}
                audio={audioStream}
              />
            )
          }
          paused={paused}
          position={position}
          duration={duration}
          buffered={buffered}
          volume={volume}
          muted={muted}
          fullscreen={isFullscreen}
          onClose={putAway}
          onSeek={seek}
          onSkip={skipBy}
          onToggle={toggle}
          onNext={next?.play}
          onEpisodes={episodes ? () => openPanel('episodes') : undefined}
          onSettings={() => openPanel('settings')}
          onInfo={() => openPanel('info')}
          onVolume={changeVolume}
          onMute={toggleMute}
          onFullscreen={fullscreen}
          actions={
            <>
              {props.actions}
              <AppPicker large onLeave={close} />
              {server && item && !props.cast && (
                // Hands over where this player is, with its tracks; this player then closes.
                <CastButton compact pickerKey="player" server={server} item={item} fileId={download ? undefined : fileId} options={() => ({ start: positionRef.current, audio_stream: audioRef.current, subtitle_stream: subtitleRef.current })} onCast={close} />
              )}
            </>
          }
        />
      )}

      {skipped && !error && <SkipBubble tally={skipped} />}
      {skip && !error && !postPlay && <SkipButton label={skip.label} onSkip={skip.onSkip} />}
      {postPlay && next && (
        <PostPlay finished={{ title, subtitle: meta?.subtitle, poster: meta?.poster ?? item?.poster_url, server: server ?? undefined }} next={{ ...next, play: playNextOnce }} counting={postPlay.counting} onClose={close} />
      )}
      {upNextVisible && next && !postPlay && (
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
        timing={textSubtitle && timing.available ? timing : undefined}
        translate={canTranslate ? { language: languageName(wantedLanguage) ?? wantedLanguage, busy: translating, run: () => void translateSubtitles() } : undefined}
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
      </>
      )}
    </div>,
    document.body,
  )
}

const SLOT_EVENTS = [
  ['onClick', 'click'],
  ['onTimeUpdate', 'timeupdate'],
  ['onPlaying', 'playing'],
  ['onWaiting', 'waiting'],
  ['onCanPlay', 'canplay'],
  ['onPlay', 'play'],
  ['onPause', 'pause'],
  ['onProgress', 'progress'],
  ['onEnded', 'ended'],
  ['onError', 'error'],
] as const

/**
 * The music bar's audio element, owned rather than rendered: a song prepared ahead brings its own
 * (already buffering), and one handed to the fader keeps playing after the bar changes song.
 */
function AudioSlot({ element, media }: { element: HTMLAudioElement; media: { ref: (element: HTMLMediaElement | null) => void; hidden: boolean } & Partial<Record<(typeof SLOT_EVENTS)[number][0], () => void>> }) {
  const host = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    element.crossOrigin = 'anonymous'
    host.current?.append(element)
    media.ref(element)
    return () => {
      // Fading out: the fader moved it to the page; it plays on there.
      if (!element.dataset.fading) element.remove()
    }
  }, [element])
  useEffect(() => {
    element.hidden = media.hidden
    const bound = SLOT_EVENTS.flatMap(([prop, event]) => {
      const handler = media[prop]
      return handler ? [[event, handler] as const] : []
    })
    bound.forEach(([event, handler]) => element.addEventListener(event, handler))
    return () => bound.forEach(([event, handler]) => element.removeEventListener(event, handler))
  })
  return <span ref={host} />
}

/** A curve in miniature: a bar per band (and the preamp first) around the 0 dB line. */
function CurveMiniature({ curve }: { curve: Curve }) {
  return (
    <span aria-hidden className="relative flex h-12 flex-none items-stretch gap-1">
      <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
      {[curve.preamp, ...curve.bands].map((gain, i) => (
        <span key={i} className={cn('relative w-1.5 rounded-sm bg-foreground/10', i === 0 && 'mr-1.5')}>
          <span
            className={cn('absolute inset-x-0 rounded-sm', i === 0 ? 'bg-muted-foreground' : 'bg-primary')}
            style={{ height: `max(2px, ${(Math.abs(gain) / MAX_GAIN) * 50}%)`, ...(gain >= 0 ? { bottom: '50%' } : { top: '50%' }) }}
          />
        </span>
      ))}
    </span>
  )
}

/** The playing song's card on the music bar: what it is, its genres and sound, its equalizer, and how often it was played. */
/** Hands the full-screen player's props to whoever draws it, before the page is painted: it and the bar change together. */
export function TellSong({ to, song }: { to: (song: NowPlayingProps) => void; song: NowPlayingProps }) {
  useLayoutEffect(() => to(song))
  return null
}

type Song = { item: Schemas['ItemDetail']; title: string; subtitle?: string; poster?: string | null; server?: string; converted: boolean; /** Played from this device's copy. */ offline: boolean; equalizer: Equalizer }

function SongCard({ id, ...song }: Song & { id: string }) {
  return (
    <span
      id={id}
      role="tooltip"
      className="pointer-events-none invisible absolute bottom-full left-0 z-50 mb-4 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl border border-border [background:linear-gradient(var(--popover),var(--popover)),var(--background)] p-4 text-sm text-popover-foreground opacity-0 shadow-xl transition-opacity duration-150 group-hover/song:visible group-hover/song:opacity-100 group-hover/song:delay-300 group-has-[:focus-visible]/song:visible group-has-[:focus-visible]/song:opacity-100"
    >
      <SongFacts {...song} />
    </span>
  )
}

/** The song's facts, in its card on the bar and in the full player's details. */
function SongFacts(props: Song & { /** The full player shows the cover and names already. */ bare?: boolean }) {
  const { item, equalizer } = props
  const genres = item.genres ?? []
  const choice = equalizerChoice(equalizer, genres, item.family_genres)
  const why = { off: '', style: `from your style “${choice.style}”`, genre: 'the genre preset', all: 'for all music' }[choice.why]
  const quality = [audioFormat(item.audio_codec), audioDetails(item.bitrate, item.sample_rate, item.audio_channels)].filter(Boolean).join(' · ')
  const about = [props.subtitle, item.year].filter(Boolean).join(' · ')
  return (
    <>
      <span className={cn('flex items-center gap-3', props.bare && 'hidden')}>
        <span className="relative grid size-20 flex-none place-items-center overflow-hidden rounded-md bg-surface-raised">
          <Music className="size-7 text-muted-foreground" aria-hidden="true" />
          {props.poster && <ServerImg server={props.server} src={props.poster} width={80} alt="" className="absolute inset-0 size-full object-cover" />}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">{props.title}</span>
          {about && <span className="block text-muted-foreground">{about}</span>}
        </span>
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Genres</span>
        <span>{genres.length ? genres.join(' · ') : 'No genre yet'}</span>
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Sound</span>
          {props.offline && <TileBadge state="offline" inline />}
        </span>
        {quality && <span>{quality}</span>}
        <span className="text-muted-foreground">{props.converted ? 'Converted for this device' : 'The original file'}</span>
      </span>
      <span className="flex items-center justify-between gap-3">
        <span className="flex flex-col gap-0.5">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Equalizer</span>
          <span>{choice.why === 'off' ? 'Off' : props.offline && appleMobile ? 'Not for songs kept on this device' : `${choice.name}, ${why}`}</span>
        </span>
        {choice.why !== 'off' && !(props.offline && appleMobile) && <CurveMiniature curve={curveFor(equalizer, genres, item.family_genres)} />}
      </span>
      <span className="text-muted-foreground">
        {item.play_count > 0 ? `Played ${item.play_count === 1 ? 'once' : `${item.play_count} times`}${item.last_played_at ? ` · last ${timeAgo(item.last_played_at)}` : ''}` : 'First time'}
      </span>
    </>
  )
}

/** The playing video's card: what it is, its genres, its picture and sound, where it plays from, and how often it was watched. */
function VideoCard(props: { id: string; item: Schemas['ItemDetail']; title: string; subtitle?: string; poster?: string | null; server?: string; fileId?: number; session: PlaybackSession | null; audio: number | null }) {
  const { item, session } = props
  const [info, setInfo] = useState<Schemas['MediaInfo'] | null>(null)
  useEffect(() => {
    if (props.fileId == null) return
    let live = true
    // Offline, the server can't say: the card goes without the picture details.
    unwrap(api(props.server).GET('/api/v1/files/{id}/info', { params: { path: { id: props.fileId } } })).then(
      (found) => live && setInfo(found),
      () => {},
    )
    return () => {
      live = false
    }
  }, [props.fileId, props.server])
  const video = info?.video[0]
  const picture = video ? [versionLabel(video, undefined).replace(' · HDR', ''), video.codec.toUpperCase(), video.hdr].filter(Boolean).join(' · ') : ''
  const track = session?.audio_tracks.find((t) => t.index === props.audio)
  const stream = info?.audio.find((a) => a.index === props.audio) ?? info?.audio.find((a) => a.default) ?? info?.audio[0]
  const sound = [stream ? audioFormat(stream.codec) : null, stream ? audioDetails(null, null, stream.channels) : null, track ? trackLabel(track, '') : stream?.language ? trackLabel(stream, '') : null].filter(Boolean).join(' · ')
  const offline = session?.session_id === LOCAL_SESSION
  const about = [props.subtitle, item.year].filter(Boolean).join(' · ')
  const genres = item.genres ?? []
  return (
    <span
      id={props.id}
      role="tooltip"
      className="pointer-events-none invisible absolute bottom-full left-0 z-50 mb-4 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl border border-border [background:linear-gradient(var(--popover),var(--popover)),var(--background)] p-4 text-sm text-popover-foreground opacity-0 shadow-xl transition-opacity duration-150 group-hover/video:visible group-hover/video:opacity-100 group-hover/video:delay-300 group-has-[:focus-visible]/video:visible group-has-[:focus-visible]/video:opacity-100 group-data-[held]/video:visible group-data-[held]/video:opacity-100"
    >
      <span className="flex items-center gap-3">
        {props.poster && <ServerImg server={props.server} src={props.poster} width={56} alt="" className="aspect-[2/3] w-14 flex-none rounded-md object-cover" />}
        <span className="min-w-0">
          <span className="block font-semibold">{props.title}</span>
          {about && <span className="block text-muted-foreground">{about}</span>}
        </span>
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Genres</span>
        <span>{genres.length ? genres.join(' · ') : 'No genre yet'}</span>
      </span>
      {(picture || sound) && (
        <span className="flex flex-col gap-0.5">
          <span className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Picture and sound</span>
            {offline && <TileBadge state="offline" inline />}
          </span>
          {picture && <span>{picture}</span>}
          {sound && <span>{sound}</span>}
        </span>
      )}
      <span className="flex items-center justify-between gap-3 text-muted-foreground">
        {offline ? 'Played from this device' : session && session.method !== 'direct' ? 'Converted for this device' : 'The original file'}
        {offline && !(picture || sound) && <TileBadge state="offline" inline />}
      </span>
      <span className="text-muted-foreground">
        {item.play_count > 0 ? `Watched ${item.play_count === 1 ? 'once' : `${item.play_count} times`}${item.last_played_at ? ` · last ${timeAgo(item.last_played_at)}` : ''}` : 'First time'}
      </span>
    </span>
  )
}

/** A link when there's somewhere to go, else the same content as plain text. */
