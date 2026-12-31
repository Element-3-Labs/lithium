import { formatDuration } from '@lithium/core'
import { ChevronLeft, Laptop, ListEnd, ListPlus, Plus, Search, MonitorSmartphone, Music, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from 'lucide-react'
import { type CSSProperties, Fragment, type KeyboardEvent as KeyEvent, useEffect, useRef, useState } from 'react'
import Scrubber from '@/components/player/Scrubber'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Playing } from '@/lib/agentControl'
import type { TrayApp, TrayCommand, TrayFound, TraySong, TrayState, TrayWhere } from '@/lib/desktopTray'
import { applyArtwork } from '@/hooks/useArtworkTheme'
import { GAP_CLASS, useDragReorder } from '@/hooks/useDragReorder'
import { ServerImg } from '@/lib/image'
import { positionNow } from '@/lib/remote'
import { cn } from '@/lib/utils'

export const layout = 'none'

type Tauri = {
  send: (asked: TrayCommand) => void
  invoke: (name: 'tray_open_main' | 'tray_hide' | 'tray_quit') => void
}

/** A row the keys and the pointer pick: the house's hover and focus. */
const row = 'flex w-full items-center gap-3 rounded-lg p-2 text-left outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring'
/** Artwork lifted off the panel (the strip poster's shadow). */
const print = 'relative grid flex-none place-items-center overflow-hidden rounded-md bg-surface-raised shadow-[0_8px_20px_-8px_rgb(0_0_0/0.6)]'

/**
 * The desktop tray's mini player: what plays in the app, its queue, and the person's other apps
 * behind a button. A view only: the main window sends it everything (`tray-state`) and runs what
 * it asks (`tray-command`). The window is transparent; this draws the rounded panel.
 */
/** A letter or a digit typed outside a field, without a modifier: it opens the search. */
export function typesToSearch(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target'>): boolean {
  const field = event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')
  return !field && !event.ctrlKey && !event.metaKey && !event.altKey && /^[\p{L}\p{N}]$/u.test(event.key)
}

export default function TrayWindow() {
  const [state, setState] = useState<TrayState | null>(null)
  const [tauri, setTauri] = useState<Tauri | null>(null)
  const [clock, setClock] = useState(() => Date.now())
  const [view, setView] = useState<'player' | 'apps' | 'add'>('player')
  // The letter or digit that opened the search by typing: it starts the query.
  const [typed, setTyped] = useState('')
  /** The last search's answer (null: the server didn't answer). */
  const [found, setFound] = useState<{ query: string; found: TrayFound[] | null } | null>(null)
  const panelRef = useRef<HTMLElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    document.documentElement.classList.add('tray-window')
    // The window blurs what's behind it there (see `tray.rs`): the panel lets it show through.
    if (!navigator.userAgent.includes('Linux')) document.documentElement.classList.add('tray-glass')
    const stops: (() => void)[] = []
    void Promise.all([import('@tauri-apps/api/event'), import('@tauri-apps/api/core'), import('@tauri-apps/api/window')]).then(
      async ([{ listen, emitTo }, { invoke }, { getCurrentWindow }]) => {
        const window = getCurrentWindow()
        // Only the tray window shows this page; elsewhere (opened by mistake) it's Home.
        if (window.label !== 'tray') return location.replace('/')
        setTauri({ send: (asked) => void emitTo('main', 'tray-command', asked), invoke: (name) => void invoke(name) })
        stops.push(await listen<TrayState>('tray-state', ({ payload }) => setState(payload)))
        stops.push(await listen<{ query: string; found: TrayFound[] | null }>('tray-found', ({ payload }) => setFound(payload)))
        // Shown again: fresh numbers, the player, and the keys on the panel (no ring on a button).
        stops.push(
          await window.onFocusChanged(({ payload: focused }) => {
            if (!focused) return
            void emitTo('main', 'tray-hello')
            setClock(Date.now())
            setView('player')
            requestAnimationFrame(() => panelRef.current?.focus())
          }),
        )
        void emitTo('main', 'tray-hello')
      },
      () => location.replace('/'),
    )
    return () => stops.forEach((stop) => stop())
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000)
    const escape = (event: KeyboardEvent) => {
      // Space on the panel itself (as it opens) plays or pauses; on a button, it presses it.
      if (event.key === ' ' && event.target === panelRef.current) {
        event.preventDefault()
        tauri?.send({ command: 'toggle' })
      }
      // A letter or a digit anywhere outside a field: straight to the search, with it typed.
      if (view !== 'add' && typesToSearch(event)) {
        event.preventDefault()
        setTyped(event.key)
        setView('add')
        return
      }
      if (event.key !== 'Escape') return
      if (view !== 'player') setView('player')
      else tauri?.invoke('tray_hide')
    }
    addEventListener('keydown', escape)
    return () => {
      clearInterval(timer)
      removeEventListener('keydown', escape)
    }
  }, [tauri, view])

  const send = (asked: TrayCommand) => tauri?.send(asked)
  const here = state?.here ?? null
  const apps = state?.apps ?? []
  const queue = state?.queue ?? []
  // The panel takes on the playing song's artwork colours, as the app does.
  const colors = state?.colors
  useEffect(() => applyArtwork(colors), [colors?.background, colors?.accent, colors?.text])
  useEffect(() => {
    if (view === 'apps') requestAnimationFrame(() => backRef.current?.focus())
  }, [view])
  // The other apps' view goes back to the player when they're all gone.
  useEffect(() => {
    if (!apps.length) setView('player')
  }, [apps.length])

  return (
    <main ref={panelRef} tabIndex={-1} className="flex h-dvh select-none flex-col overflow-hidden rounded-2xl border border-border bg-surface text-foreground outline-none transition-colors duration-300">
      <section aria-label="Playing in Lithium" className="flex flex-col gap-3 px-5 pb-4 pt-5">
        {here ? (
          <Here playing={here} server={state?.hereServer ?? undefined} clock={clock} send={send} />
        ) : (
          <div className="flex items-center gap-3">
            <span className={cn(print, 'size-14')}>
              <Music className="size-5 text-muted-foreground" aria-hidden />
            </span>
            <p className="text-sm text-muted-foreground">Nothing playing in Lithium</p>
          </div>
        )}
      </section>

      {view === 'apps' ? (
        <section aria-labelledby="tray-apps" className="flex min-h-0 flex-1 flex-col border-t border-border">
          <div className="flex items-center gap-2 px-3 pt-3">
            <Button ref={backRef} variant="ghost" size="icon" className="size-9" aria-label="Back to the queue" onClick={() => setView('player')}>
              <ChevronLeft />
            </Button>
            <h2 id="tray-apps" className="text-sm font-medium">
              Your other apps
            </h2>
          </div>
          <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3">
            {apps.map((app) => (
              <li key={app.id}>
                <OtherApp app={app} server={state?.appsServer ?? undefined} clock={clock} send={send} />
              </li>
            ))}
          </ul>
        </section>
      ) : view === 'add' ? (
        <AddSongs initial={typed} found={found} send={send} back={() => setView('player')} />
      ) : (
        <section aria-label="Up next" className="flex min-h-0 flex-1 flex-col border-t border-border">
          {queue.length ? (
            <UpNext queue={queue} send={send} />
          ) : (
            <p className="px-5 py-4 text-sm text-muted-foreground">{here?.kind === 'music' ? 'Nothing after this song.' : 'Songs you play show here, with what comes next.'}</p>
          )}
        </section>
      )}

      <footer className="flex items-center gap-1.5 border-t border-border px-3 py-3">
        {/* Pressed while adding: pressed again (or Escape), it goes back to the queue. */}
        {view !== 'apps' && (
          <Button variant="ghost" size="sm" aria-pressed={view === 'add'} className="aria-pressed:bg-foreground/10" onClick={() => (setTyped(''), setView(view === 'add' ? 'player' : 'add'))}>
            <Plus /> Add
          </Button>
        )}
        {apps.length > 0 && view === 'player' && (
          <Button variant="ghost" size="sm" onClick={() => setView('apps')}>
            <MonitorSmartphone /> Your other apps
            <span className="rounded-full bg-foreground/10 px-1.5 text-xs tabular-nums">{apps.length}</span>
          </Button>
        )}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => tauri?.invoke('tray_open_main')}>
          Open Lithium
        </Button>
        <Button variant="ghost" size="sm" onClick={() => tauri?.invoke('tray_quit')}>
          Quit
        </Button>
      </footer>
    </main>
  )
}

const WHERE: { where: TrayWhere; label: string; Icon: typeof Play }[] = [
  { where: 'now', label: 'Play now', Icon: Play },
  { where: 'next', label: 'Play next', Icon: ListPlus },
  { where: 'end', label: 'Add to queue', Icon: ListEnd },
]
/** Quiet time after a keystroke before the search runs. */
const TYPING_MS = 250

/**
 * Finds music on the server (through the main window) and puts it in the queue: played now,
 * next, or after what the person added (before the rest of the album). An album or an artist brings its songs.
 */
function AddSongs({ initial = '', found, send, back }: { initial?: string; found: { query: string; found: TrayFound[] | null } | null; send: (asked: TrayCommand) => void; back: () => void }) {
  const [query, setQuery] = useState(initial)
  const asked = query.trim()
  useEffect(() => {
    if (!asked) return
    const timer = setTimeout(() => send({ command: 'search', query: asked }), TYPING_MS)
    return () => clearTimeout(timer)
    // Only on a new query: `send` is new each render.
  }, [asked])
  // Only the answer for what is typed now; an older one would show the wrong songs.
  const results = asked && found?.query === asked ? found.found : undefined
  const add = (item: TrayFound, where: TrayWhere) => {
    send({ command: 'add', found: item, where })
    back()
  }
  return (
    <section aria-labelledby="tray-add" className="flex min-h-0 flex-1 flex-col border-t border-border">
      <div className="flex items-center gap-2 px-5 pt-4">
        <h2 id="tray-add" className="sr-only">
          Add to the queue
        </h2>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            type="search"
            aria-label="Search songs, albums and artists"
            placeholder="Songs, albums, artists…"
            autoFocus
            // After the letter that opened it, so typing goes on from there.
            onFocus={(event) => event.currentTarget.setSelectionRange(query.length, query.length)}
            className="h-9 pl-8"
          />
        </div>
      </div>
      {!asked ? (
        <p className="px-5 py-4 text-sm text-muted-foreground">Find a song, an album or an artist to add to the queue.</p>
      ) : results === undefined ? (
        <p className="px-5 py-4 text-sm text-muted-foreground" aria-live="polite">Searching…</p>
      ) : results === null ? (
        <p className="px-5 py-4 text-sm text-muted-foreground" aria-live="polite">The server didn’t answer. Try again in a moment.</p>
      ) : !results.length ? (
        <p className="px-5 py-4 text-sm text-muted-foreground" aria-live="polite">No music matches “{asked}”.</p>
      ) : (
        <ul aria-label="Found" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3">
          {results.map((item) => (
            <li key={`${item.server}:${item.id}`} className="flex items-center gap-3 rounded-lg p-2 hover:bg-foreground/5 focus-within:bg-foreground/5">
              <span className={cn(print, 'size-9 shadow-none', item.kind === 'artist' && 'rounded-full')}>
                {item.poster ? <ServerImg server={item.server} src={item.poster} width={36} alt="" className="size-full object-cover" /> : <Music className="size-4 text-muted-foreground" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{[item.kind === 'artist' ? 'Artist' : item.kind === 'album' ? 'Album' : null, item.line].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="flex flex-none items-center">
                {WHERE.map(({ where, label, Icon }) => (
                  <Button key={where} variant="ghost" size="icon" className="size-9" aria-label={`${label}: ${item.title}`} title={label} onClick={() => add(item, where)}>
                    <Icon className={cn(where === 'now' && 'fill-current')} />
                  </Button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * What comes after the playing song: a click plays one, a drag (or Alt+↑/↓) moves it. Rows are
 * the queue panel's: `li[data-row]` for `useDragReorder`, the button marked `data-act="play"`.
 */
function UpNext({ queue, send }: { queue: TraySong[]; send: (asked: TrayCommand) => void }) {
  const list = useRef<HTMLOListElement>(null)
  // Places in the whole queue: the list starts right after the playing song.
  const start = queue[0]!.index
  const moveTo = (key: string, to: number) => send({ command: 'move', key, index: start + to })
  const { drag, dragged, startDrag, gapAt } = useDragReorder(list, moveTo)
  const onKey = (song: TraySong, i: number) => (event: KeyEvent) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    const to = i + (event.key === 'ArrowUp' ? -1 : 1)
    if (to < 0 || to >= queue.length) return
    moveTo(song.key, to)
    // The row comes back at its new place with the next state: the keys stay on it.
    setTimeout(() => list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(song.key)}"] [data-act="play"]`)?.focus(), 300)
  }
  return (
    <ol ref={list} aria-label="Up next" className="relative flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3">
      {queue.map((song, i) => {
        const floating = drag?.key === song.key
        const at = gapAt(song.key, i, queue.length)
        const gap = drag && <li aria-hidden className={GAP_CLASS} style={{ height: drag.height }} />
        return (
          <Fragment key={song.key}>
            {at.before && gap}
            <li
              data-row={song.key}
              onPointerDown={startDrag(song.key, i)}
              style={floating ? { top: drag.top, height: drag.height } : undefined}
              className={cn('select-none', floating && 'absolute inset-x-3 z-10 cursor-grabbing rounded-lg bg-surface-raised opacity-90 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)] ring-1 ring-primary/50')}
            >
              <button
                type="button"
                data-act="play"
                aria-label={`Play ${song.title}${song.line ? `, ${song.line}` : ''}`}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                className={row}
                onClick={() => !dragged.current && send({ command: 'jump', index: song.index })}
                onKeyDown={onKey(song, i)}
              >
                <span className={cn(print, 'size-9 shadow-none')}>
                  {song.poster && <ServerImg server={song.server} src={song.poster} width={36} alt="" className="size-full object-cover" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{song.title}</span>
                  {song.line && <span className="block truncate text-xs text-muted-foreground">{song.line}</span>}
                </span>
                {song.length >= 1 && <span className="flex-none pr-1 text-xs text-muted-foreground tabular-nums">{formatDuration(song.length)}</span>}
              </button>
            </li>
            {at.after && gap}
          </Fragment>
        )
      })}
    </ol>
  )
}

/** What plays here: one row with the song and its buttons, the timeline and the volume under it. */
function Here({ playing, server, clock, send }: { playing: Playing; server?: string; clock: number; send: (asked: TrayCommand) => void }) {
  const position = positionNow(playing, clock)
  const volume = playing.volume ?? 1
  const VolumeIcon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2
  const seekable = !!playing.can?.seek
  return (
    <>
      <div className="flex items-center gap-3">
        <span className={cn(print, 'size-14')}>
          <Music className="size-5 text-muted-foreground" aria-hidden />
          {playing.poster && <ServerImg server={server} src={playing.poster} width={56} alt="" className="absolute inset-0 size-full object-cover" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{playing.title}</span>
          {playing.subtitle && <span className="block truncate text-sm text-muted-foreground">{playing.subtitle}</span>}
        </span>
        <span className="flex flex-none items-center gap-1">
          <Button variant="ghost" size="icon" className="size-9" aria-label="Previous" disabled={!playing.can?.previous} onClick={() => send({ command: 'previous' })}>
            <SkipBack className="fill-current" />
          </Button>
          <Button size="icon" className="size-10 rounded-full" aria-label={playing.paused ? 'Play' : 'Pause'} onClick={() => send({ command: 'toggle' })}>
            {playing.paused ? <Play className="fill-current" /> : <Pause className="fill-current" />}
          </Button>
          <Button variant="ghost" size="icon" className="size-9" aria-label="Next" disabled={!playing.can?.next} onClick={() => send({ command: 'next' })}>
            <SkipForward className="fill-current" />
          </Button>
        </span>
      </div>
      {/* Always there, so the queue below doesn't jump while a new song's length isn't known yet. */}
      <div className="flex h-6 items-center gap-2 text-xs tabular-nums text-muted-foreground">
        <span className="w-9 text-right">{formatDuration(position)}</span>
        <div className="min-w-0 flex-1">
          {seekable ? (
            <Scrubber position={position} duration={playing.duration} buffered={[]} onSeek={(seconds) => send({ command: 'seek', position: seconds })} glide={playing.kind === 'music' ? { place: 'tray', song: `${playing.title} · ${playing.subtitle}` } : undefined} />
          ) : (
            <div className="h-1 rounded-full bg-white/20" aria-hidden />
          )}
        </div>
        <span className="w-9">{seekable ? formatDuration(playing.duration) : ''}</span>
        <VolumeIcon className="ml-1 size-4 flex-none" aria-hidden />
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          aria-label="Volume"
          aria-valuetext={`${Math.round(volume * 100)}%`}
          className="player-range player-volume w-20 flex-none"
          style={{ '--fill': `${volume * 100}%` } as CSSProperties}
          onChange={(event) => send({ command: 'volume', level: Number(event.target.value) })}
        />
      </div>
    </>
  )
}

function OtherApp({ app, server, clock, send }: { app: TrayApp; server?: string; clock: number; send: (asked: TrayCommand) => void }) {
  const playing = app.playing
  const line = app.tooOld ? 'Update this app to control it' : playing ? `${playing.paused ? 'Paused' : 'Playing'} · ${playing.title}` : 'Nothing playing'
  return (
    <div className="flex items-center gap-3 rounded-lg p-2">
      <span className={cn(print, 'size-10 shadow-none')}>
        {playing?.poster ? <ServerImg server={server} src={playing.poster} width={40} alt="" className="size-full object-cover" /> : <Laptop className="size-4 text-muted-foreground" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{app.device}</span>
        <span className="block truncate text-xs text-muted-foreground">{line}</span>
        {playing && playing.duration > 0 && (
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
            <span className="block h-full bg-primary" style={{ width: `${Math.min(100, (positionNow(playing, clock) / playing.duration) * 100)}%` }} />
          </span>
        )}
      </span>
      {playing && !app.tooOld && (
        <Button variant="ghost" size="icon" className="size-9" aria-label={`${playing.paused ? 'Play' : 'Pause'} on ${app.device}`} onClick={() => send({ app: app.id, command: 'toggle' })}>
          {playing.paused ? <Play className="fill-current" /> : <Pause className="fill-current" />}
        </Button>
      )}
    </div>
  )
}
