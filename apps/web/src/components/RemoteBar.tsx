import { useEffect, useRef, useState } from 'react'
import AppPicker from '@/components/AppPicker'
import Controls from '@/components/player/Controls'
import MusicBar, { type MusicBarProps } from '@/components/player/MusicBar'
import NowPlaying from '@/components/player/NowPlaying'
import { QueueButtons } from '@/components/QueuePlayer'
import type { AppCommand } from '@/lib/agentControl'
import { ServerImg } from '@/lib/image'
import { closeNowPlaying, openNowPlaying } from '@/lib/nowPlaying'
import { entryLine, entryPoster } from '@/lib/queue'
import { command, playingOf, positionNow, releaseControl, tell, useControlled, useRemoteQueue } from '@/lib/remote'

/**
 * The player while this app controls another one: the same player as when it plays here (the
 * music bar and its full-screen player, or the full-screen video controls), driving that app. Its
 * "Your other apps" button names the app, and a line along the top marks it as remote.
 */
export default function RemoteBar() {
  const app = useControlled()
  const remoteQueue = useRemoteQueue(app)
  const [clock, setClock] = useState(() => Date.now())
  // The volume while dragging, sent a moment after it stops moving.
  const [level, setLevel] = useState<number | null>(null)
  const sendLevel = useRef<ReturnType<typeof setTimeout>>(undefined)
  const unmuted = useRef(1)
  useEffect(() => {
    if (!app) return
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [!!app])
  const playing = app && playingOf(app)
  useEffect(() => setLevel(null), [playing?.volume])
  // Its full player goes when the control ends or a video plays there (this app's own would open in its place).
  const song = !!app && !!playing && playing.kind !== 'video'
  const hadSong = useRef(song)
  useEffect(() => {
    if (hadSong.current && !song) closeNowPlaying()
    hadSong.current = song
  }, [song])
  if (!app) return null

  const send = (body: AppCommand) => tell(command(app.id, body))
  /** Plays another song of its queue; over once it answered, its new state drawn. */
  const jumpThere = async (index: number) => {
    const answer = command(app.id, { type: 'player', command: 'jump', index })
    tell(answer)
    await answer.catch(() => {})
  }
  const volume = level ?? playing?.volume ?? 1
  const changeVolume = (value: number) => {
    setLevel(value)
    if (value > 0) unmuted.current = value
    clearTimeout(sendLevel.current)
    sendLevel.current = setTimeout(() => send({ type: 'player', command: 'volume', level: value }), 150)
  }
  const common = {
    paused: playing?.paused ?? true,
    position: playing ? positionNow(playing, clock) : 0,
    duration: playing?.duration ?? 0,
    buffered: [],
    volume,
    muted: volume === 0,
    onToggle: () => send({ type: 'player', command: 'toggle' }),
    onSeek: (seconds: number) => send({ type: 'player', command: 'seek', position: Math.max(0, seconds) }),
    onVolume: changeVolume,
    onMute: () => changeVolume(volume === 0 ? unmuted.current : 0),
  }
  const next = playing?.can?.next ? () => send({ type: 'player', command: 'next' }) : undefined

  if (playing?.kind === 'video') {
    return (
      <div className="fixed inset-0 z-50 bg-black" role="dialog" aria-modal="true" aria-label={`Controlling ${app.device}: ${playing.title}`}>
        {playing.poster && <ServerImg src={playing.poster} width={480} alt="" className="absolute inset-0 m-auto max-h-[60%] max-w-[40%] rounded-lg object-contain opacity-60" />}
        <Controls
          visible
          title={playing.title}
          subtitle={playing.subtitle ?? undefined}
          poster={playing.poster}
          server={null}
          audioOnly={false}
          fullscreen={!!document.fullscreenElement}
          onClose={releaseControl}
          onNext={next}
          onFullscreen={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
          actions={<AppPicker large />}
          {...common}
        />
      </div>
    )
  }

  // The song's links come from the queue (the report carries only words).
  const entry = remoteQueue?.items[remoteQueue.index]
  const albumTo = entry?.albumId != null ? `/title/s-${entry.server}-${entry.albumId}` : undefined
  const bar: MusicBarProps = {
    label: `Controlling ${app.device}`,
    away: true,
    songKey: remoteQueue ? String(remoteQueue.index) : undefined,
    className: 'border-t-2 border-t-primary',
    title: playing?.title ?? 'Nothing playing',
    poster: entry ? entryPoster(entry) : playing?.poster,
    server: entry?.server,
    to: albumTo,
    links: [
      ...(entry?.artistId != null && entry.artist ? [{ name: entry.artist, to: `/title/s-${entry.server}-${entry.artistId}` }] : []),
      ...(albumTo && entry?.album ? [{ name: entry.album, to: albumTo }] : []),
    ],
    subtitle: playing?.subtitle ?? (entry && entryLine(entry)) ?? `On ${app.device}`,
    onPrevious: playing?.can?.previous ? () => send({ type: 'player', command: 'previous' }) : undefined,
    onNext: next,
    onClose: releaseControl,
    closeLabel: `Stop controlling ${app.device}`,
    actions: (
      <>
        <QueueButtons />
        <AppPicker />
      </>
    ),
    ...common,
  }
  return (
    <>
      <MusicBar {...bar} onExpand={playing ? openNowPlaying : undefined} />
      {/* shortcut: no song facts (format, equalizer): they describe how it plays there, which the report doesn't say. */}
      <NowPlaying {...bar} itemId={entry?.item.id} remote={{ ...(remoteQueue ?? { items: [], index: 0 }), onJump: jumpThere }} />
    </>
  )
}
