import type { Schemas } from '@lithium/api-client'
import {
  absolute,
  ApiError,
  APPLE,
  GIVE_UP_MS,
  RECONNECT_SHOWN_MS,
  retryable,
  retryDelay,
  BACK_STEP,
  bufferedRanges,
  type Cue,
  cueAt,
  FORWARD_STEP,
  hideAfter,
  initialSubtitle,
  isSubtitleSize,
  parseVtt,
  QUIET_MS,
  qualities,
  SCRUB_HELD_STEP,
  SCRUB_SETTLE_MS,
  SUBTITLE_SCALE,
  type SkipTally,
  type SubtitleSize,
  skipAt,
  skipTally,
  unwrap,
  sameLanguage,
  languageName,
  upNextAt,
  episodeDone,
  syncNotice,
  nextVideo,
  endWait,
  type Wait,
  cacheTrusted,
  failureKind,
  loadSubtitle,
  reopenDelay,
  reopenNow,
  waitWatch,
  skipLanded,
  FROZEN_MS,
  REOPEN_HELD_S,
} from '@lithium/core'
import { router, useLocalSearchParams } from 'expo-router'
import { ArrowLeft } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { artOf, useArtwork, useFeatured } from '@/lib/artwork'
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, useTVEventHandler, View } from 'react-native'
import { Controls, IconButton } from '@/components/player/Controls'
import { PauseOverlay, SkipBubble, SkipButton, Subtitles, UpNext } from '@/components/player/Overlays'
import { PostPlay } from '@/components/player/PostPlay'
import { EpisodeList, SettingsPanel, StreamInfo } from '@/components/player/Panels'
import { SubtitleSearch } from '@/components/player/SubtitleSearch'
import { PlayOn } from '@/components/PlayOn'
import { Button } from '@/components/ui'
import { castControl } from '@/lib/cast'
import { useMenuKey } from '@/lib/menuKey'
import { queue, notice as said, setPaused as pauseMusic } from '@/lib/queue'
import { assistantInfo, assistantReady } from '@/lib/assistant'
import { videoNow } from '@/lib/remote'
import { useTogetherSync } from '@/lib/together'
import { TogetherButton } from '@/components/Together'
import { saving } from '@/lib/saving'
import { type PlayerContext, type PlayerEpisode, playerContext, playInstead } from '@/lib/series'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { flushProgress, queueProgress } from '@/lib/pendingProgress'
import { storage } from '@/lib/storage'
import { addedSubtitle } from '@/lib/subtitles'
import { useSubtitleTiming } from '@/lib/subtitleTiming'
import { Player } from '@/player/Player'
import { cacheAnswers, held as cacheHeld, readAheadUrl, startReadAhead, stopReadAhead, streamState } from '@/lib/readAhead'
import { colors, px, space, type } from '@/theme'
import { crossfade } from '@/lib/crossfade'
import { fadeGain, handover } from '@/lib/videoFade'

/** How often progress is saved while playing; a cast reports its state more often, for the remote. */
const REPORT_EVERY_MS = 10_000
/** Seconds paused before a stream opened too early is opened again (`openFinished`): not at each short pause's start. */
const SWAP_PAUSED_S = 3
const CAST_REPORT_EVERY_MS = 2_000
const SIZE_KEY = 'subtitleSize'

type Panel = 'settings' | 'info' | 'episodes' | 'find'

const optionalNumber = (value: string | undefined) => (value && value !== 'off' ? Number(value) : null)

/**
 * Plays a file with the web's player controls (web components/MediaPlayer.tsx in TV mode), or (with
 * `grant`) a title another device cast here: then it plays as the caster, reports its state to them,
 * and follows their remote.
 */
export default function Screen() {
  // The server of what plays (its key; cast titles: the caster's server): the player reads and reports there.
  const { server } = useLocalSearchParams<{ server?: string }>()
  return (
    <ServerScope server={server}>
      <Play />
    </ServerScope>
  )
}

function Play() {
  const params = useLocalSearchParams<{ file: string; item: string; start: string; title: string; grant?: string; audio?: string; subtitle?: string; from?: string; quality?: string; subimage?: string; fade?: string; quiet?: string }>()
  const { grant } = params
  const fileId = grant ? undefined : Number(params.file)
  const itemId = Number(params.item)
  const { api, server, key, user } = useSession()
  const { inUse, apiFor } = useServers()
  const userRef = useRef(user)
  userRef.current = user
  const [session, setSession] = useState<Schemas['PlaybackSession'] | null>(null)
  const sessionRef = useRef(session)
  sessionRef.current = session
  /** What the player opens: the session's stream, through the read-ahead cache. Kept as it was opened. */
  const [url, setUrl] = useState('')
  const urlRef = useRef(url)
  urlRef.current = url
  const [detail, setDetail] = useState<Schemas['ItemDetail'] | null>(null)
  // The colours of what plays: its own, else those of the screen it was started from (an episode's show).
  const startedOn = useRef(useFeatured()).current
  useArtwork(detail?.colors ? artOf(detail) : startedOn)
  const [context, setContext] = useState<PlayerContext | null>(null)
  const [audio, setAudio] = useState<number | null>(null)
  const [subtitle, setSubtitle] = useState<number | null>(optionalNumber(params.subtitle))
  const subtitleRef = useRef(subtitle)
  subtitleRef.current = subtitle
  const [quality, setQuality] = useState<number | null>(optionalNumber(params.quality))
  const qualityRef = useRef(quality)
  qualityRef.current = quality
  const [size, setSize] = useState<SubtitleSize>('medium')
  const [paused, setPaused] = useState(false)
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const [volume, setVolume] = useState(1)
  /** The second half of a crossfade between videos: the sound rises from silence over these seconds. */
  const [rise, setRise] = useState<number | undefined>(() => (Number(params.fade) > 0 ? 0 : undefined))
  useEffect(() => {
    const seconds = Number(params.fade)
    if (!(seconds > 0)) return
    const started = Date.now()
    const timer = setInterval(() => {
      const progress = (Date.now() - started) / (seconds * 1000)
      setRise(progress >= 1 ? undefined : fadeGain(progress))
      if (progress >= 1) clearInterval(timer)
    }, 100)
    return () => clearInterval(timer)
  }, [])
  /** The session handed to the crossfade layer (its last seconds play there). */
  const handedSession = useRef<string | null>(null)
  const { videos: videoFade } = crossfade.use()
  const [castFrom, setCastFrom] = useState(!!grant)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const loadingRef = useRef(true)
  /** Position in the file (seconds), whatever the session's start. */
  const [position, setPositionState] = useState(Number(params.start) || 0)
  const positionRef = useRef(position)
  const setPosition = (seconds: number) => {
    positionRef.current = seconds
    setPositionState(seconds)
  }
  /** How far the stream is loaded (seconds in the stream). */
  const [loaded, setLoaded] = useState(0)
  // Opened by "Up next", the end screen or Skip credits: the controls stay hidden as it starts.
  const [visible, setVisible] = useState(params.quiet !== '1')
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const [panel, setPanel] = useState<Panel | null>(null)
  const panelRef = useRef(panel)
  panelRef.current = panel
  /** "Find subtitles…" was chosen: its dialog opens once the settings sheet is gone. */
  const findNext = useRef(false)
  /** The ⟲ / ⟳ skips in a row (its target is where playback goes once they settle), for the skip bubble. */
  const [skipped, setSkippedState] = useState<SkipTally | null>(null)
  const skippedRef = useRef<SkipTally | null>(null)
  const setSkipped = (tally: SkipTally | null) => {
    skippedRef.current = tally
    setSkippedState(tally)
  }
  /** The scrubber is being adjusted: the controls stay up. */
  const adjusting = useRef(false)
  /** Until when the stream opening (the next episode, or reopened by a skip) leaves hidden controls hidden. */
  const [quietAtStart] = useState(() => (params.quiet === '1' ? Date.now() + QUIET_MS : 0))
  const quietUntil = useRef(quietAtStart)
  /** "Up next" was dismissed; and the episode played to its end. */
  const [cancelled, setCancelled] = useState(false)
  const [ended, setEnded] = useState(false)
  /** The post-play screen (an episode done, the next one a press away); counting at the natural end only. */
  const [postPlay, setPostPlay] = useState<{ counting: boolean } | null>(null)
  const postPlayRef = useRef(postPlay)
  postPlayRef.current = postPlay
  const autoNext = useRef(false)
  const [cues, setCues] = useState<Cue[]>([])
  const lastReport = useRef(0)
  /** Since when the server can't be reached (0: it can); the retries so far; the next one (web MediaPlayer `recover`). */
  const trouble = useRef(0)
  /** When the server first failed to answer, in this run of failures: "Reconnecting…" only after `RECONNECT_SHOWN_MS` of them. */
  const unreachable = useRef(0)
  const attempts = useRef(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [reconnecting, setReconnecting] = useState(false)
  /** Playback has started since the last open (a wait before that is its own loading). */
  const played = useRef(false)
  /** The wait for data in progress, told to the server once it ends (the Logs page shows it); a seek asked since the last play. */
  const wait = useRef<Wait | null>(null)
  const seeking = useRef(false)
  /** Streams opened in a row that never played (`reopenDelay`, `cacheTrusted`). */
  const failedOpens = useRef(0)
  /** The lost stream a new one was asked for: once each (opening takes longer than a tick of the clock). */
  const replacing = useRef('')
  /** Waits while the cache held what's next: after two, the stream comes from the server itself. */
  const cacheWaits = useRef(0)
  const recovering = useRef(false)
  /** Bumped by every open: one that answers after a newer one (a seek meanwhile) closes its session. */
  const opens = useRef(0)
  const seekRef = useRef<((seconds: number) => void) | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pendingTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef<ReturnType<typeof setInterval>>(undefined)
  /** The clock the player last said. */
  const lastTick = useRef(0)
  /** When that clock last moved. */
  const movedAt = useRef(0)
  /** Waiting because the clock stood still, though the player never said it waits: over once it moves. */
  const frozen = useRef(false)
  /** A skip in the stream under way: until the player is there, its clock still says where it was. */
  const skipping = useRef<{ from: number; to: number; since: number } | null>(null)

  /** The stream opened again in place, once finished (`openFinished`): the session it was, where it goes on, how many times. */
  const [finished, setFinished] = useState({ session: '', at: 0, times: 0 })
  /** Until that player shows its picture, its loading isn't a wait. */
  const swapping = useRef(false)

  // Before the stream says, the file's known length.
  const duration = session?.duration ?? detail?.length ?? 0
  const offset = session?.method === 'direct' ? 0 : (session?.start ?? 0)

  const start = useCallback(
    // `behind`: the stream before plays on (from the cache) until this one is there.
    async (at: number, audioStream: number | null, behind = false): Promise<Schemas['PlaybackSession'] | null> => {
      // Reopened while waiting: that wait is told, with the session it waited on.
      if (wait.current) endOfWaitRef.current(true)
      setError('')
      if (!behind) {
        setLoading(true)
        loadingRef.current = true
      }
      const previous = sessionRef.current
      const run = ++opens.current
      try {
        // Image subtitles are drawn in by the server: asked for at once when chosen before playing ("Play with…").
        const image = previous ? previous.subtitle_tracks.find((t) => t.index === subtitleRef.current)?.image : params.subimage === '1'
        const body = { capabilities: APPLE, start: at, audio_stream: audioStream, subtitle_stream: image ? subtitleRef.current : null, max_bitrate: qualityRef.current }
        const listening = startReadAhead()
        const next = await unwrap(
          grant
            ? api.POST('/api/v1/cast/grants/{grant}/playback', { params: { path: { grant } }, body })
            : api.POST('/api/v1/files/{id}/playback', { params: { path: { id: Number(params.file) } }, body }),
        )
        await listening
        if (run !== opens.current) {
          if (server) void fetch(absolute(server, `/api/v1/playback/${next.session_id}`), { method: 'DELETE' }).catch(() => {})
          return null
        }
        const stream = server ? absolute(server, next.url) : ''
        setUrl(readAheadUrl(stream, next.method !== 'direct' && cacheTrusted(failedOpens.current + cacheWaits.current)))
        skipping.current = null
        swapping.current = false
        frozen.current = false
        setSession(next)
        setLoading(true)
        loadingRef.current = true
        played.current = false
        // Read at once by a subtitle just added (`subtitleAdded`), before the next render.
        sessionRef.current = next
        setAudio(next.audio_stream ?? null)
        // Playing on meanwhile, it's further than when this was asked: a second seen again, never one missed.
        setPosition(at)
        if (!previous) {
          // First open: the caster's or "Play with…"'s choice ('off' for none), else the person's subtitle preference (forced by default).
          const language = next.audio_tracks.find((t) => t.index === next.audio_stream)?.language
          setSubtitle(grant || params.subtitle ? optionalNumber(params.subtitle) : initialSubtitle(next.subtitle_tracks, language, userRef.current ?? { subtitle_mode: 'forced' }))
        }
        return next
      } catch (e) {
        if (run !== opens.current) return null
        // Out of reach, timed out, or the server busy: tried again, with growing waits, for a while.
        trouble.current ||= Date.now()
        const status = e instanceof ApiError ? e.status : 0
        if (retryable(status) && Date.now() - trouble.current < GIVE_UP_MS) {
          // Only a server out of reach for a while says so: a blip, or a busy server, shows the spinner.
          if (status === 0) outOfReach()
          clearTimeout(retryTimer.current)
          retryTimer.current = setTimeout(() => void startRef.current(at, audioStream, behind), retryDelay(attempts.current++))
          return null
        }
        trouble.current = 0
        unreachable.current = 0
        setReconnecting(false)
        setError((e as Error).message)
        setLoading(false)
        return null
      }
    },
    [api, params.file, grant, server],
  )
  const startRef = useRef(start)
  startRef.current = start

  /** The wait in progress ended (played again, or reopened): the server logs it (core `waits`). */
  function endOfWait(reopened: boolean) {
    const current = wait.current
    wait.current = null
    const session = sessionRef.current
    if (!current || !session || !server) return
    const report = endWait(current, Date.now(), reopened)
    if (!report) return
    const url = absolute(server, `/api/v1/playback/${encodeURIComponent(session.session_id)}/waits`)
    const send = (body: object) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    // A server older than the app refuses what the cache says.
    void send({ ...report, ...cacheAnswers(session.session_id) }).then((r) => (r.status === 204 || r.status === 404 ? r : send(report))).catch(() => {})
  }
  const endOfWaitRef = useRef(endOfWait)
  endOfWaitRef.current = endOfWait

  /** Data flows again: the trouble is over. */
  const settled = () => {
    if (!trouble.current) return
    clearTimeout(retryTimer.current)
    trouble.current = 0
    unreachable.current = 0
    attempts.current = 0
    failedOpens.current = 0
    setReconnecting(false)
  }

  /** The server didn't answer: "Reconnecting…" once it has failed to answer for a while, so twice in a row at least (one slow answer shows the spinner only). */
  function outOfReach() {
    unreachable.current ||= Date.now()
    if (Date.now() - unreachable.current >= RECONNECT_SHOWN_MS) setReconnecting(true)
  }

  /**
   * The player failed or waited too long: the server is checked; out of reach, it waits (growing
   * waits) and checks again; reachable, a new session from where it was, at once or, when the last
   * ones never played, after growing waits. An error only after `GIVE_UP_MS` without playing.
   */
  async function recover(message: string) {
    if (!server || recovering.current) return
    recovering.current = true
    try {
      await reopen(server, message)
    } finally {
      recovering.current = false
    }
  }
  async function reopen(server: string, message: string) {
    const current = sessionRef.current
    clearTimeout(retryTimer.current)
    trouble.current ||= Date.now()
    if (Date.now() - trouble.current > GIVE_UP_MS) {
      trouble.current = 0
      unreachable.current = 0
      setReconnecting(false)
      setError(message)
      setLoading(false)
      return
    }
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 5000)
    const reached = await fetch(absolute(server, '/api/v1/health'), { signal: abort.signal }).then((r) => r.ok, () => false)
    clearTimeout(timer)
    // Opened anew meanwhile (a seek, another quality).
    if (sessionRef.current !== current) return
    if (!reached) {
      // A stream opened again shows the spinner only; "Reconnecting…" only for a server out of reach.
      outOfReach()
      retryTimer.current = setTimeout(() => void recoverRef.current(message), retryDelay(attempts.current++))
      return
    }
    unreachable.current = 0
    if (current && !played.current) failedOpens.current++
    const delay = reopenDelay(failedOpens.current)
    const again = () => startRef.current(positionRef.current, audioRef.current, played.current && !loadingRef.current)
    if (delay) retryTimer.current = setTimeout(() => void again(), delay)
    else await again()
  }
  const recoverRef = useRef(recover)
  recoverRef.current = recover
  /** The server no longer has this stream: a new one, asked for once (then `reopen` and `start` try again on their own). */
  function replace(session: string) {
    if (replacing.current === session) return
    replacing.current = session
    void recoverRef.current('Lost the connection to the server.')
  }
  const audioRef = useRef(audio)
  audioRef.current = audio

  // Waiting for data after playing started: opened again after 3 s when the TV holds what's next (its
  // player is stuck: waiting longer changes nothing), after 8 s when it doesn't, and at once when the
  // server is known not to have the stream any more.
  useEffect(() => {
    if (!loading || !played.current || paused || !session) return
    // The cache may be what doesn't answer: it listens again, on the same address.
    void startReadAhead()
    const lost = 'Lost the connection to the server.'
    const watch = waitWatch()
    const wait = setInterval(() => {
      const stuck = watch(cacheHeld(session.session_id, positionRef.current - (session.method === 'direct' ? 0 : session.start)) ?? 0)
      if (!stuck) return
      clearInterval(wait)
      if (stuck === 'player') cacheWaits.current++
      void recoverRef.current(lost)
    }, 1000)
    const gone = setInterval(() => streamState(session.session_id).gone && replace(session.session_id), 500)
    return () => {
      clearInterval(wait)
      clearInterval(gone)
    }
  }, [loading, paused, session])

  // A clock that stands still while it should play is a wait too: AVPlayer doesn't always say so (after a
  // skip whose data never comes, the picture just stays), and nothing would open the stream again.
  useEffect(() => {
    if (paused || ended || !session) return
    movedAt.current = Date.now()
    const watch = setInterval(() => {
      const atEnd = session.duration != null && positionRef.current >= session.duration - 2
      if (!played.current || loadingRef.current || atEnd || handedSession.current || Date.now() - movedAt.current < FROZEN_MS) return
      swapping.current = false
      frozen.current = true
      onLoadingRef.current(true)
    }, 500)
    return () => clearInterval(watch)
  }, [paused, ended, session])

  /** The same stream in a new player, where it was: opened finished, AVPlayer loads it to its end. */
  function openFinished(session: string) {
    const at = lastTick.current
    skipping.current = { from: 0, to: at, since: Date.now() }
    swapping.current = true
    frozen.current = false
    setFinished((before) => ({ session, at, times: before.times + 1 }))
  }
  const openFinishedRef = useRef(openFinished)
  openFinishedRef.current = openFinished
  // AVPlayer stops loading, some time in, a stream it opened before its conversion was finished (`streamState`):
  // it's opened again during a pause, where it doesn't show, or right before that time if none came.
  useEffect(() => {
    if (!session || session.method === 'direct' || ended || finished.session === session.session_id) return
    let pausedFor = 0
    const watch = setInterval(() => {
      const stream = streamState(session.session_id)
      if (!stream.stale || stream.gone || !played.current || loadingRef.current || skipping.current || handedSession.current) return
      pausedFor = pausedRef.current ? pausedFor + 1 : 0
      if (stream.due || pausedFor >= SWAP_PAUSED_S) openFinishedRef.current(session.session_id)
    }, 1000)
    return () => clearInterval(watch)
  }, [session, ended, finished.session])

  // Back in the app: the cache answers again (tvOS closed it), and a stream that ended meanwhile (unused,
  // or the server restarted) is opened anew where it was, paused as it was left: Play then plays.
  useEffect(() => {
    const listening = AppState.addEventListener('change', (state) => {
      const current = sessionRef.current
      if (state !== 'active' || !current || !server) return
      void (async () => {
        await startReadAhead()
        const stream = absolute(server, current.url)
        const status = await fetch(stream, { method: 'HEAD' }).then((r) => r.status, () => 0)
        if (sessionRef.current !== current) return
        const moved = urlRef.current !== stream && urlRef.current !== readAheadUrl(stream, true)
        if (moved || failureKind({ status }) === 'gone') void startRef.current(positionRef.current, audioRef.current)
      })()
    })
    return () => listening.remove()
  }, [server])

  // Paused, the session would end after a while unused: a light request keeps it while the player is open.
  useEffect(() => {
    if (!paused || !session || !server) return
    const keep = setInterval(() => void fetch(absolute(server, session.url), { method: 'HEAD' }).catch(() => {}), 20_000)
    return () => clearInterval(keep)
  }, [paused, session, server])

  // One thing plays at a time: the music pauses while a video plays (web lib/onePlaying.ts).
  useEffect(() => pauseMusic(true), [])
  useEffect(() => {
    void start(positionRef.current, optionalNumber(params.audio))
    void storage.get(SIZE_KEY).then((saved) => isSubtitleSize(saved) && setSize(saved), () => {})
  }, [start])

  // The title, its season and the next episode.
  useEffect(() => {
    if (!itemId) return
    let live = true
    void (async () => {
      try {
        const found = await unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id: itemId } } }))
        if (!live) return
        setDetail(found)
        const shown = await playerContext(
          apiFor,
          inUse.map((s) => s.key),
          key,
          found,
        )
        if (live) setContext(shown)
      } catch {
        // A cast title this account can't open: the caster's title is enough.
      }
    })()
    return () => {
      live = false
    }
  }, [api, key, itemId])

  // Text subtitles, drawn here: the chosen track's cues.
  const track = session?.subtitle_tracks.find((t) => t.index === subtitle && !t.image && t.url)
  const timing = useSubtitleTiming(grant ? null : api, session?.session_id, track)
  const notice = syncNotice(timing.syncing, timing.outcome)
  useEffect(() => {
    // A new timing keeps the cues shown until the retimed ones come.
    if (!timing.version) setCues([])
    if (!track?.url || !server) return
    const abort = new AbortController()
    const url = absolute(server, track.url) + (timing.version ? `?v=${timing.version}` : '')
    loadSubtitle(url, positionRef.current, abort.signal, (text) => setCues(parseVtt(text))).catch(() => {})
    return () => abort.abort()
  }, [track?.url, server, session?.session_id, timing.version])

  const report = useCallback(
    (force = false, stopped = false) => {
      if (!session) return
      const every = grant ? CAST_REPORT_EVERY_MS : REPORT_EVERY_MS
      if (!force && Date.now() - lastReport.current < every) return
      lastReport.current = Date.now()
      if (grant) {
        const { duration: length, audio_tracks, subtitle_tracks } = session
        const body = { grant, position: positionRef.current, duration: length ?? 0, paused, stopped, volume, audio_stream: audio, subtitle_stream: subtitle, audio_tracks, subtitle_tracks }
        void api.PUT('/api/v1/cast/state', { body }).catch(() => {})
      } else if (session.duration) {
        const body = { position: positionRef.current, duration: session.duration }
        const save = api
          .PUT('/api/v1/items/{id}/progress', { params: { path: { id: itemId } }, body })
          .then(
            // Reached: what was kept while it couldn't be is sent now.
            ({ response }) => {
              if (!server) return
              // The server failing (restarting): kept, as when it can't be reached.
              if (response.status >= 500) return void queueProgress(server, itemId, body.position, body.duration)
              void flushProgress(server, (p) => api.PUT('/api/v1/items/{id}/progress', { params: { path: { id: p.itemId } }, body: { position: p.position, duration: p.duration, played_at: p.playedAt, played_seconds: p.seconds } }).then(({ response }) => response.status >= 500 && Promise.reject(new Error(String(response.status)))))
            },
            // Not reached: kept on the device until it is.
            () => {
              if (server) void queueProgress(server, itemId, body.position, body.duration)
            },
          )
          .catch(() => {})
        if (stopped) saving.current = save
      }
    },
    [api, itemId, session, grant, paused, volume, audio, subtitle],
  )

  // Leaving: save where we are (a cast ends) and stop the server's conversion. The save starts as the
  // screen unmounts, before the title page underneath reloads (it waits for `saving`), and before the
  // next effect's cleanup stops the session (cleanups run in order).
  const latestReport = useRef(report)
  latestReport.current = report
  useEffect(() => () => latestReport.current(true, true), [])
  useEffect(() => {
    const id = session?.session_id
    return () => {
      if (id) stopReadAhead(id)
      // Handed to the crossfade layer: it stops the session once its end has played.
      if (id && server && handedSession.current !== id) void fetch(absolute(server, `/api/v1/playback/${id}`), { method: 'DELETE' }).catch(() => {})
    }
  }, [session, server])
  useEffect(
    () => () => {
      clearTimeout(hideTimer.current)
      clearTimeout(pendingTimer.current)
      clearTimeout(retryTimer.current)
      clearInterval(held.current)
      // One still opening closes its session when it answers.
      opens.current++
    },
    [],
  )

  /**
   * Shows the controls; they hide again after 3 s without a press while playing, or after 5 s
   * paused (the pause screen then shows). Never while a panel is open or the scrubber is adjusted.
   */
  function reveal() {
    setVisible(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => !panelRef.current && !adjusting.current && setVisible(false), hideAfter(pausedRef.current))
  }
  const close = () => router.back()
  function toggle() {
    pausedRef.current = !pausedRef.current
    setPaused(pausedRef.current)
    group.playing(!pausedRef.current)
    reveal()
  }
  /** The player waits for data, or plays (again). */
  function onLoading(waiting: boolean) {
    if (swapping.current) {
      swapping.current = waiting
      movedAt.current = Date.now()
      return
    }
    // Playing again after a start or a wait shows the controls, as the web's `playing` event
    // (not after a skip with them hidden).
    if (!waiting && loadingRef.current && Date.now() > quietUntil.current) reveal()
    if (waiting && !wait.current) {
      const kind = seeking.current ? 'seek' : played.current ? 'stall' : 'start'
      const at = positionRef.current - offset
      wait.current = { since: Date.now(), kind, position: positionRef.current, ahead: Math.max(0, loaded - at), held: session ? cacheHeld(session.session_id, at) : null }
    }
    if (!waiting) {
      frozen.current = false
      played.current = true
      seeking.current = false
      endOfWait(false)
    }
    loadingRef.current = waiting
    setLoading(waiting)
    group.buffering(waiting)
  }
  const onLoadingRef = useRef(onLoading)
  onLoadingRef.current = onLoading
  /**
   * Seeks in the file: a file, or a conversion that's finished, in place; one still under way (a
   * growing playlist AVPlayer treats as live) restarts there. `quiet` leaves hidden controls hidden.
   */
  function seek(target: number, quiet = false) {
    const current = sessionRef.current
    if (!current) return
    target = Math.max(0, Math.min(current.duration || target, target))
    seeking.current = true
    const local = target - current.start
    const stream = streamState(current.session_id)
    const inPlace = local >= 0 && played.current && stream.ended && (!stream.gone || (cacheHeld(current.session_id, local) ?? 0) > REOPEN_HELD_S)
    if (current.method === 'direct' || inPlace) {
      const to = current.method === 'direct' ? target : local
      skipping.current = { from: lastTick.current, to, since: Date.now() }
      // Being opened again (`openFinished`): that player starts there instead.
      if (swapping.current) setFinished((before) => ({ ...before, at: to }))
      seekRef.current?.(to)
    } else void start(target, audio)
    setPosition(target)
    setEnded(false)
    group.seeked(target)
    if (quiet) quietUntil.current = Date.now() + QUIET_MS
    else reveal()
  }
  const seekLatest = useRef(seek)
  seekLatest.current = seek
  // Watch together: the group on this title drives play, pause and position (lib/together.ts).
  const group = useTogetherSync(grant ? null : server, itemId, {
    play: () => {
      pausedRef.current = false
      setPaused(false)
    },
    pause: () => {
      pausedRef.current = true
      setPaused(true)
    },
    seek: (seconds) => seekLatest.current(seconds, true),
    paused: () => pausedRef.current,
    position: () => positionRef.current,
  })
  /**
   * ⟲ / ⟳ (the buttons, or a click or swipe with the controls hidden): the skip bubble adds it up, and
   * playback follows once they settle. Hidden controls stay hidden.
   */
  function skipBy(seconds: number) {
    setSkipped(skipTally(skippedRef.current, seconds, positionRef.current, duration, Date.now()))
    clearTimeout(pendingTimer.current)
    pendingTimer.current = setTimeout(() => {
      const to = skippedRef.current?.target
      setSkipped(null)
      if (to != null) seekLatest.current(to, !visibleRef.current)
    }, SCRUB_SETTLE_MS)
  }

  function chooseAudio(index: number) {
    if (index === audio) return
    void start(positionRef.current, index)
  }
  function chooseSubtitle(index: number | null) {
    const tracks = sessionRef.current?.subtitle_tracks
    const wasImage = tracks?.find((t) => t.index === subtitleRef.current)?.image
    const isImage = tracks?.find((t) => t.index === index)?.image
    setSubtitle(index)
    // Image subtitles are drawn into the picture by the server; switching to or from them restarts
    // (`start` reads the new choice).
    subtitleRef.current = isImage ? index : null
    if (wasImage || isImage) void start(positionRef.current, audio)
    subtitleRef.current = index
  }
  function chooseQuality(value: number | null) {
    if (value === quality) return
    setQuality(value)
    qualityRef.current = value
    void start(positionRef.current, audio)
  }
  // Subtitles in the person's language, translated by their assistant when the file has none (web MediaPlayer).
  const [translating, setTranslating] = useState(false)
  assistantInfo.use()
  const wantedLanguage = user?.subtitle_language || 'en'
  const textTracks = session?.subtitle_tracks.filter((t) => !t.image && t.url) ?? []
  const toTranslate = textTracks.find((t) => t.index === subtitle) ?? textTracks[0]
  const canTranslate = !!session && !grant && assistantReady(key) && !!toTranslate && !session.subtitle_tracks.some((t) => sameLanguage(t.language, wantedLanguage))
  async function translateSubtitles() {
    const name = toTranslate?.url && /\/subtitles\/([^/]+)\.vtt/.exec(toTranslate.url)?.[1]
    if (!session || !name) return
    setTranslating(true)
    try {
      await unwrap(api.POST('/api/v1/playback/{session}/subtitles/{name}/translate', { params: { path: { session: session.session_id, name } }, body: { language: wantedLanguage } }))
      await subtitleAdded(wantedLanguage)
    } catch (e) {
      said.set({ text: `Couldn’t translate them: ${(e as Error).message}`, tone: 'error' })
    } finally {
      setTranslating(false)
    }
  }
  /** A subtitle was just downloaded: the tracks reload (a new session, where we are) and it's chosen. */
  async function subtitleAdded(language: string) {
    const current = await start(positionRef.current, audio)
    const added = current && addedSubtitle(current.subtitle_tracks, language)
    if (added) chooseSubtitle(added.index)
  }
  function changeSize(value: SubtitleSize) {
    setSize(value)
    void storage.set(SIZE_KEY, value).catch(() => {})
  }
  function openPanel(which: Panel | null) {
    setPanel(which)
    panelRef.current = which
    if (!which) reveal()
  }

  // A video from the queue (Play or Shuffle on a library, a playlist, a folder of videos) goes on to
  // the queue's next video; the queue stays put away meanwhile (MusicPlayer), and keeps its place.
  const queued = queue.use()
  const queueTo = grant ? null : nextVideo(queued, key, itemId)
  const queueNext = queueTo == null ? undefined : queued!.items[queueTo]
  const next: PlayerEpisode | undefined = queueNext
    ? { id: queueNext.item.id, server: queueNext.server, label: queueNext.item.show_title ?? 'From your queue', title: queueNext.item.title, watched: false, progress: 0, poster: queueNext.item.poster_url ?? null }
    : context?.next
  // The intro and credits the server found in the file (web MediaPlayer).
  const markers = session?.markers ?? undefined
  const upNextShows = !!next && duration > 0 && !error && (ended || (!cancelled && position >= upNextAt(duration, markers?.credits?.start)))
  const skip = error ? null : skipAt(position, markers, upNextShows)
  // An episode's next one (not a queue's next video, which plays on).
  const postPlays = !!next && !queueNext && !grant && !error
  /** Leaving once the episode counts as watched: the next one is offered first (leaving again leaves). */
  function offerNext() {
    if (!postPlays || postPlayRef.current || !episodeDone(positionRef.current, duration, markers?.credits?.start)) return false
    pausedRef.current = true
    setPaused(true)
    openPanel(null)
    clearTimeout(hideTimer.current)
    setVisible(false)
    setPostPlay({ counting: false })
    return true
  }
  const leave = () => void (offerNext() || close())
  /** Skip intro or credits: jumps without bringing up the controls (web MediaPlayer). */
  function skipPast(to: number) {
    seek(to, true)
    clearTimeout(hideTimer.current)
    setVisible(false)
  }
  function playNext(episode = next, fade?: number) {
    if (autoNext.current || !episode) return
    autoNext.current = true
    // The queue moves to it, still put away (a closed queue doesn't open the title page again).
    if (queueNext && episode.id === queueNext.item.id) queue.set((state) => state && { ...state, index: queueTo!, closed: true, paused: true })
    playInstead(apiFor(episode.server), episode.server, episode.id, { quiet: '1', ...(fade ? { fade: String(fade) } : {}) }).catch((e: Error) => {
      autoNext.current = false
      setError(e.message)
    })
  }

  // The Siri Remote: Play/Pause anywhere; with the controls hidden, a click or swipe left/right moves
  // 10 s back or 30 s ahead (held: 30 s steps) without showing them, and Down shows them.
  // While they show, every press and swipe keeps them up (focus moves too: the root's `onFocus`).
  useTVEventHandler((event) => {
    if (panelRef.current || postPlayRef.current) return
    const kind = event.eventType
    if (kind === 'select' || kind === 'pan') {
      if (visibleRef.current) reveal()
      return
    }
    if (['focus', 'blur', 'longSelect', 'menu', 'longPlayPause'].includes(kind)) return
    if (kind === 'playPause') {
      if (event.eventKeyAction !== 0) toggle()
      return
    }
    const sign = /left/i.test(kind) ? -1 : /right/i.test(kind) ? 1 : 0
    const long = kind.startsWith('long')
    if (long) clearInterval(held.current)
    if (visibleRef.current) return reveal()
    // Hidden, only Down (and OK, which also plays or pauses) brings the controls up.
    if (!sign) return void (/down/i.test(kind) && reveal())
    if (long) {
      if (event.eventKeyAction === 0) held.current = setInterval(() => skipBy(sign * SCRUB_HELD_STEP), 150)
    } else if (event.eventKeyAction !== 0) skipBy(sign < 0 ? -BACK_STEP : FORWARD_STEP)
  })
  // Menu closes a panel first (the panels' own Menu closes them too), then hides the controls, else
  // leaves the player.
  useMenuKey(() => {
    if (postPlayRef.current) return false
    if (panelRef.current) openPanel(null)
    else if (visibleRef.current && !error) {
      clearTimeout(hideTimer.current)
      setVisible(false)
    } else return offerNext()
    return true
  })

  // Cast: changes reach the remote at once, and a heartbeat keeps it sure this screen is there.
  useEffect(() => {
    if (grant) report(true)
  }, [paused, volume, audio, subtitle, session])
  useEffect(() => {
    if (!grant) return
    const banner = setTimeout(() => setCastFrom(false), 5000)
    const heartbeat = setInterval(() => latestReport.current(), CAST_REPORT_EVERY_MS)
    return () => {
      clearTimeout(banner)
      clearInterval(heartbeat)
    }
  }, [grant])
  // The caster's remote.
  useEffect(() => {
    if (!grant) return
    castControl.current = (command) => {
      if (command.action === 'play' || command.action === 'pause') {
        pausedRef.current = command.action === 'pause'
        setPaused(pausedRef.current)
        reveal()
      } else if (command.action === 'volume') setVolume(command.value)
      else if (command.action === 'subtitle') chooseSubtitle(command.value ?? null)
      else if (command.action === 'audio') chooseAudio(command.value)
      else if (command.action === 'seek') seekLatest.current(command.value)
      else router.back()
    }
    return () => {
      castControl.current = null
    }
  })

  // The person's other apps and agents see and drive this video (lib/remote.ts).
  useEffect(() => {
    videoNow.set({
      kind: 'video',
      ref: `s-${key}-${itemId}`,
      title: context?.title ?? detail?.title ?? params.title ?? '',
      subtitle: context?.subtitle ?? null,
      poster: context?.poster ?? detail?.poster_url ?? null,
      paused,
      position,
      duration,
      toggle,
      seek: (to) => seekLatest.current(to),
      next: next ? () => playNext() : undefined,
      stop: close,
    })
  })
  useEffect(() => () => videoNow.set(null), [])

  // A failed stream (the network dropped): the recovery path, not an error at once.
  const onError = useCallback((message: string) => void recoverRef.current(message), [])
  const title = context?.title ?? detail?.title ?? params.title ?? ''
  const buffered = bufferedRanges([{ start: 0, end: loaded }], offset, duration)

  return (
    <View style={{ flex: 1, backgroundColor: 'black' }} onFocus={() => void (visibleRef.current && reveal())}>
      {session && server && (
        <Player
          key={`${session.session_id} ${finished.session === session.session_id ? finished.times : 0}`}
          url={url}
          hls={session.method !== 'direct'}
          seekTo={session.method === 'direct' ? session.start : finished.session === session.session_id ? finished.at : 0}
          paused={paused}
          title={title}
          // Not the stop at the end, where the next episode follows.
          onPlayingChange={(playing) => playing === pausedRef.current && !(duration > 0 && positionRef.current >= duration - 1) && toggle()}
          volume={grant ? volume : rise}
          seekRef={seekRef}
          onTime={(t, playable) => {
            // The clock moves: it plays (a player that failed can still say 0).
            // On what's left of a lost stream, the trouble goes on until the new one plays.
            const gone = session.method !== 'direct' && streamState(session.session_id).gone
            if (!paused && played.current && !gone && t !== lastTick.current) settled()
            // The server lost the stream (it restarted): a new one, once little is left of what's held.
            const left = duration - (offset + t)
            if (gone && !paused && reopenNow(cacheHeld(session.session_id, t) ?? 0, left)) replace(session.session_id)
            // No watch on what's loaded ahead (as the web's `loadWatch`): AVPlayer's loaded range stops
            // growing when it holds enough, which read as stuck and reopened healthy streams. A
            // starved player shows as waiting, which the check above handles.
            if (t !== lastTick.current) movedAt.current = Date.now()
            lastTick.current = t
            // Still where the skip left from: the position stays where the person asked.
            const skip = skipping.current
            if (skip && !skipLanded(skip, t, Date.now())) return
            skipping.current = null
            if (frozen.current && movedAt.current >= Date.now() - 100) onLoading(false)
            setPosition(offset + t)
            setLoaded(playable)
            report()
            // A crossfade between the queue's videos: its last seconds go on in the layer above every
            // screen, its sound falling, while the next video opens under it, its sound rising.
            const overlap = Math.min(videoFade, duration / 2)
            if (queueNext && overlap > 0 && !paused && !handedSession.current && left <= overlap && left > 1) {
              handedSession.current = session.session_id
              const stream = absolute(server, session.url)
              handover.set({
                url: stream,
                hls: session.method !== 'direct',
                at: () => lastTick.current,
                seconds: left,
                ready: () => playNext(next, overlap),
                done: () => void fetch(absolute(server, `/api/v1/playback/${session.session_id}`), { method: 'DELETE' }).catch(() => {}),
                cancel: () => (handedSession.current = null),
              })
            }
          }}
          onLoading={onLoading}
          onEnd={() => {
            report(true, true)
            setEnded(true)
            if (postPlays) setPostPlay({ counting: !cancelled })
            else if (next && !cancelled) playNext()
            else if (!next) router.back()
            else reveal()
          }}
          onError={onError}
        />
      )}
      <Subtitles text={cueAt(cues, position - offset)} scale={SUBTITLE_SCALE[size]} />

      {loading && !error && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <ActivityIndicator color={colors.foreground} size="large" accessibilityLabel="Loading" />
          {reconnecting && <Text style={[type.body, { color: colors.foreground, marginTop: space[4] }]}>Reconnecting…</Text>}
        </View>
      )}

      {castFrom && params.from ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: space[6], alignSelf: 'center', paddingHorizontal: space[5], paddingVertical: space[2], borderRadius: 9999, backgroundColor: 'rgba(0,0,0,0.7)' }}>
          <Text style={[type.body, { color: colors.foreground }]}>{`Cast from ${params.from}`}</Text>
        </View>
      ) : null}

      {notice ? (
        <View pointerEvents="none" accessibilityLiveRegion="polite" style={{ position: 'absolute', top: space[6], right: space[6], flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[5], paddingVertical: space[2], borderRadius: 9999, backgroundColor: 'rgba(0,0,0,0.7)' }}>
          {timing.syncing && <ActivityIndicator color={colors.foreground} />}
          <Text style={[type.body, { color: colors.foreground }]}>{notice}</Text>
        </View>
      ) : null}

      {paused && !visible && !loading && !error && session && !postPlay && <PauseOverlay title={title} subtitle={context?.subtitle} overview={context?.overview ?? detail?.overview} />}

      {skipped && !error && <SkipBubble tally={skipped} />}

      {error ? (
        // The web's error screen: what happened, Try again (where it was) and Back.
        <>
          <View accessibilityRole="alert" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[6] }]}>
            <View style={{ maxWidth: px(448), alignItems: 'center', gap: space[6] }}>
              <View style={{ alignItems: 'center', gap: space[2] }}>
                <Text style={[type.bodyLg, { fontWeight: '500', color: colors.foreground, textAlign: 'center' }]}>This can’t play right now.</Text>
                <Text style={[type.body, { color: 'rgba(255,255,255,0.7)', textAlign: 'center' }]}>{error}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                <Button primary label="Try again" autoFocus onPress={() => void start(positionRef.current, audio)} />
                <Button label="Back" onPress={close} />
              </View>
            </View>
          </View>
          <View style={{ position: 'absolute', top: 0, left: 0, flexDirection: 'row', paddingHorizontal: space[6], paddingTop: space[5] }}>
            <IconButton label="Close player" icon={ArrowLeft} iconSize={px(24)} onPress={close} />
          </View>
        </>
      ) : postPlay && next ? (
        <PostPlay finished={{ title, subtitle: context?.subtitle, poster: context?.poster ?? detail?.poster_url ?? null, server: key }} next={next} counting={postPlay.counting} onPlay={() => playNext()} onClose={close} />
      ) : visible ? (
        <Controls
          title={title}
          subtitle={context?.subtitle}
          poster={context?.poster ?? detail?.poster_url}
          posterWide={detail?.kind === 'episode' || detail?.kind === 'video'}
          to={grant ? undefined : context?.to}
          subtitleTo={grant ? undefined : context?.subtitleTo}
          paused={paused}
          fileId={fileId}
          position={position}
          duration={duration}
          buffered={buffered}
          pending={skipped?.target ?? null}
          onClose={leave}
          onSeek={seek}
          onSkip={skipBy}
          onAdjusting={(on) => {
            adjusting.current = on
            if (!on) reveal()
          }}
          onToggle={toggle}
          onNext={next ? () => playNext() : undefined}
          onEpisodes={context?.episodes ? () => openPanel('episodes') : undefined}
          onSettings={() => openPanel('settings')}
          onInfo={() => openPanel('info')}
          together={group.active ? <TogetherButton /> : undefined}
          cast={!grant && detail ? <PlayOn compact item={detail} start={() => positionRef.current} tracks={() => ({ audio_stream: audio, subtitle_stream: subtitle })} onCast={close} /> : undefined}
        />
      ) : (
        // Hidden controls: OK plays or pauses (as on the web, where Play keeps the focus) and shows them.
        <Pressable focusable hasTVPreferredFocus={!skip && !upNextShows} accessibilityRole="button" accessibilityLabel={paused ? 'Play' : 'Pause'} accessibilityHint="Shows the controls" onPress={toggle} style={StyleSheet.absoluteFill} />
      )}

      {skip && !postPlay && <SkipButton label={skip.label} focus={!visible} onSkip={() => (skip.to !== 'next' ? skipPast(skip.to) : next ? playNext() : close())} />}
      {upNextShows && next && !postPlay && <UpNext next={next} counting={!cancelled && !paused && !ended} onPlay={() => playNext()} onCancel={cancelled || ended ? undefined : () => setCancelled(true)} />}

      <SettingsPanel
        open={panel === 'settings'}
        onClose={() => openPanel(null)}
        session={session}
        audio={audio}
        subtitle={subtitle}
        quality={quality}
        size={size}
        onAudio={chooseAudio}
        onSubtitle={chooseSubtitle}
        onQuality={chooseQuality}
        onSize={changeSize}
        // The settings close first; Find subtitles opens once they're gone, to take the focus.
        onFind={fileId != null ? () => ((findNext.current = true), openPanel(null)) : undefined}
        onDismiss={() => findNext.current && ((findNext.current = false), openPanel('find'))}
        timing={track && timing.available ? timing : undefined}
        translate={canTranslate ? { language: languageName(wantedLanguage) ?? wantedLanguage, busy: translating, run: () => void translateSubtitles() } : undefined}
      />
      {fileId != null && <SubtitleSearch fileId={fileId} open={panel === 'find'} onClose={() => openPanel(null)} onAdded={(language) => void subtitleAdded(language)} />}
      <StreamInfo
        open={panel === 'info'}
        onClose={() => openPanel(null)}
        session={session}
        fileId={fileId}
        size={detail?.files.find((f) => f.id === fileId)?.size ?? undefined}
        quality={qualities.find((q) => q.value === quality)?.label ?? 'Original'}
      />
      {context?.episodes && (
        <EpisodeList
          open={panel === 'episodes'}
          onClose={() => openPanel(null)}
          episodes={context.episodes}
          current={{ id: itemId, server: key }}
          onPlay={(episode) => {
            openPanel(null)
            if (episode.id !== itemId || episode.server !== key) playInstead(apiFor(episode.server), episode.server, episode.id).catch((e: Error) => setError(e.message))
          }}
        />
      )}
    </View>
  )
}
