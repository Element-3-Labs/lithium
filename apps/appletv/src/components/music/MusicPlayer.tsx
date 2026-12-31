import type { ApiClient, Schemas } from '@lithium/api-client'
import { absolute, afterEnd, APPLE_MUSIC, bufferedRanges, currentEntry, curveFor, type Entry, entryLine, entryPoster, equalizerChoice, gainSplit, isFlat, levelGain, nextIndex, previousIndex, type Queue, sleepGain, sleepsAfter, unwrap } from '@lithium/core'
import { usePathname } from 'expo-router'
import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, useTVEventHandler, View } from 'react-native'
import { usePauseOnRecord } from '@/lib/membrane'
import { requestTVFocus } from '@/lib/tvFocus'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import Video, { type VideoRef } from 'react-native-video'
import { addingToPlaylist, openTitle } from '@/components/ItemMenu'
import { Button } from '@/components/ui'
import { casting, control } from '@/lib/cast'
import { type Hold, type HoldAct, holdArrow, onVideoPlayer } from '@/lib/control'
import { sidebarFocus } from '@/lib/sidebarFocus'
import { useEqualizer } from '@/lib/equalizer'
import {
  closePlayer,
  ended,
  loadQueue,
  notePosition,
  failed,
  notice,
  nowPlaying,
  playerToggle,
  queue,
  queuePanel,
  refillRadio,
  resume,
  setPaused,
  sleepTimer,
  step,
  stop,
  takeRestoredAt,
} from '@/lib/queue'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { createStore } from '@/lib/store'
import { STATION_PROBLEM, stationLine } from '@/lib/radio'
import { colors, layout, px, space, type } from '@/theme'
import { CastBar } from './CastBar'
import { floatingUi } from '@/lib/floatingUi'
import { barPlay, MusicBar, type MusicBarProps, type NameLink } from './MusicBar'
import { NowPlaying } from './NowPlaying'
import { QueueSheet } from './QueueSheet'
import { SpeakersButton } from './SpeakersButton'

type Detail = Schemas['ItemDetail']
type PlaybackSession = Schemas['PlaybackSession']

/** How often progress is saved while playing (web MediaPlayer). */
const REPORT_EVERY_MS = 10_000
/** How far the bar slides (web `bar-in`/`bar-out`: 8rem), and how long. */
const BAR_TRAVEL = px(128)
const BAR_IN_MS = 320
const BAR_OUT_MS = 220
/** The music bar's height: its 48 px cover, its padding and its top border. */
const BAR_HEIGHT = px(48) + 2 * space[3] + 1

/** What the playing song's player shows, for the full-screen player drawn over everything (and remotes, lib/remote.ts). */
export const playing =createStore<ComponentProps<typeof NowPlaying> | null>(null)

/** Track details by item, kept for the session: a song loaded once opens at once. */
const details = new Map<string, Promise<Detail>>()
const loaded = new Map<string, Detail>()
function loadDetail(api: ApiClient, entry: Entry): Promise<Detail> {
  const key = `${entry.server} ${entry.item.id}`
  let found = details.get(key)
  if (!found) {
    found = unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id: entry.item.id } } }))
    details.set(key, found)
    found.then((d) => loaded.set(key, d)).catch(() => details.delete(key))
    // shortcut: kept for the session with a simple cap; a real LRU if queues get huge.
    if (details.size > 200) {
      const oldest = details.keys().next().value!
      details.delete(oldest)
      loaded.delete(oldest)
    }
  }
  return found
}

/**
 * Plays the queue's current entry (web components/QueuePlayer.tsx in TV mode): a song (or a store
 * preview) in the bar along the bottom of the main column, which slides up when music starts and down
 * when it ends; the full-screen player and the queue sheet over the pages. The remote's Play/Pause
 * plays or pauses it wherever the focus is, except in the video player.
 */
export function MusicPlayer() {
  const { inUse, apiFor } = useServers()
  const keys = inUse.map((s) => s.key)
  const state = queue.use()
  const showing = nowPlaying.use()
  const sheet = queuePanel.use()
  const pathname = usePathname()
  const entry = currentEntry(state)
  const [detail, setDetail] = useState<Detail | null>(null)

  // The queue this TV kept, once signed in (its songs are on a server still in use).
  useEffect(() => {
    if (keys.length) void loadQueue(keys)
  }, [keys.join(' ')])
  // A radio asks for more (on its server) as it runs low.
  useEffect(() => {
    void refillRadio(apiFor)
    return queue.subscribe(() => void refillRadio(apiFor))
  }, [apiFor])

  // A video in the queue plays in the video player from its title page, the queue put away; the
  // player goes on to the queue's next video (play/[file] `nextVideo`).
  // shortcut: a song after the videos doesn't start by itself (the web's queue player plays both).
  const video = !!entry && !entry.preview && entry.item.kind !== 'track' && entry.item.kind !== 'station'
  useEffect(() => {
    if (!entry || !video || state?.closed) return
    closePlayer()
    openTitle(`s-${entry.server}-${entry.item.id}`, 'play')
  }, [entry?.key, video, state?.closed])

  useEffect(() => {
    playerToggle.current = null
    if (!entry || entry.preview || video || entry.item.kind === 'station') return setDetail(null)
    setDetail(loaded.get(`${entry.server} ${entry.item.id}`) ?? null)
    let live = true
    loadDetail(apiFor(entry.server), entry)
      .then((found) => {
        if (!live) return
        const following = state && state.items[nextIndex(state) ?? -1]
        if (following && !following.preview && following.item.kind === 'track') void loadDetail(apiFor(following.server), following).catch(() => {})
        if (found.files[0]) return setDetail(found)
        notice.set(`${found.title} has no file to play.`)
        if (!step(1)) closePlayer()
      })
      .catch((e: Error) => live && failed(e))
    return () => {
      live = false
    }
  }, [entry?.key, entry?.item.id, apiFor])

  // The bar slides up when it appears and down when the queue ends; while it slides out, the last bar stays drawn.
  const present = !!(state && entry)
  const shown = useRef<{ state: Queue; entry: Entry; detail: Detail | null } | null>(null)
  if (state && entry) shown.current = { state, entry, detail: detail?.id === entry.item.id ? detail : null }
  const [, setGone] = useState(0)
  const travel = useSharedValue(BAR_TRAVEL)
  useEffect(() => {
    if (present) {
      travel.value = withTiming(0, { duration: BAR_IN_MS, easing: Easing.bezier(0.2, 0.8, 0.2, 1) })
      return
    }
    travel.value = withTiming(BAR_TRAVEL, { duration: BAR_OUT_MS, easing: Easing.in(Easing.ease) })
    const done = setTimeout(() => ((shown.current = null), setGone((n) => n + 1)), BAR_OUT_MS)
    return () => clearTimeout(done)
  }, [present, travel])
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: travel.value }] }))

  // The full player and the sheet go with the music.
  useEffect(() => {
    if (present) return
    nowPlaying.set(false)
    queuePanel.set(false)
  }, [present])

  // The songs coming next: their servers read their first bytes ahead (web QueuePlayer), so
  // jumping to any of them starts at once too.
  const upcoming = state ? state.items.slice(state.index + 1, state.index + 11).filter((e) => e.item.kind === 'track' && !e.preview) : []
  const upcomingKey = upcoming.map((e) => e.key).join(' ')
  useEffect(() => {
    if (!upcoming.length) return
    const byServer = new Map<string, number[]>()
    for (const e of upcoming) byServer.set(e.server, [...(byServer.get(e.server) ?? []), e.item.id])
    for (const [server, item_ids] of byServer) void apiFor(server).POST('/api/v1/items/warm', { body: { item_ids } }).catch(() => {})
  }, [upcomingKey])

  // The remote's Play/Pause, outside the video player (which has its own).
  const onVideo = onVideoPlayer(pathname)
  const onVideoRef = useRef(onVideo)
  onVideoRef.current = onVideo
  // Holding Down goes to the bar's Play/Pause, from any page, and closes the full player (web
  // NowPlaying `useHoldDownToClose`); holding Right opens the queue (web spatialNav). Neither over the
  // queue or a dialog (dialogs are modals: the focus can't leave them anyway), nor Right over the full player.
  const holds = useRef<Record<string, Hold>>({})
  const presentRef = useRef(present)
  presentRef.current = present
  useTVEventHandler((event) => {
    if (event.eventType !== 'longDown' && event.eventType !== 'longRight') return
    const right = event.eventType === 'longRight'
    const decide = (): HoldAct | null => {
      if (!presentRef.current || onVideoRef.current || queuePanel.get() || addingToPlaylist.get()) return null
      if (right) return nowPlaying.get() ? null : 'queue'
      // In the sidebar, holding Down moves through it (Sidebar), never to the bar.
      if (sidebarFocus.get()) return null
      return nowPlaying.get() ? 'close' : 'focus'
    }
    const next = holdArrow(holds.current[event.eventType] ?? null, event.eventKeyAction, decide)
    holds.current[event.eventType] = next.hold
    if (next.act === 'close') nowPlaying.set(false)
    else if (next.act === 'focus') requestTVFocus(barPlay.current)
    else if (next.act === 'queue') queuePanel.set(true)
  })
  // Music cast to a speaker comes first (web: Space plays or pauses what plays, here or cast).
  useTVEventHandler((event) => {
    if (event.eventType !== 'playPause' || event.eventKeyAction === 0 || onVideoRef.current) return
    const cast = casting.get()
    if (cast?.state) void control({ action: cast.state.paused ? 'play' : 'pause' }).catch((e: Error) => failed(e))
    else playerToggle.current?.()
  })

  const view = shown.current
  const floating = floatingUi.use()
  // Along the bottom of the main column, beside the sidebar (web `lg:left-[14.5rem]`).
  // Floating UI: inset beside the floating sidebar, off the bottom edge (web `floating:inset-x-3 floating:bottom-3`).
  const inset = floating ? space[3] : 0
  const left = layout.sidebar + (floating ? 2 * space[3] : 0)
  const barStyle = [{ position: 'absolute' as const, left, right: inset, bottom: inset }, slide]
  // Inside, `useSession()` is the server of the entry playing: its pictures, session and speakers are there.
  return (
    <ServerScope server={view?.entry.server}>
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {/* The cast's remote, above the music bar while both show (web `stackedBar`). */}
        <View pointerEvents="box-none" style={{ position: 'absolute', left, right: inset, bottom: present ? BAR_HEIGHT + 2 * inset : inset }}>
          <CastBar />
        </View>
        {view &&
          (view.entry.item.kind === 'station' ? (
            <StationPlayer key={`${view.entry.key}-${view.state.round ?? 0}`} entry={view.entry} state={view.state} barStyle={barStyle} />
          ) : view.entry.preview || view.entry.item.kind === 'track' ? (
            <TrackPlayer key={`${view.entry.key}-${view.state.round ?? 0}`} entry={view.entry} detail={view.detail} state={view.state} barStyle={barStyle} />
          ) : (
            <Animated.View style={barStyle}>
              <MusicBar
                title={view.entry.item.title}
                poster={entryPoster(view.entry)}
                subtitle={entryLine(view.entry)}
                timeline={false}
                paused
                position={0}
                duration={0}
                buffered={[]}
                onToggle={resume}
                onNext={nextIndex(view.state) == null ? undefined : () => step(1)}
                onSeek={() => {}}
                onClose={stop}
                closeLabel="Clear the queue"
              />
            </Animated.View>
          ))}
        {showing && present && <FullPlayer />}
        {sheet && present && <QueueSheet />}
      </View>
    </ServerScope>
  )
}

/** The full-screen player, following what the song's player publishes (only it redraws, not the bar's owner). */
function FullPlayer() {
  const song = playing.use()
  return song && <NowPlaying {...song} />
}

/**
 * One song of the queue: its playback session (`POST /files/{id}/playback`, stopped when it goes),
 * AVPlayer in audio mode (it plays on in the background, and shows in the TV's Now Playing), progress
 * saved every 10 s and on pause, end and leaving, and the sleep timer. A store preview plays its URL.
 * The person's equalizer goes with the request: a curve that isn't flat has the server convert the
 * song through it (AVPlayer has no equalizer); a new curve restarts the song where it is.
 * shortcut: the next song isn't prepared ahead (the web's nextUp) and there is no crossfade.
 */
function TrackPlayer({ entry, detail, state, barStyle }: { entry: Entry; detail: Detail | null; state: Queue; barStyle: ComponentProps<typeof Animated.View>['style'] }) {
  const preview = entry.preview
  const { api, server, key } = useSession()
  const ref = useRef<VideoRef>(null)
  const equalizer = useEqualizer(key, api)
  const genres = detail?.genres ?? []
  const choice = equalizer && !preview && detail ? equalizerChoice(equalizer, genres, detail.family_genres) : null
  const curve = equalizer && !preview && detail ? curveFor(equalizer, genres, detail.family_genres) : null
  /** The curve the session plays with, as text ('' for none): a change restarts it. */
  const curveKey = curve && !isFlat(curve) ? JSON.stringify(curve) : ''
  // Volume leveling (web QueuePlayer gainAt): AVPlayer's volume can only cut, so a boost is converted in by the server.
  const leveling = gainSplit(!preview && detail && equalizer ? levelGain(equalizer.leveling, detail, state.items[state.index - 1]?.item, state.items[state.index + 1]?.item) : 0, false)
  const curveRef = useRef({ curve, curveKey, boost: leveling.server })
  curveRef.current = { curve, curveKey, boost: leveling.server }
  const startedWith = useRef<string | null>(null)
  const [session, setSession] = useState<PlaybackSession | null>(null)
  const sessionRef = useRef(session)
  sessionRef.current = session
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [position, setPositionState] = useState(0)
  const positionRef = useRef(0)
  const setPosition = (seconds: number) => {
    positionRef.current = seconds
    setPositionState(seconds)
  }
  const [loaded, setLoaded] = useState(0)
  const [mediaLength, setMediaLength] = useState(0)
  const lastReport = useRef(0)
  /** Opened again after an error since it last loaded (see onError). */
  const reopened = useRef(false)
  /** Bumped by every start and by leaving: a start that finishes after a newer one stops its session. */
  const generation = useRef(0)
  const paused = state.paused || !!state.closed
  /** On the record of "Vinyl", the player itself pauses once the song slowed down. */
  const stopped = usePauseOnRecord(paused)
  const offset = session && session.method !== 'direct' ? session.start : 0
  const duration = session?.duration || detail?.length || mediaLength || entry.item.length || 0
  const following = state.items[nextIndex(state) ?? -1]

  const stopSession = (id: string | undefined) => {
    if (id) void api.DELETE('/api/v1/playback/{session}', { params: { path: { session: id } } }).catch(() => {})
  }
  async function start(at: number) {
    if (!detail?.files[0]) return
    const run = ++generation.current
    setError('')
    setLoading(true)
    stopSession(sessionRef.current?.session_id)
    const { curve: now, curveKey: nowKey, boost } = curveRef.current
    startedWith.current = nowKey
    try {
      const body = { capabilities: APPLE_MUSIC, start: at, gain_db: boost || null, ...(now && nowKey ? { equalizer: now } : {}) }
      const next = await unwrap(api.POST('/api/v1/files/{id}/playback', { params: { path: { id: detail.files[0].id } }, body }))
      if (run !== generation.current) return stopSession(next.session_id)
      setSession(next)
      setPosition(at)
    } catch (e) {
      if (run !== generation.current) return
      setError((e as Error).message)
      setLoading(false)
    }
  }
  // Once the song and the person's equalizer are known.
  useEffect(() => {
    if (!preview && detail && equalizer) void start(takeRestoredAt(entry.key) ?? 0)
  }, [detail?.id, !!equalizer])
  // The equalizer changed (in Settings, or on another device): the song goes on through the new
  // curve, once it stops changing (a slider moves a lot).
  useEffect(() => {
    if (startedWith.current === null || startedWith.current === curveKey) return
    const later = setTimeout(() => void start(positionRef.current), 500)
    return () => clearTimeout(later)
  }, [curveKey])

  function report(force = false) {
    if (preview || !detail || !duration) return
    if (!force && Date.now() - lastReport.current < REPORT_EVERY_MS) return
    lastReport.current = Date.now()
    void api.PUT('/api/v1/items/{id}/progress', { params: { path: { id: detail.id } }, body: { position: positionRef.current, duration } }).catch(() => {})
  }
  const reportRef = useRef(report)
  reportRef.current = report
  // Paused or played: saved at once. Leaving (the next song, Stop): saved, and the session stopped.
  useEffect(() => {
    if (session) reportRef.current(true)
  }, [paused])
  useEffect(
    () => () => {
      generation.current++
      reportRef.current(true)
      stopSession(sessionRef.current?.session_id)
    },
    [],
  )

  const toggle = () => (state.closed ? resume() : setPaused(!paused))
  // Set on every render, as the web's player does: the queue clears it when the entry changes.
  playerToggle.current = toggle

  /** Seeks: a file in place; a conversion (a growing playlist AVPlayer treats as live) restarts there. */
  function seek(target: number) {
    target = Math.max(0, Math.min(duration || target, target))
    if (preview || session?.method === 'direct') ref.current?.seek(target)
    else void start(target)
    setPosition(target)
  }

  // The sleep timer: the music fades over its last seconds, then pauses.
  const sleep = sleepTimer.use()
  const [sleepLevel, setSleepLevel] = useState(1)
  useEffect(() => {
    setSleepLevel(1)
    if (!sleep || !('at' in sleep)) return
    const timer = setInterval(() => {
      const gain = sleepGain(sleep)
      setSleepLevel(gain)
      if (gain > 0) return
      clearInterval(timer)
      setPaused(true)
      sleepTimer.set(null)
    }, 250)
    return () => clearInterval(timer)
  }, [sleep])

  function onEnd() {
    report(true)
    // The sleep timer, at the end of this song or album: the queue moves on, paused.
    if (sleepsAfter(sleepTimer.get(), entry, following)) {
      sleepTimer.set(null)
      queue.set((s) => s && { ...afterEnd(s), paused: true })
    } else ended()
  }

  const url = preview ? preview.url : session && server ? absolute(server, session.url) : null
  const poster = entryPoster(entry)
  const links: NameLink[] = [
    ...(entry.artistId != null && entry.artist ? [{ name: entry.artist, onOpen: () => openTitle(`s-${entry.server}-${entry.artistId}`) }] : []),
    ...(entry.albumId != null && entry.album ? [{ name: entry.album, onOpen: () => openTitle(`s-${entry.server}-${entry.albumId}`) }] : []),
    ...(preview ? [{ name: entry.album ?? 'The album', onOpen: () => openTitle(preview.ref) }] : []),
  ]
  const bar: MusicBarProps = {
    songKey: `${entry.key}-${state.round ?? 0}`,
    title: detail?.title ?? entry.item.title,
    preview: !!preview,
    poster,
    links: preview ? undefined : links,
    subtitle: entryLine(entry),
    source: state.radio && `Radio · ${state.radio.title}`,
    paused,
    loading: loading && !paused,
    error: error ? (
      <>
        <Text numberOfLines={1} style={[type.bodySm, { flexShrink: 1, color: colors.muted }]}>
          {error}
        </Text>
        <Button small label="Try again" onPress={() => void start(positionRef.current)} />
      </>
    ) : undefined,
    position,
    duration,
    buffered: bufferedRanges([{ start: 0, end: loaded }], offset, duration),
    onPrevious: previousIndex(state) == null ? undefined : () => step(-1),
    onToggle: toggle,
    onNext: following ? () => step(1) : undefined,
    onSeek: seek,
    onClose: stop,
    closeLabel: 'Stop and close the player',
    onExpand: preview ? undefined : () => nowPlaying.set(true),
    // Hands the queue over to a speaker, at this song and where it is; the music stops here.
    actions: preview ? undefined : <SpeakersButton title={detail?.title ?? entry.item.title} start={() => positionRef.current} />,
  }
  // The full player shows this song (it stays drawn from one song to the next, so it doesn't slide in again).
  useEffect(() => playing.set({ ...bar, detail, converted: !!session && session.method !== 'direct', url, itemId: preview ? undefined : detail?.id, equalizer: choice, curve }))
  return (
    <>
      <Animated.View style={barStyle}>
      {url && (
        <Video
          ref={ref}
          source={{
            uri: url,
            type: session && session.method !== 'direct' ? 'm3u8' : undefined,
            // The TV's Now Playing (Control Center, the remote's screen): title, artist and album.
            // shortcut: no artwork there: the server's images need the session token, which AVPlayer's Now Playing can't send.
            metadata: { title: bar.title, artist: entry.artist ?? undefined, subtitle: entry.album ?? undefined, imageUri: poster?.startsWith('https://') ? poster : undefined },
          }}
          style={{ width: 0, height: 0 }}
          paused={stopped}
          volume={sleepLevel * leveling.volume}
          playInBackground
          playWhenInactive
          ignoreSilentSwitch="ignore"
          showNotificationControls
          progressUpdateInterval={250}
          onLoad={({ duration: length }) => {
            if (length > 0) setMediaLength(length)
            if (session?.method === 'direct' && session.start > 0) ref.current?.seek(session.start)
            reopened.current = false
            setLoading(false)
          }}
          onBuffer={({ isBuffering }) => setLoading(isBuffering)}
          // The remote's Play/Pause and the TV's Now Playing play or pause the player itself (its remote
          // commands): the bar follows. Not the pause at a song's end, where the queue moves on.
          onPlaybackStateChanged={({ isPlaying, isSeeking }) => {
            if (isSeeking || paused !== stopped || isPlaying === !paused || (!isPlaying && duration > 0 && positionRef.current >= duration - 1)) return
            setPaused(!isPlaying)
          }}
          onProgress={({ currentTime, playableDuration }) => {
            setPosition(offset + currentTime)
            setLoaded(playableDuration)
            if (!preview) notePosition(entry.key, offset + currentTime)
            report()
          }}
          onEnd={onEnd}
          onError={(e) => {
            // Its session may have ended (the server stops one unused for a minute: a song left paused
            // a while): once, a new one from where it stopped (web MediaPlayer).
            if (!preview && !reopened.current) {
              reopened.current = true
              return void start(positionRef.current)
            }
            setError(preview ? 'This preview can’t play.' : (e.error?.errorString ?? 'Playback failed.'))
            setLoading(false)
          }}
        />
      )}
        <MusicBar {...bar} />
      </Animated.View>
    </>
  )
}

/**
 * A radio station in the bar (web StationBar): live, straight from the station, no server session,
 * seeking or progress; Previous and Next station move through the stations queued with it. AVPlayer
 * plays it on in the background, in the TV's Now Playing.
 */
function StationPlayer({ entry, state, barStyle }: { entry: Entry; state: Queue; barStyle: ComponentProps<typeof Animated.View>['style'] }) {
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  /** Bumped by every play after a pause: a live stream picks up where the station is now, not where it was paused. */
  const [round, setRound] = useState(0)
  const paused = state.paused || !!state.closed
  const url = entry.item.stream_url
  const line = stationLine(entry.item)
  const toggle = () => {
    if (paused) setRound((n) => n + 1)
    if (state.closed) resume()
    else setPaused(!paused)
  }
  playerToggle.current = toggle
  return (
    <Animated.View style={barStyle}>
      {url && !failed && (
        <Video
          key={round}
          source={{ uri: url, metadata: { title: entry.item.title, artist: line || 'Live radio' } }}
          style={{ width: 0, height: 0 }}
          paused={paused}
          playInBackground
          playWhenInactive
          ignoreSilentSwitch="ignore"
          showNotificationControls
          onLoad={() => setLoading(false)}
          onBuffer={({ isBuffering }) => setLoading(isBuffering)}
          // Played or paused by the remote's Play/Pause or the TV's Now Playing: the bar follows.
          onPlaybackStateChanged={({ isPlaying, isSeeking }) => !isSeeking && isPlaying === paused && setPaused(!isPlaying)}
          onError={() => (setFailed(true), setLoading(false))}
        />
      )}
      <MusicBar
        live
        title={entry.item.title}
        poster={entryPoster(entry)}
        subtitle={line || undefined}
        paused={paused}
        loading={loading && !paused && !failed}
        error={
          failed || !url ? (
            <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
              {STATION_PROBLEM}
            </Text>
          ) : undefined
        }
        position={0}
        duration={0}
        buffered={[]}
        onPrevious={previousIndex(state) == null ? undefined : () => step(-1)}
        onToggle={toggle}
        onNext={nextIndex(state) == null ? undefined : () => step(1)}
        onSeek={() => {}}
        onClose={stop}
        closeLabel="Stop and close the player"
      />
    </Animated.View>
  )
}
