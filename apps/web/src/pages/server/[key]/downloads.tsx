import type { Schemas } from '@lithium/api-client'
import { formatBytes, formatEta, formatSpeed, unwrap } from '@lithium/core'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Clock, Ellipsis, FileUp, Film, HardDrive, Library, Pause, Play, Plus, RefreshCw, Router, Search, Sprout, Trash2, TvMinimalPlay, Users } from 'lucide-react'
import { type ComponentType, type FormEvent, Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import DownloadDestinationDialog from '@/components/DownloadDestinationDialog'
import DownloadDetails from '@/components/DownloadDetails'
import MediaPlayer from '@/components/MediaPlayer'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { seedLeft } from '@/lib/seedGoal'
import { droppedTorrents } from '@/lib/torrentDrop'
import { cn } from '@/lib/utils'

const stateLabel: Record<string, string> = {
  queued: 'Looking for peers',
  waiting: 'Waiting',
  downloading: 'Downloading',
  seeding: 'Seeding',
  paused: 'Paused',
  completed: 'Done',
  failed: 'Failed',
}

/** "TV Shows · Firefly" for a download that has a destination. */
const destination = (d: Schemas['Download']) => (d.library_name ? `${d.library_name} · ${d.wanted_title}${d.season != null ? ` · season ${d.season}${d.episodes.length ? `, episode ${d.episodes.join(', ')}` : ''}` : ''}` : '')

/** The filter chips: which states each shows. */
const FILTERS = [
  { id: 'all', label: 'All', states: [] as string[] },
  { id: 'active', label: 'Downloading', states: ['queued', 'waiting', 'downloading'] },
  { id: 'seeding', label: 'Seeding', states: ['seeding'] },
  { id: 'paused', label: 'Paused', states: ['paused'] },
  { id: 'done', label: 'Done', states: ['completed'] },
  { id: 'failed', label: 'Failed', states: ['failed'] },
]

const SORTS: Record<string, { label: string; compare: (a: Schemas['Download'], b: Schemas['Download']) => number }> = {
  added: { label: 'Newest first', compare: (a, b) => b.id - a.id },
  queue: { label: 'Queue order', compare: (a, b) => (a.queue_position ?? Infinity) - (b.queue_position ?? Infinity) || b.id - a.id },
  name: { label: 'Name', compare: (a, b) => (a.release_title ?? a.name).localeCompare(b.release_title ?? b.name) },
  progress: { label: 'Progress', compare: (a, b) => a.progress - b.progress },
  size: { label: 'Size', compare: (a, b) => (b.size ?? 0) - (a.size ?? 0) },
}

const PAUSABLE = ['downloading', 'seeding', 'queued', 'waiting']
const RESUMABLE = ['paused', 'completed']
const canPlay = (d: Schemas['Download']) => !['failed', 'queued', 'waiting'].includes(d.state)

type MenuItem = ComponentType<{ disabled?: boolean; onSelect?: () => void; 'data-variant'?: string; children: ReactNode }>

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`

/** A torrent waiting for its library to be chosen: nothing downloads before that. */
type Adding = { id: number; name: string; link?: string; file?: File }
let nextAdding = 0

/** What a link is called before it's fetched: a magnet's name, else the URL's file name. */
function linkName(link: string): string {
  try {
    if (link.startsWith('magnet:')) return new URLSearchParams(link.slice(link.indexOf('?') + 1)).get('dn') ?? link
    const url = new URL(link)
    return decodeURIComponent(url.pathname.split('/').pop() || url.hostname)
  } catch {
    return link
  }
}

export default function Downloads() {
  const key = useServerKey()
  useTitle('Downloads · Lithium')
  const [view, setView] = useState<Schemas['Downloads'] | null>(null)
  const [magnet, setMagnet] = useState('')
  const torrentFile = useRef<HTMLInputElement>(null)
  /** Torrents waiting for their library, the first one asked about. */
  const [adding, setAdding] = useState<Adding[]>([])
  const asking = adding[0]
  const dropped = droppedTorrents.use()
  const [removing, setRemoving] = useState<Schemas['Download'] | null>(null)
  const [deleteFiles, setDeleteFiles] = useState(false)
  /** The download whose library is being chosen. */
  const [placing, setPlacing] = useState<Schemas['Download'] | null>(null)
  /** What's playing, and the videos to pick from when a download has several. */
  const [playing, setPlaying] = useState<{ id: number; title: string; file: number } | null>(null)
  const [choosing, setChoosing] = useState<{ download: Schemas['Download']; videos: Schemas['TorrentFile'][] } | null>(null)
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('added')
  const [query, setQuery] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const downloads = view?.downloads ?? []
  const count = (states: string[]) => (states.length ? downloads.filter((d) => states.includes(d.state)).length : downloads.length)
  const states = FILTERS.find((f) => f.id === filter)?.states ?? []
  const shown = useMemo(() => {
    // Every word must appear in its name, release, title or library.
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = (d: Schemas['Download']) => {
      const text = [d.name, d.release_title, d.wanted_title, d.library_name].join(' ').toLowerCase()
      return words.every((w) => text.includes(w))
    }
    return downloads.filter((d) => (!states.length || states.includes(d.state)) && matches(d)).sort(SORTS[sort]!.compare)
  }, [downloads, states, sort, query])
  const unfinished = downloads.filter((d) => d.queue_position != null).length

  async function load() {
    setView(await unwrap(api().GET('/api/v1/downloads')))
  }
  useEffect(() => {
    void load()
  }, [])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEvents((event) => {
    if (event.server !== key || !event.type.startsWith('download.')) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void load(), 300)
  })

  // Files dropped anywhere in the app (see TorrentDrop).
  useEffect(() => {
    // Taken from the store, not `dropped`: a second run (React's StrictMode) finds nothing left.
    const files = droppedTorrents.get()
    if (!files.length) return
    droppedTorrents.set([])
    for (const file of files) void read(file)
  }, [dropped])

  const ask = (item: Omit<Adding, 'id'>) => setAdding((waiting) => [...waiting, { ...item, id: ++nextAdding }])

  function add(e: FormEvent) {
    e.preventDefault()
    setAddOpen(false)
    const link = magnet.trim()
    ask({ name: linkName(link), link })
    setMagnet('')
  }

  /** Reads a .torrent file's name (and refuses a bad file or a duplicate) before asking where it goes. */
  async function read(file: File) {
    try {
      // The raw file is the body (application/x-bittorrent), not JSON.
      const info = await unwrap(
        api().POST('/api/v1/downloads/torrent/inspect', {
          body: file as unknown as number[],
          bodySerializer: (body) => body as unknown as File,
          headers: { 'Content-Type': 'application/x-bittorrent' },
        }),
      )
      ask({ name: info.name, file })
    } catch (e) {
      toast.error(`${file.name}: ${(e as Error).message}`)
    } finally {
      if (torrentFile.current) torrentFile.current.value = ''
    }
  }

  /** Starts the download asked about, into `destination` (null: without a library). */
  async function start(destination: Schemas['Destination'] | null) {
    const item = asking
    setAdding((waiting) => waiting.slice(1))
    if (!item) return
    try {
      if (item.file) {
        await unwrap(
          api().POST('/api/v1/downloads/torrent', {
            params: {
              query: destination
                ? {
                    library_id: destination.library_id,
                    kind: destination.title.kind,
                    provider_id: destination.title.provider_id,
                    season: destination.season ?? undefined,
                    episodes: destination.episodes?.join(',') || undefined,
                  }
                : {},
            },
            body: item.file as unknown as number[],
            bodySerializer: (body) => body as unknown as File,
            headers: { 'Content-Type': 'application/x-bittorrent' },
          }),
        )
      } else if (item.link) {
        await unwrap(api().POST('/api/v1/downloads', { body: { link: item.link, ...destination } }))
      }
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function place(chosen: Schemas['Destination'] | null) {
    const download = placing
    setPlacing(null)
    if (!download || !chosen) return
    try {
      const updated = await unwrap(api().PUT('/api/v1/downloads/{id}/destination', { params: { path: { id: download.id } }, body: chosen }))
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function act(download: Schemas['Download'], action: 'pause' | 'resume') {
    const path = { params: { path: { id: download.id } } }
    await unwrap(action === 'pause' ? api().POST('/api/v1/downloads/{id}/pause', path) : api().POST('/api/v1/downloads/{id}/resume', path))
    await load()
  }

  async function play(download: Schemas['Download']) {
    try {
      const files = await unwrap(api().GET('/api/v1/downloads/{id}/files', { params: { path: { id: download.id } } }))
      const videos = files.filter((f) => f.video)
      if (!videos.length) return toast.error('This download has no video to play.')
      if (videos.length === 1) return watch(download, videos[0]!)
      setChoosing({ download, videos: videos.sort((a, b) => a.name.localeCompare(b.name)) })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  function watch(download: Schemas['Download'], file: Schemas['TorrentFile']) {
    setChoosing(null)
    setPlaying({ id: download.id, title: file.name.split('/').pop() ?? download.name, file: file.index })
  }

  /** Runs an action, then shows the list as it is; a failure says why. */
  async function run(action: () => Promise<unknown>) {
    try {
      await action()
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const path = (d: Schemas['Download']) => ({ params: { path: { id: d.id } } })
  const recheck = (d: Schemas['Download']) => run(() => unwrap(api().POST('/api/v1/downloads/{id}/recheck', path(d))))
  const move = (d: Schemas['Download'], by: number) => run(() => unwrap(api().PUT('/api/v1/downloads/{id}/position', { ...path(d), body: { position: Math.max(0, (d.queue_position ?? 0) + by) } })))
  const limitSpeed = (on: boolean) => run(() => unwrap(api().PUT('/api/v1/settings/downloads', { body: { speed_limited: on } })))
  const removeFinished = () =>
    run(async () => {
      const { removed } = await unwrap(api().POST('/api/v1/downloads/remove-finished'))
      toast.success(removed ? `Removed ${removed} finished ${removed === 1 ? 'download' : 'downloads'}; their files stay.` : 'Nothing has finished.')
    })

  /** A download's actions, for its ⋯ menu and its right-click menu. */
  function menu(d: Schemas['Download'], Item: MenuItem, Separator: ComponentType) {
    const actions = [
      canPlay(d) && { label: 'Play', icon: TvMinimalPlay, disabled: !d.playable, run: () => play(d) },
      PAUSABLE.includes(d.state) && { label: 'Pause', icon: Pause, run: () => act(d, 'pause') },
      RESUMABLE.includes(d.state) && { label: 'Resume', icon: Play, run: () => act(d, 'resume') },
      d.queue_position != null && { label: 'Move up', icon: ChevronUp, disabled: d.queue_position === 0, run: () => move(d, -1) },
      d.queue_position != null && { label: 'Move down', icon: ChevronDown, disabled: d.queue_position >= unfinished - 1, run: () => move(d, 1) },
      { label: 'Check files again', icon: RefreshCw, disabled: d.state === 'queued', run: () => recheck(d) },
      !d.imported_at && { label: d.wanted_id ? 'Change library…' : 'Choose a library…', icon: Library, run: () => setPlacing(d) },
      { label: 'Remove…', icon: Trash2, destructive: true, run: () => setRemoving(d) },
    ].filter((a) => !!a)
    return actions.map((a) => (
      <Fragment key={a.label}>
        {'destructive' in a && <Separator />}
        <Item disabled={'disabled' in a ? a.disabled : false} data-variant={'destructive' in a ? 'destructive' : undefined} onSelect={() => void a.run()}>
          <a.icon /> {a.label}
        </Item>
      </Fragment>
    ))
  }

  async function retryImport(download: Schemas['Download']) {
    await unwrap(api().POST('/api/v1/downloads/{id}/import', { params: { path: { id: download.id } } }))
  }

  async function remove() {
    const download = removing
    if (!download) return
    await unwrap(api().DELETE('/api/v1/downloads/{id}', { params: { path: { id: download.id }, query: { delete_files: deleteFiles } } }))
    setDeleteFiles(false)
    await load()
  }

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Downloads</h2>
          <p className="mt-2 text-muted-foreground">What the built-in torrent client is fetching and sharing.</p>
        </div>
        <div className="flex items-center gap-5">
          <Link to={serverPath(key, '/settings/downloads')} className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Download settings
          </Link>
          <Button onClick={() => setAddOpen(true)}>
            <Plus /> Add a torrent
          </Button>
        </div>
      </header>

      {view?.engine_error && (
        <p className="rounded-lg border border-danger/60 bg-surface px-5 py-4 text-danger" role="alert">
          {view.engine_error}
        </p>
      )}

      {/* Outside the dialog: it closes before the file is chosen. */}
      <input
        ref={torrentFile}
        type="file"
        accept=".torrent,application/x-bittorrent"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void read(file)
        }}
      />
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="p-8 sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Add a torrent</DialogTitle>
            <DialogDescription>Next, choose the library it goes to. You can also drop .torrent files anywhere in the app.</DialogDescription>
          </DialogHeader>
          <form className="flex gap-3" onSubmit={(e) => add(e)}>
            <Input value={magnet} onChange={(e) => setMagnet(e.target.value)} required autoFocus aria-label="Magnet link or .torrent URL" placeholder="Paste a magnet link or .torrent URL" spellCheck={false} className="h-11 min-w-0 flex-1" />
            <Button type="submit" className="h-11">
              Add
            </Button>
          </form>
          <div className="flex items-center gap-3 text-sm text-muted-foreground" aria-hidden="true">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
          <Button
            type="button"
            variant="secondary"
            className="h-11"
            onClick={() => {
              setAddOpen(false)
              torrentFile.current?.click()
            }}
          >
            <FileUp /> Upload a .torrent file
          </Button>
        </DialogContent>
      </Dialog>

      {!!downloads.length && view && <Summary view={view} onLimit={(on) => void limitSpeed(on)} />}

      {!!downloads.length && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-1 flex-wrap gap-2" role="radiogroup" aria-label="Show">
            {FILTERS.filter((f) => f.id === 'all' || f.id === filter || count(f.states)).map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn('rounded-full px-4 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground', filter === f.id && 'bg-surface-raised font-medium text-foreground')}
              >
                {f.label} <span className="tabular-nums opacity-70">{count(f.states)}</span>
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search downloads" aria-label="Search downloads" spellCheck={false} className="h-9 w-56 pl-9" />
          </div>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-9 w-40" aria-label="Sort by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(SORTS).map(([id, s]) => (
                <SelectItem key={id} value={id}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" className="h-9">
                All downloads <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void run(() => unwrap(api().POST('/api/v1/downloads/pause-all')))}>
                <Pause /> Pause all
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void run(() => unwrap(api().POST('/api/v1/downloads/resume-all')))}>
                <Play /> Resume all
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void removeFinished()}>
                <Trash2 /> Remove finished (keep files)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {!view ? (
        <div className="flex flex-col gap-3">
          {[1, 2].map((n) => <Skeleton key={n} className="h-24 rounded-xl" />)}
        </div>
      ) : !downloads.length ? (
        <p className="text-muted-foreground">Nothing is downloading. Grab a release from a search, use Add a torrent, or drop a .torrent file anywhere.</p>
      ) : !shown.length ? (
        <p className="text-muted-foreground">{query.trim() ? `No download matches “${query.trim()}”.` : 'No download here.'}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((d) => (
            <ContextMenu key={d.id}>
              <ContextMenuTrigger asChild>
                <li className="relative flex items-center gap-4 overflow-hidden rounded-xl bg-surface px-5 py-3.5">
                  <Cover url={d.poster_url} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-1">
                      <p className="min-w-0 flex-1 truncate font-medium" title={d.release_title ?? d.name}>
                        {d.release_title ?? d.name}
                      </p>
                      {canPlay(d) && (
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Play ${d.name}`} disabled={!d.playable} title={d.playable ? undefined : 'Nothing to play in this download'} onClick={() => void play(d)}>
                          <TvMinimalPlay />
                        </Button>
                      )}
                      {PAUSABLE.includes(d.state) ? (
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Pause ${d.name}`} onClick={() => void act(d, 'pause')}>
                          <Pause />
                        </Button>
                      ) : RESUMABLE.includes(d.state) ? (
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Resume ${d.name}`} onClick={() => void act(d, 'resume')}>
                          <Play />
                        </Button>
                      ) : null}
                      <DownloadDetails download={d} />
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="size-8" aria-label={`More for ${d.name}`}>
                            <Ellipsis />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">{menu(d, DropdownMenuItem, DropdownMenuSeparator)}</DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-0.5 text-sm text-muted-foreground tabular-nums">
                      <span className={cn(d.state === 'failed' && 'text-danger')}>
                        {stateLabel[d.state] ?? d.state}
                        {d.state === 'waiting' && d.queue_place != null && ` · ${ordinal(d.queue_place)} in line`}
                        {d.state === 'failed' && d.error && ` · ${d.error}`}
                        {!!d.size && (d.progress >= 1 ? ` · ${formatBytes(d.size)}` : ` · ${formatBytes(d.downloaded)} of ${formatBytes(d.size)}`)}
                      </span>
                      <Stats d={d} />
                      {!d.wanted_id ? (
                        // No library chosen: a choice to make, not a failure (an old import error is ignored).
                        <span>
                          Not in a library yet
                          <Button variant="link" size="sm" className="h-auto px-1.5" onClick={() => setPlacing(d)}>
                            Choose a library…
                          </Button>
                        </span>
                      ) : d.import_error ? (
                        <span>
                          <span className="text-danger" role="alert">
                            Not added to {d.library_name ?? 'your library'}: {d.import_error}
                          </span>
                          <Button variant="link" size="sm" className="h-auto px-1.5" onClick={() => void retryImport(d)}>
                            Try again
                          </Button>
                          <Button variant="link" size="sm" className="h-auto px-1.5" onClick={() => setPlacing(d)}>
                            Choose a library…
                          </Button>
                        </span>
                      ) : d.imported_at ? (
                        <span className="text-success">Added to {destination(d) || 'your library'}</span>
                      ) : (
                        <span>
                          {d.completed_at ? 'Adding to' : 'Goes to'} {destination(d)}
                          {!d.completed_at && (
                            <Button variant="link" size="sm" className="h-auto px-1.5" onClick={() => setPlacing(d)}>
                              Change
                            </Button>
                          )}
                        </span>
                      )}
                    </div>
                    {/* Along the row's bottom edge. */}
                    <div className="absolute inset-x-0 bottom-0 h-[3px] bg-surface-raised" role="progressbar" aria-valuenow={Math.round(d.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${d.name} progress`}>
                      <div className={cn('h-full transition-[width] duration-500', d.state === 'failed' ? 'bg-danger' : d.progress >= 1 ? 'bg-success' : d.state === 'paused' || d.state === 'waiting' ? 'bg-muted-foreground/50' : 'bg-info')} style={{ width: `${d.progress * 100}%` }} />
                    </div>
                  </div>
                </li>
              </ContextMenuTrigger>
              <ContextMenuContent>{menu(d, ContextMenuItem, ContextMenuSeparator)}</ContextMenuContent>
            </ContextMenu>
          ))}
        </ul>
      )}

      <Dialog open={!!choosing} onOpenChange={(v) => !v && setChoosing(null)}>
        <DialogContent className="max-h-[80dvh] overflow-y-auto p-8 sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Which one?</DialogTitle>
            <DialogDescription>{choosing?.download.name}</DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-1">
            {choosing?.videos.map((f) => (
              <li key={f.index}>
                <button type="button" className="flex w-full items-center justify-between gap-4 rounded-md px-3 py-2 text-left hover:bg-foreground/10 focus-visible:bg-surface-raised" onClick={() => watch(choosing.download, f)}>
                  <span className="min-w-0 break-all">{f.name.split('/').pop()}</span>
                  <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{formatBytes(f.size)}</span>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <DownloadDestinationDialog
        key={asking?.id}
        open={!!asking}
        onOpenChange={(v) => !v && setAdding((waiting) => waiting.slice(1))}
        name={asking?.name ?? ''}
        skipLabel="Download without adding"
        confirmLabel="Download"
        onChoose={(d) => void start(d)}
      />
      <DownloadDestinationDialog open={!!placing} onOpenChange={(v) => !v && setPlacing(null)} name={placing?.release_title ?? placing?.name ?? ''} skipLabel="Not now" onChoose={(d) => void place(d)} />

      {playing && <MediaPlayer download={playing} onClose={() => setPlaying(null)} />}

      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>It stops downloading and sharing.</AlertDialogDescription>
          </AlertDialogHeader>
          <label className="flex cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" checked={deleteFiles} onChange={(e) => setDeleteFiles(e.target.checked)} className="size-4 accent-[var(--primary)]" /> Also delete the downloaded files
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void remove()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** Live numbers: speeds, time left, peers; while seeding, what was shared. */
function Stats({ d }: { d: Schemas['Download'] }) {
  if (!['downloading', 'seeding', 'queued'].includes(d.state)) return null
  const downloading = d.state !== 'seeding'
  const items = [
    downloading && { icon: ArrowDown, label: 'Download speed', text: formatSpeed(d.download_speed) || '0 B/s' },
    { icon: ArrowUp, label: 'Upload speed', text: formatSpeed(d.upload_speed) || '0 B/s' },
    downloading && d.eta_seconds != null && { icon: Clock, label: 'Time left', text: formatEta(d.eta_seconds) },
    { icon: Users, label: 'Peers', text: `${d.peers} ${d.peers === 1 ? 'peer' : 'peers'} · ${d.seeds} ${d.seeds === 1 ? 'seed' : 'seeds'}` },
    !downloading && { icon: ArrowUp, label: 'Shared', text: `${formatBytes(d.uploaded)} shared · ratio ${d.ratio.toFixed(2)}` },
    !downloading && d.seed_goal && { icon: Sprout, label: 'Seed goal', text: seedLeft(d, d.seed_goal) },
  ].filter((i) => !!i)
  return (
    // Its items join the row's line of facts.
    <ul className="contents">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5" title={i.label}>
          <i.icon className="size-3.5" aria-hidden="true" />
          <span className="sr-only">{i.label}: </span>
          {i.text}
        </li>
      ))}
    </ul>
  )
}

/** The title's poster or cover; a placeholder of the same size when there's none, or it fails to load. */
function Cover({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false)
  if (!url || failed)
    return (
      <div className="flex aspect-[2/3] w-9 shrink-0 items-center justify-center rounded bg-surface-raised text-muted-foreground/60" aria-hidden="true">
        <Film className="size-4" />
      </div>
    )
  return <img src={url} alt="" loading="lazy" className="aspect-[2/3] w-9 shrink-0 rounded bg-surface-raised object-cover" onError={() => setFailed(true)} />
}

const PORT: Record<Schemas['PortState'], string> = {
  checking: 'Opening the port…',
  open: 'Port open',
  refused: 'Router refused the port',
  no_router: 'No router to open the port',
  off: 'Port not opened',
}

/** Totals across downloads, free space, whether peers can reach this server, and "Limit speed". */
function Summary({ view, onLimit }: { view: Schemas['Downloads']; onLimit: (on: boolean) => void }) {
  const sum = (pick: (d: Schemas['Download']) => number) => view.downloads.reduce((total, d) => total + pick(d), 0)
  const active = view.downloads.filter((d) => ['queued', 'downloading'].includes(d.state)).length
  const seeding = view.downloads.filter((d) => d.state === 'seeding').length
  const port = view.port
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl bg-surface px-6 py-4 text-sm text-muted-foreground tabular-nums">
      <span className="flex items-center gap-1.5" title="Download speed">
        <ArrowDown className="size-3.5" aria-hidden="true" />
        <span className="sr-only">Download speed: </span>
        {formatSpeed(sum((d) => d.download_speed)) || '0 B/s'}
      </span>
      <span className="flex items-center gap-1.5" title="Upload speed">
        <ArrowUp className="size-3.5" aria-hidden="true" />
        <span className="sr-only">Upload speed: </span>
        {formatSpeed(sum((d) => d.upload_speed)) || '0 B/s'}
      </span>
      <span>
        {active} downloading · {seeding} seeding
      </span>
      {view.free_space != null && (
        <span className="flex items-center gap-1.5">
          <HardDrive className="size-3.5" aria-hidden="true" />
          {formatBytes(view.free_space)} free
        </span>
      )}
      <span className={cn('flex items-center gap-1.5', port.state === 'open' ? 'text-success' : port.state === 'refused' && 'text-warning')} title={port.detail ?? undefined}>
        <Router className="size-3.5" aria-hidden="true" />
        {PORT[port.state]} · {port.port}
      </span>
      <label className="ml-auto flex cursor-pointer items-center gap-2 text-foreground">
        <Switch checked={view.speed_limited} onCheckedChange={onLimit} />
        Limit speed
      </label>
    </div>
  )
}
