import type { Schemas } from '@lithium/api-client'
import { levelGain, unwrap } from '@lithium/core'
import { readyLeaf } from '@/lib/offline/catalog'
import { online, reachable } from '@/lib/reachability'
import { unreachable } from '@/lib/offline/progress'
import { crossfade, crossfadeFor, videoCrossfadeFor } from '@/lib/crossfade'
import { equalizers, serverCurve } from '@/lib/equalizer'
import { clearNextUp, continueIn, prepareNext } from '@/lib/nextUp'
import { playsNatively, twoVideos } from '@/lib/nativePlayer'
import { snapshotDetail } from '@/lib/offline/player'
import { formatDuration } from '@lithium/core'
import { ChevronUp, Disc3, ListMusic, ListX, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { createStore } from '@/lib/store'
import { toast } from 'sonner'
import MediaPlayer, { isBoolean, isVolume, remembered, TellSong } from '@/components/MediaPlayer'
import NowPlaying, { type NowPlayingProps } from '@/components/player/NowPlaying'
import VideoLoading from '@/components/VideoLoading'
import Scrubber from '@/components/player/Scrubber'
import QueuePanel from '@/components/QueuePanel'
import { Button } from '@/components/ui/button'
import { ServerImg } from '@/lib/image'
import { afterEnd, clearUpcoming, closePlayer, current, ended, type Entry, entryLine, type Queue, entryPoster, expand, minimize, minimized, queuePanel, nextIndex, notePosition, takeRestoredAt, playerToggle, previousIndex, queue, REPEAT_NEXT, type Repeat as RepeatMode, resume, setPaused, setRepeat, shuffleQueue, step, stop, unshuffleQueue } from '@/lib/queue'
import { api } from '@/lib/servers'
import { casting, control } from '@/lib/cast'
import { pageSpaceToggles } from '@/lib/playerKeys'
import { stationProblem } from '@/lib/radio'
import { useMediaSession } from '@/lib/mediaSession'
import { closeNowPlaying, openNowPlaying } from '@/lib/nowPlaying'
import { sleepsAfter, sleepTimer } from '@/lib/sleepTimer'
import { type PaletteItem, usePaletteCommands } from '@/lib/commandPalette'
import { useNav } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { useArtworkTheme } from '@/hooks/useArtworkTheme'
import { isTv } from '@/lib/tv'
import { dockedBar } from '@/lib/floatingUi'
import { command, controlling, otherApps, playingOf, tell, useControlled } from '@/lib/remote'
import { appleMobile } from '@/lib/capabilities'
import { nativeAudio, playInApp } from '@/lib/nativeAudio'

const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat: off', all: 'Repeat: the whole queue', one: 'Repeat: this one' }

/**
 * Repeat, shuffle and the queue panel: in the music bar, the video controls and the put-away bar.
 * While another app is controlled, they show and change that app's queue.
 */
export function QueueButtons() {
  const local = queue.use()
  const app = useControlled()
  const remote = app && playingOf(app)
  if (app ? remote?.kind !== 'music' : !local) return null
  const shuffled = remote ? !!remote.shuffled : !!local!.original
  const repeat = (remote ? (remote.repeat ?? 'off') : local!.repeat) as RepeatMode
  const shuffle = () => (app ? tell(command(app.id, { type: 'queue', action: shuffled ? 'unshuffle' : 'shuffle' })) : shuffled ? unshuffleQueue() : shuffleQueue())
  const cycle = () => (app ? tell(command(app.id, { type: 'queue', action: 'repeat', mode: REPEAT_NEXT[repeat] })) : setRepeat(REPEAT_NEXT[repeat]))
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat
  // A live station never ends: repeat, shuffle and the queue mean nothing for it (Previous and Next station stay).
  if (!remote && current(local!)?.item.kind === 'station') return null
  // A radio is endless and picks its own order: no shuffle or repeat, the queue stays.
  const radio = !remote && !!local!.radio
  return (
    <>
      {!radio && (
        <>
          <Button variant="ghost" size="icon" aria-label={shuffled ? 'Unshuffle the queue' : 'Shuffle the queue'} aria-pressed={shuffled} className={cn(shuffled && 'text-primary')} onClick={shuffle}>
            <Shuffle className="size-5" />
          </Button>
          <Button variant="ghost" size="icon" aria-label={REPEAT_LABEL[repeat]} aria-pressed={repeat !== 'off'} className={cn(repeat !== 'off' && 'text-primary')} onClick={cycle}>
            <RepeatIcon className="size-5" />
          </Button>
        </>
      )}
      <Button variant="ghost" size="icon" aria-label="Queue (Q)" aria-haspopup="dialog" data-queue-button onClick={() => queuePanel.set(true)}>
        <ListMusic className="size-5" />
      </Button>
    </>
  )
}

/** Plays the queue's current entry: a track in the bar along the bottom, a video full screen. */
/** The queue entry whose song has started sounding (the next one is prepared only then). */
const soundingKey = createStore<string | null>(null)

/** The song the full-screen player shows, told by whatever plays or loads it. */
const songShown = createStore<NowPlayingProps | null>(null)
/**
 * The full-screen player, one for every song: each song has a player of its own (or a loading bar
 * first), and drawing this one again with it cut its transitions short.
 */
function FullPlayer() {
  const song = songShown.use()
  return song && <NowPlaying {...song} />
}

export default function QueuePlayer() {
  const state = queue.use()
  // While another app is controlled, its bar takes this one's place (this one stays, paused).
  const away = !!controlling.use()
  const entry = current(state)
  const [detail, setDetail] = useState<Schemas['ItemDetail'] | null>(null)
  /** The current entry's details didn't load (the server unreachable, often just after the app wakes): Play tries again. */
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // Q opens the queue and N the full player, unless typing. Space never scrolls the page: it plays or pauses what
    // plays, here or cast.
    const onKey = (event: KeyboardEvent) => {
      if (pageSpaceToggles(event)) {
        event.preventDefault()
        if (event.repeat) return
        const cast = casting.get()
        const held = controlling.get()
        const app = held && otherApps.get()?.find((a) => a.id === held.id)
        // shortcut: only Space follows the controlled app; the OS media keys still drive this one's player.
        if (app && playingOf(app)) void command(app.id, { type: 'player', command: 'toggle' }).catch((e: Error) => toast.error(e.message))
        else if (cast?.state) void control({ action: cast.state.paused ? 'play' : 'pause' }).catch((e: Error) => toast.error(e.message))
        // Whatever player shows, even a song restored at start (its queue stays marked closed);
        // a put-away video has none.
        else playerToggle.current?.()
        return
      }
      const target = event.target as HTMLElement
      const key = event.key.toLowerCase()
      if ((key !== 'q' && key !== 'n') || event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, select, [contenteditable]')) return
      if (key === 'n') {
        // A video playing small in the bar: full screen again.
        if (!controlling.get() && minimized.get() && isVideo(current(queue.get()))) {
          event.preventDefault()
          return expand()
        }
        // Only for a song: playing here, or in the app this one controls.
        const held = controlling.get()
        const app = held && otherApps.get()?.find((a) => a.id === held.id)
        const playing = app && playingOf(app)
        if (held ? !playing || playing.kind === 'video' : current(queue.get())?.item.kind !== 'track') return
        event.preventDefault()
        return openNowPlaying()
      }
      if (!queue.get() && !controlling.get()) return
      // A station has no queue to show.
      if (!controlling.get() && current(queue.get()!)?.item.kind === 'station') return
      event.preventDefault()
      queuePanel.set(true)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    // The previous entry's player is going: its play/pause no longer applies.
    playerToggle.current = null
    if (!entry || entry.preview || entry.item.kind === 'station' || (state?.closed && entry.item.kind !== 'track')) return setDetail(null)
    // Loaded ahead (the next entry is fetched while this one plays), so the bar doesn't blink.
    setDetail(loadedDetail(entry) ?? null)
    setFailed(false)
    let live = true
    loadDetail(entry)
      .then((found) => {
        if (!live) return
        const following = state && state.items[nextIndex(state) ?? -1]
        if (following && !following.preview && following.item.kind === 'track') void loadDetail(following).catch(() => {})
        // A copy kept on this device plays too (offline, its details have no files).
        if (found.files[0] || found.stream || readyLeaf(entry.server, found.id)) return setDetail(found)
        toast.error(`${found.title} has no file to play.`)
        if (!step(1)) closePlayer()
      })
      .catch((e: Error) => live && (toast.error(e.message), setFailed(true)))
    return () => {
      live = false
    }
  }, [entry?.key, entry?.server, entry?.item.id, state?.closed && entry?.item.kind !== 'track', attempt])

  // The songs coming next: their servers read their first bytes ahead (from the NAS, slow from
  // outside its network), so jumping to any of them starts at once too.
  const upcoming = state ? state.items.slice(state.index + 1, state.index + 11).filter((e) => e.item.kind === 'track' && !e.preview) : []
  const upcomingKey = upcoming.map((e) => e.key).join(' ')
  useEffect(() => {
    if (!upcoming.length) return
    const byServer = new Map<string, number[]>()
    for (const e of upcoming) byServer.set(e.server, [...(byServer.get(e.server) ?? []), e.item.id])
    for (const [server, item_ids] of byServer) void api(server).POST('/api/v1/items/warm', { body: { item_ids } }).catch(() => {})
  }, [upcomingKey])

  // The next song gets ready while this one plays (its session, its opening buffered), so Next
  // and the end of this song switch at once. Once this one sounds: both converting at once
  // slowed the start of this one. A moment in: skipping through doesn't prepare each.
  // One restored at start stays marked closed once it plays.
  const nextEntry = state && !(state.closed && state.paused) ? state.items[nextIndex(state) ?? -1] : undefined
  const sounding = soundingKey.use()
  // On an iPhone or iPad the server converts the next song through the equalizer: again when it changes.
  const nextSound = equalizers.use()[(appleMobile && nextEntry?.server) || '']
  useEffect(() => {
    if (!state) return clearNextUp()
    if (!entry || sounding !== entry.key || entry.item.kind !== 'track' || !nextEntry || nextEntry.preview || nextEntry.item.kind !== 'track' || playsNatively(true)) return
    const following = nextEntry
    const soon = setTimeout(() => {
      void loadDetail(following)
        .then((d) => prepareNext(following.key, following.server, d.id, d.files[0]?.id, gainAt(state, state.items.indexOf(following), d), serverCurve(following.server, d)))
        .catch(() => {})
    }, 400)
    return () => clearTimeout(soon)
  }, [entry?.key, nextEntry?.key, !!state, sounding, nextSound])

  // Small in the bar only for a video: whatever else plays shows its own player.
  const mini = minimized.use()
  useEffect(() => {
    // A cleared queue's bar slides out small first (see `leaving`).
    if (entry && !isVideo(entry)) minimized.set(false)
  }, [entry?.key])

  usePaletteCommands('music', entry ? `Now playing · ${entry.item.title}` : '', useMusicCommands(state, entry))

  // The bar slides up when it appears and down when the queue ends: while it slides out, the
  // last bar stays drawn (same element, so the player isn't started again).
  const present = !!(state && entry)
  // The crossfade follows the sleep timer (none into a stop).
  sleepTimer.use()
  // Volume leveling follows the person's choice as it changes.
  equalizers.use()
  // The full player goes with the music (else the next song would open in it).
  const playingSong = present && entry?.item.kind === 'track' && !away
  useEffect(() => {
    if (!playingSong) closeNowPlaying()
  }, [playingSong])
  // Only this entry's details: right after a change, the state still holds the previous one's,
  // and a player given them would play the previous song under the new title.
  const entryDetail = entry && (detail?.id === entry.item.id ? detail : (loadedDetail(entry) ?? null))
  const shown = useRef<{ state: Queue; entry: Entry; detail: Schemas['ItemDetail'] | null } | null>(null)
  if (state && entry) shown.current = { state, entry, detail: entryDetail ?? null }
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    if (present) return setLeaving(false)
    const last = shown.current
    if (!last) return
    setLeaving(true)
    const done = setTimeout(() => ((shown.current = null), minimized.set(false), setLeaving(false)), docked(last) ? BAR_OUT_MS : 0)
    return () => clearTimeout(done)
  }, [present])
  const view = present ? { state: state!, entry: entry!, detail: entryDetail ?? null } : shown.current
  // The whole app takes the playing song's album colours, or the station's (a title page opened
  // since still shows its own), held here so a song change never drops them while the next one
  // loads. Not on a TV, where music plays under pages that keep theirs.
  const themed = entry?.item.kind === 'track' || entry?.item.kind === 'station'
  useArtworkTheme(present && themed && !isTv() ? (entryDetail?.colors ?? entry.item.colors) : undefined)
  // Controlling another app with nothing here: its queue still opens.
  if (!view) return away ? <QueuePanel /> : null
  // The panel keeps one place in the tree whatever the player shows, so switching entries never
  // remounts it (it would close and open again).
  return (
    <>
      <div className={cn('pointer-events-none fixed inset-0 z-50 [&>*]:pointer-events-auto', away && 'hidden', docked(view) && (leaving ? 'animate-[bar-out_220ms_ease-in_forwards]' : 'animate-[bar-in_320ms_cubic-bezier(0.2,0.8,0.2,1)]'))}>
        {playerFor(view.state, view.entry, view.detail, failed ? () => (resume(), setAttempt((n) => n + 1)) : undefined, mini)}
      </div>
      {view.entry.item.kind === 'track' && !view.entry.preview && <FullPlayer />}
      <QueuePanel />
    </>
  )
}

/** How long the bar takes to slide out. */
const BAR_OUT_MS = 220
/** Shown as the bar at the bottom (music, a preview, a put-away queue), not full screen. */
const docked = ({ state, entry }: { state: Queue; entry: Entry }) => entry.item.kind === 'track' || entry.item.kind === 'station' || !!entry.preview || !!state.closed || (minimized.get() && isVideo(entry))

const REPEAT_WORD: Record<RepeatMode, string> = { off: 'off', all: 'the whole queue', one: 'this one' }

/** The command palette's music commands while something is queued. */
function useMusicCommands(state: Queue | null, entry: Entry | undefined): PaletteItem[] {
  const navigate = useNav()
  if (!state || !entry) return []
  const cmd = (key: string, label: string, icon: PaletteItem['icon'], run: () => unknown, shortcut?: string): PaletteItem => ({ id: `music:${key}`, group: '', label, icon, run, shortcut })
  const next = REPEAT_NEXT[state.repeat]
  const goTo = entry.albumId != null ? { id: entry.albumId, title: entry.album ?? 'the album' } : { id: entry.item.id, title: entry.item.title }
  return [
    ...(nextIndex(state) != null ? [cmd('next', 'Next track', SkipForward, () => step(1))] : []),
    ...(previousIndex(state) != null ? [cmd('previous', 'Previous track', SkipBack, () => step(-1))] : []),
    ...(entry.item.kind !== 'station' && !state.radio
      ? [
          cmd('repeat', `Repeat ${REPEAT_WORD[next]}`, next === 'one' ? Repeat1 : Repeat, () => setRepeat(next)),
          cmd('shuffle', state.original ? 'Shuffle off' : 'Shuffle on', Shuffle, () => (state.original ? unshuffleQueue() : shuffleQueue())),
        ]
      : []),
    ...(entry.item.kind !== 'station' ? [cmd('queue', 'Show queue', ListMusic, () => queuePanel.set(true), 'Q')] : []),
    ...(entry.item.kind === 'track' ? [cmd('player', 'Show the player full screen', ChevronUp, openNowPlaying, 'N')] : []),
    ...(state.items.length > state.index + 1 ? [cmd('clear', 'Clear the rest of the queue', ListX, clearUpcoming)] : []),
    entry.item.kind === 'station'
      ? cmd('go', 'Go to the station’s library', Disc3, () => navigate(`/libraries/${entry.server}/${entry.item.library_id}`))
      : cmd('go', `Go to ${goTo.title}`, Disc3, () => navigate(`/title/s-${entry.server}-${goTo.id}`)),
  ]
}

/** What plays the current entry: the music bar or full-screen video, a preview bar, or the put-away bar. */
function playerFor(state: Queue, entry: Entry, detail: Schemas['ItemDetail'] | null, retry?: () => void, mini = false) {
  // A video closed where it plays in the page goes on, small in the bar (not in the Android app's own player).
  const shrinks = isVideo(entry) && !playsNatively(false)
  // Music always shows its one bar (paused when put away); only a closed video needs a bar to come back to.
  if (state.closed && entry.item.kind !== 'track') return <PutAway entry={entry} canNext={nextIndex(state) != null} />
  if (entry.item.kind === 'station')
    return <StationBar key={`${entry.key}-${state.round ?? 0}`} entry={entry} startPaused={state.paused} canPrevious={previousIndex(state) != null} canNext={nextIndex(state) != null} />
  if (entry.preview)
    return <PreviewBar key={`${entry.key}-${state.round ?? 0}`} entry={entry} startPaused={state.paused} canPrevious={previousIndex(state) != null} canNext={nextIndex(state) != null} />
  // Still loading: a track's bar stays, with its title and cover; a video's black screen stays.
  const songKey = `${entry.key}-${state.round ?? 0}`
  const onSong = (song: NowPlayingProps) => songShown.set({ ...song, queue: state, songKey })
  if (!detail) return entry.item.kind === 'track' ? <LoadingBar entry={entry} onSong={onSong} paused={!!state.paused} retry={retry} canPrevious={previousIndex(state) != null} canNext={nextIndex(state) != null} /> : <VideoLoading title={entry.item.title} onClose={closePlayer} />
  const next = nextIndex(state)
  const following = next == null ? undefined : state.items[next]
  return (
    <MediaPlayer
      key={songKey}
      songKey={songKey}
      onSong={onSong}
      item={detail}
      fileId={detail.files[0]?.id}
      streams={!detail.files[0] && !!detail.stream}
      server={entry.server}
      meta={{
        title: detail.title,
        subtitle: entryLine(entry),
        poster: entryPoster(entry),
        ...entryLinks(entry),
        source: state.radio && `Radio · ${state.radio.title}`,
      }}
      next={following && { label: 'Next', title: following.item.title, server: following.server, play: () => step(1) }}
      previous={previousIndex(state) == null ? undefined : () => step(-1)}
      castQueue={entry.item.kind === 'track' ? { entries: state.items, index: state.index } : undefined}
      // The sleep timer, at the end of this song or album: the queue moves on, paused.
      onEnded={() => (sleepsAfter(sleepTimer.get(), entry, following) ? (sleepTimer.set(null), queue.set((s) => s && { ...afterEnd(s), paused: true })) : ended())}
      nextUpKey={entry.key}
      // The app starts a song in an element of its own, locked or not: no need to play on in this one.
      continueIn={!nativeAudio && following && !sleepsAfter(sleepTimer.get(), entry, following) ? (element) => continueIn(element, following.key) : undefined}
      resumeAt={() => takeRestoredAt(entry.key)}
      gain={entry.item.kind === 'track' ? gainAt(state, state.index, detail) : undefined}
      onPosition={entry.item.kind === 'track' ? (seconds) => (notePosition(entry.key, seconds), seconds > 0 && soundingKey.get() !== entry.key && soundingKey.set(entry.key)) : undefined}
      crossfade={crossfadeInto(state, entry, following)}
      onCrossfade={(seconds) => following && (fadingInto = { key: following.key, seconds })}
      fadeIn={fadingInto?.key === entry.key ? fadingInto.seconds : undefined}
      onPausedChange={setPaused}
      toggleRef={playerToggle}
      startPaused={state.paused}
      actions={<QueueButtons />}
      minimized={shrinks && mini}
      onMinimize={shrinks ? minimize : undefined}
      onExpand={expand}
      onClose={() => {
        playerToggle.current = null
        // Music stops with its bar, and so does a video from the bar; a video closed full screen leaves the queue to come back to.
        if (detail.kind === 'track' || (shrinks && mini)) stop()
        else closePlayer()
      }}
    />
  )
}

/** A video: one of the queue's that's neither a song nor a station, nor a store preview. */
const isVideo = (entry: Entry | undefined): entry is Entry => !!entry && !entry.preview && entry.item.kind !== 'track' && entry.item.kind !== 'station'

/** Seconds `entry`'s end overlaps `following`: two songs, or two videos' sound (none into the sleep timer's stop). */
function crossfadeInto(state: Queue, entry: Entry, following: Entry | undefined): number {
  if (!following || sleepsAfter(sleepTimer.get(), entry, following)) return 0
  const again = state.repeat === 'one'
  if (!appleMobile && entry.item.kind === 'track' && following.item.kind === 'track' && !following.preview)
    return crossfadeFor({ albumId: entry.albumId, length: entry.item.length }, { albumId: following.albumId, length: following.item.length }, crossfade.get(), again)
  if (isVideo(entry) && isVideo(following) && twoVideos()) return videoCrossfadeFor({ length: entry.item.length }, { length: following.item.length }, crossfade.get(), again)
  return 0
}

/** The song the queue moved to at the start of a crossfade, and how long it rises. */
let fadingInto: { key: string; seconds: number } | null = null

/** A Discover preview in the bar: 30 seconds straight from the store, no server session or progress. */
/** Gives a bar's audio element its sound (played by the app where it plays its own), and lets it go with the bar. */
function useBarSound(audio: RefObject<HTMLAudioElement | null>, url: string | null | undefined) {
  useEffect(() => {
    const element = audio.current
    if (!element || !url) return
    playInApp(element).src = url
    return () => {
      element.pause()
      element.removeAttribute('src')
      element.load()
    }
  }, [url])
}

function PreviewBar({ entry, startPaused, canPrevious, canNext }: { entry: Entry; startPaused: boolean; canPrevious: boolean; canNext: boolean }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(30)
  const [paused, setPausedHere] = useState(true)
  const [failed, setFailed] = useState(false)
  const poster = entryPoster(entry)
  const toggle = () => {
    const player = audio.current
    if (!player) return
    if (player.paused) void player.play().catch(() => setFailed(true))
    else player.pause()
  }
  // Set on every render, as MediaPlayer does: the queue clears it when the entry changes.
  playerToggle.current = toggle
  useMediaSession(
    failed
      ? null
      : {
          title: entry.item.title,
          subtitle: entryLine(entry),
          poster,
          paused,
          position,
          duration,
          toggle,
          playing: () => !!audio.current && !audio.current.paused,
          seek: (to) => audio.current && (audio.current.currentTime = to),
          next: canNext ? () => step(1) : undefined,
          previous: canPrevious ? () => step(-1) : undefined,
          stop,
          kind: 'music',
        },
  )
  useBarSound(audio, entry.preview!.url)
  useEffect(() => {
    if (!startPaused) void audio.current?.play().catch(() => setFailed(true))
  }, [])
  return (
    <div role="region" aria-label={`Now playing: ${entry.item.title} (preview)`} className={dockedBar}>
      <audio
        ref={audio}
        onPlay={() => (setPausedHere(false), setPaused(false))}
        onPause={() => (setPausedHere(true), setPaused(true))}
        onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onEnded={ended}
        onError={() => setFailed(true)}
      />
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3 sm:w-64 sm:flex-none">
          <span className="size-12 flex-none overflow-hidden rounded-md bg-surface-raised">{poster && <ServerImg src={poster} width={48} alt="" className="size-full object-cover" />}</span>
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium">{entry.item.title}</span>
              <PreviewTag />
            </span>
            {entryLine(entry) && <span className="block truncate text-sm text-muted-foreground">{entryLine(entry)}</span>}
          </span>
        </div>
        <div className="flex flex-none items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous track" disabled={!canPrevious} onClick={() => step(-1)}>
            <SkipBack className="size-5 fill-current" />
          </Button>
          <Button size="icon" className="size-11 rounded-full" aria-label={paused ? `Play ${entry.item.title}` : `Pause ${entry.item.title}`} onClick={toggle} disabled={failed}>
            {paused ? <Play className="size-5 fill-current" /> : <Pause className="size-5 fill-current" />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next track" disabled={!canNext} onClick={() => step(1)}>
            <SkipForward className="size-5 fill-current" />
          </Button>
        </div>
        {failed ? (
          <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground" role="alert">
            This preview can’t play.
          </p>
        ) : (
          <div className="hidden min-w-0 flex-1 items-center gap-3 text-sm text-muted-foreground tabular-nums sm:flex">
            <span>{formatDuration(position)}</span>
            <div className="min-w-0 flex-1">
              <Scrubber position={position} duration={duration} buffered={[]} onSeek={(to) => audio.current && (audio.current.currentTime = to)} glide={{ place: 'bar', song: entry.key }} />
            </div>
            <span>{formatDuration(duration)}</span>
          </div>
        )}
        <div className="ml-auto flex flex-none items-center gap-1">
          <QueueButtons />
          <Button variant="ghost" size="icon" aria-label="Stop and close the player" onClick={stop}>
            <X className="size-5" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** A radio station in the bar: live, straight from the station, no server session, seeking or progress. */
function StationBar({ entry, startPaused, canPrevious, canNext }: { entry: Entry; startPaused: boolean; canPrevious: boolean; canNext: boolean }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [paused, setPausedHere] = useState(true)
  const [failed, setFailed] = useState(false)
  const url = entry.item.stream_url
  const poster = entryPoster(entry)
  const line = [entry.item.country, ...entry.item.genres.slice(0, 2)].filter(Boolean).join(' · ')
  const toggle = () => {
    const player = audio.current
    if (!player) return
    // A live stream picks up where the station is now, not where it was paused.
    if (player.paused) {
      player.load()
      void player.play().catch(() => setFailed(true))
    } else player.pause()
  }
  playerToggle.current = toggle
  useMediaSession(
    failed
      ? null
      : {
          title: entry.item.title,
          subtitle: line || 'Live radio',
          poster,
          server: entry.server,
          paused,
          position: 0,
          duration: Infinity,
          toggle,
          playing: () => !!audio.current && !audio.current.paused,
          next: canNext ? () => step(1) : undefined,
          previous: canPrevious ? () => step(-1) : undefined,
          stop,
          kind: 'music',
        },
  )
  useBarSound(audio, url)
  useEffect(() => {
    if (!startPaused) void audio.current?.play().catch(() => setFailed(true))
  }, [])
  return (
    <div role="region" aria-label={`Now playing: ${entry.item.title} (live radio)`} className={dockedBar}>
      {url && (
        <audio
          ref={audio}
          preload="none"
          onPlay={() => (setPausedHere(false), setPaused(false))}
          onPause={() => (setPausedHere(true), setPaused(true))}
          onError={() => setFailed(true)}
        />
      )}
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3 sm:w-64 sm:flex-none">
          <span className="grid size-12 flex-none place-items-center overflow-hidden rounded-md bg-surface-raised text-muted-foreground">
            {poster ? <ServerImg src={poster} server={entry.server} width={48} alt="" className="size-full object-cover" /> : <Radio className="size-5" />}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="truncate font-medium">{entry.item.title}</span>
              <LiveTag />
            </span>
            {line && <span className="block truncate text-sm text-muted-foreground">{line}</span>}
          </span>
        </div>
        <div className="flex flex-none items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous station" disabled={!canPrevious} onClick={() => step(-1)}>
            <SkipBack className="size-5 fill-current" />
          </Button>
          <Button size="icon" className="size-11 rounded-full" aria-label={paused ? `Play ${entry.item.title}` : `Pause ${entry.item.title}`} onClick={toggle} disabled={failed || !url}>
            {paused ? <Play className="size-5 fill-current" /> : <Pause className="size-5 fill-current" />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next station" disabled={!canNext} onClick={() => step(1)}>
            <SkipForward className="size-5 fill-current" />
          </Button>
        </div>
        {(failed || !url) && (
          <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground" role="alert">
            {stationProblem(url)}
          </p>
        )}
        <div className="ml-auto flex flex-none items-center gap-1">
          <QueueButtons />
          <Button variant="ghost" size="icon" aria-label="Stop and close the player" onClick={stop}>
            <X className="size-5" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Marks a live radio station in the bar. */
export function LiveTag() {
  return <span className="flex-none rounded-sm bg-primary px-1 text-[0.7rem] leading-4 font-medium text-primary-foreground uppercase">Live</span>
}

/** Marks a 30-second store preview, in the bar, the panel and track lists. */
export function PreviewTag() {
  return <span className="flex-none rounded-sm border border-current px-1 text-[0.7rem] leading-4 font-medium text-muted-foreground uppercase">Preview</span>
}

/** Item details by server and id, kept for the session: a track loaded once (or ahead) opens at once. */
const details = new Map<string, Promise<Schemas['ItemDetail']>>()
const loaded = new Map<string, Schemas['ItemDetail']>()
const detailKey = (entry: Entry) => `${entry.server} ${entry.item.id}`
const loadedDetail = (entry: Entry) => (entry.item.kind === 'track' ? loaded.get(detailKey(entry)) : undefined)
/** An item's details from its server; without one (offline), from the copy this device keeps. */
function fetchDetail(entry: Entry): Promise<Schemas['ItemDetail']> {
  // Kept on this device: the server gets a few seconds (in a tunnel its answer may never come).
  const copy = snapshotDetail(entry.server, entry.item.id)
  // Known out of reach (or no network): the copy's details at once, no wait at a song change.
  if (copy && (!online.get() || reachable.get()[entry.server] === false)) return Promise.resolve(copy)
  const signal = AbortSignal.timeout(copy ? 5000 : 30_000)
  return unwrap(api(entry.server).GET('/api/v1/items/{id}', { params: { path: { id: entry.item.id } }, signal })).catch((e: unknown) => {
    const kept = unreachable(e) ? copy : null
    if (kept) return kept
    throw e
  })
}

function loadDetail(entry: Entry): Promise<Schemas['ItemDetail']> {
  // Only songs are kept: a video's details carry where it was left, which must be fresh.
  if (entry.item.kind !== 'track') return fetchDetail(entry)
  const key = detailKey(entry)
  let found = details.get(key)
  if (!found) {
    found = fetchDetail(entry)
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

/** A song's artist and album, each with its page. */
const entryLinks = (entry: Entry) => ({
  album: entry.albumId != null && entry.album ? { name: entry.album, to: `/title/s-${entry.server}-${entry.albumId}` } : undefined,
  artist: entry.artistId != null && entry.artist ? { name: entry.artist, to: `/title/s-${entry.server}-${entry.artistId}` } : undefined,
})

/**
 * A song whose details are loading: drawn like the music bar (same places, its length, the volume), with a spinner for play, so nothing jumps or blinks.
 * Once they failed to load (`retry`), Play loads them again and plays.
 */
function LoadingBar({ entry, onSong, paused, retry, canPrevious, canNext }: { entry: Entry; onSong: (song: NowPlayingProps) => void; paused: boolean; retry?: () => void; canPrevious: boolean; canNext: boolean }) {
  const poster = entryPoster(entry)
  const volume = remembered('lithium-muted', false, isBoolean) ? 0 : remembered('lithium-volume', 1, isVolume)
  const { artist, album } = entryLinks(entry)
  // The full-screen player stays, on this song, until it can play.
  const song: NowPlayingProps = {
    label: `Now playing: ${entry.item.title}`,
    title: entry.item.title,
    poster,
    server: entry.server,
    links: [artist, album].filter((part) => !!part),
    subtitle: entryLine(entry),
    itemId: entry.item.id,
    paused: !!retry || paused,
    loading: !retry && !paused,
    position: 0,
    duration: entry.item.length ?? 0,
    buffered: [],
    volume,
    muted: !volume,
    onPrevious: canPrevious ? () => step(-1) : undefined,
    onNext: canNext ? () => step(1) : undefined,
    // Paused before it could start: it loads, and waits.
    onToggle: retry ?? (() => setPaused(!paused)),
    // Nothing to seek in or turn down yet.
    onSeek: () => {},
    onVolume: () => {},
    onMute: () => {},
    onClose: stop,
    closeLabel: 'Stop and close the player',
    actions: <QueueButtons />,
  }
  return (
    <div role="region" aria-label={`${retry ? 'Now playing' : 'Loading'}: ${entry.item.title}`} aria-busy={!retry} className={dockedBar}>
      <TellSong to={onSong} song={song} />
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        <div className="flex min-w-0 items-center gap-3 sm:w-64 sm:flex-none">
          <span className="size-12 flex-none overflow-hidden rounded-md bg-surface-raised">
            {poster && <ServerImg server={entry.server} src={poster} width={48} alt="" className="size-full object-cover" />}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{entry.item.title}</span>
            {entryLine(entry) && <span className="block truncate text-sm text-muted-foreground">{entryLine(entry)}</span>}
          </span>
        </div>
        <div className="flex flex-none items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous track" disabled={!canPrevious} onClick={() => step(-1)}>
            <SkipBack className="size-5 fill-current" />
          </Button>
          {retry ? (
            <Button size="icon" className="size-11 rounded-full" aria-label={`Play ${entry.item.title}`} onClick={retry}>
              <Play className="size-5 fill-current" />
            </Button>
          ) : (
            <Button size="icon" className="size-11 rounded-full" aria-label={`Loading ${entry.item.title}`} disabled>
              <span className="size-5 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />
            </Button>
          )}
          <Button variant="ghost" size="icon" aria-label="Next track" disabled={!canNext} onClick={() => step(1)}>
            <SkipForward className="size-5 fill-current" />
          </Button>
        </div>
        <div className="hidden min-w-0 flex-1 items-center gap-3 text-sm text-muted-foreground tabular-nums sm:flex" aria-hidden>
          <span>{formatDuration(0)}</span>
          <span className="h-1 flex-1 rounded-full bg-white/20" />
          <span>{formatDuration(entry.item.length ?? 0)}</span>
        </div>
        <div className="ml-auto flex flex-none items-center gap-1">
          <QueueButtons />
          <span className="hidden size-10 place-items-center text-muted-foreground md:grid" aria-hidden>
            {volume ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
          </span>
          <span className="hidden h-1 w-24 rounded-full lg:block" style={{ background: `linear-gradient(to right, var(--primary) ${volume * 100}%, rgb(255 255 255 / 0.2) ${volume * 100}%)` }} aria-hidden />
          <Button variant="ghost" size="icon" aria-label="Stop and close the player" onClick={stop}>
            <X className="size-5" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The queue, put away (a closed video, or restored after a restart): what's current, ready to go on. */
function PutAway({ entry, canNext }: { entry: Entry; canNext: boolean }) {
  const poster = entryPoster(entry)
  return (
    <div role="region" aria-label={`Queue: ${entry.item.title}`} className={dockedBar}>
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-3 sm:gap-5 sm:px-8">
        <span className="size-12 flex-none overflow-hidden rounded-md bg-surface-raised">
          {poster && <ServerImg server={entry.server} src={poster} width={48} alt="" className="size-full object-cover" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{entry.item.title}</span>
          {entryLine(entry) && <span className="block truncate text-sm text-muted-foreground">{entryLine(entry)}</span>}
        </span>
        <Button size="icon" className="size-11 rounded-full" aria-label={`Play ${entry.item.title}`} onClick={resume}>
          <Play className="size-5 fill-current" />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Next" disabled={!canNext} onClick={() => step(1)}>
          <SkipForward className="size-5 fill-current" />
        </Button>
        <QueueButtons />
        <Button variant="ghost" size="icon" aria-label="Clear the queue" onClick={stop}>
          <X className="size-5" />
        </Button>
      </div>
    </div>
  )
}

/**
 * The volume leveling gain (dB) of the queue's entry at `index`, `song` its details (fresher than
 * the queue's copy): the person's choice on its server, its album's gain while its neighbours
 * play its album in order.
 */
function gainAt(state: Queue, index: number, song: Schemas['Item']) {
  const entry = state.items[index]
  if (!entry) return 0
  return levelGain(equalizers.get()[entry.server]?.leveling, song, state.items[index - 1]?.item, state.items[index + 1]?.item)
}
