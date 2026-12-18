import type { Schemas } from '@lithium/api-client'
import { formatBytes, formatEta, formatRuntime, formatSpeed, copyStatus, plural, unwrap } from '@lithium/core'
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Check, ChevronDown, ChevronUp, CircleStop, Gauge, Clock, Ellipsis, FileUp, Film, HardDrive, Info, Library, ListChecks, ListX, Magnet, Pause, Play, Plus, RadioTower, RefreshCw, Replace, Router, Search, Sprout, Zap, Trash2, TvMinimalPlay, Users } from 'lucide-react'
import { type ComponentType, type FormEvent, Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CopyBar, CopyControls } from '@/components/CopyToServerDialog'
import DownloadDestinationDialog from '@/components/DownloadDestinationDialog'
import DownloadDetails from '@/components/DownloadDetails'
import DownloadLeftovers from '@/components/DownloadLeftovers'
import DownloadPlan, { usePlan } from '@/components/DownloadPlan'
import DownloadSpeedSharing from '@/components/DownloadSpeedSharing'
import DownloadStats from '@/components/DownloadStats'
import MediaPlayer from '@/components/MediaPlayer'
import { type SelectionButton, SelectionFrame } from '@/components/SelectionBar'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/connection'
import { useEvents } from '@/lib/events'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { seedLeft } from '@/lib/seedGoal'
import { useSelection } from '@/lib/selection'
import { downloadTotals, magnetLink } from '@/lib/downloads'
import { loadDownloadView, saveDownloadView } from '@/lib/downloadView'
import { isTv } from '@/lib/tv'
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
const destination = (d: Schemas['Download']) => (d.library_name ? `${d.library_name}${d.wanted_title ? ` · ${d.wanted_title}` : ''}${d.season != null ? ` · season ${d.season}${d.episodes.length ? `, episode ${d.episodes.join(', ')}` : ''}` : ''}` : '')

const inState =
  (...states: string[]) =>
    (d: Schemas['Download']) =>
      states.includes(d.state)

/** The filter chips: which downloads each shows. */
const FILTERS: { id: string; label: string; test: (d: Schemas['Download']) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'active', label: 'Downloading', test: inState('queued', 'waiting', 'downloading') },
  { id: 'seeding', label: 'Seeding', test: inState('seeding') },
  { id: 'paused', label: 'Paused', test: inState('paused') },
  { id: 'done', label: 'Done', test: inState('completed') },
  { id: 'failed', label: 'Failed', test: inState('failed') },
  { id: 'stalled', label: 'Stalled', test: (d) => d.stalled_minutes != null },
  // Imported downloads whose title left the wanted list (nothing left to get) are placed.
  { id: 'unplaced', label: 'Not in a library', test: (d) => !d.wanted_id && !d.imported_at },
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
const canResume = (d: Schemas['Download']) => RESUMABLE.includes(d.state) && !d.files_removed
/** Grabbed for a wanted title and not in a library yet: another release can take its place. */
const canReplace = (d: Schemas['Download']) => !!d.wanted_id && !d.imported_at
/** Waiting for a place in line, or paused: it can run now, past the limit. */
const canStartNow = (d: Schemas['Download']) => ['waiting', 'paused'].includes(d.state) && !d.completed_at && !d.files_removed
const canAnnounce = (d: Schemas['Download']) => ['downloading', 'seeding'].includes(d.state)
const canRecheck = (d: Schemas['Download']) => !d.files_removed && d.state !== 'queued'
const canPlay = (d: Schemas['Download']) => !d.files_removed && !['failed', 'queued', 'waiting'].includes(d.state)
/** Why a download can't play now, if it can't. */
const noPlay = (d: Schemas['Download']) =>
  !d.playable ? 'Nothing to play in this download' : !d.streaming_allowed && !d.completed_at ? 'This indexer doesn’t allow streaming: play it once it has downloaded' : undefined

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
  /** Downloads from linked servers. */
  const [copies, setCopies] = useState<Schemas['LinkedCopy'][]>([])
  const [magnet, setMagnet] = useState('')
  const torrentFile = useRef<HTMLInputElement>(null)
  /** Torrents waiting for their library, the first one asked about. */
  const [adding, setAdding] = useState<Adding[]>([])
  const asking = adding[0]
  const dropped = droppedTorrents.use()
  const [removing, setRemoving] = useState<Schemas['Download'] | null>(null)
  /** "Remove completed" asks first: their files go, and seeding ones stop before their seed goal. */
  const [clearing, setClearing] = useState(false)
  const [deleteFiles, setDeleteFiles] = useState(false)
  /** The downloads whose library is being chosen, one after the other. */
  const [placingList, setPlacingList] = useState<Schemas['Download'][]>([])
  const placing = placingList[0] ?? null
  const [placingCount, setPlacingCount] = useState(0)
  const setPlacing = (d: Schemas['Download'] | null) => placeEach(d ? [d] : [])
  function placeEach(list: Schemas['Download'][]) {
    setPlacingList(list)
    setPlacingCount(list.length)
  }
  /** What's playing, and the videos to pick from when a download has several. */
  const [playing, setPlaying] = useState<{ id: number; title: string; file: number; audio: boolean; poster?: string | null } | null>(null)
  const [choosing, setChoosing] = useState<{ download: Schemas['Download']; videos: Schemas['TorrentFile'][] } | null>(null)
  // As last shown on this server.
  const [saved] = useState(() => loadDownloadView(key, { filters: FILTERS.map((f) => f.id), sorts: Object.keys(SORTS) }))
  const [filter, setFilter] = useState(saved.filter)
  const [sort, setSort] = useState(saved.sort)
  const [query, setQuery] = useState(saved.query)
  const search = useRef<HTMLInputElement>(null)
  /** Indexer and library filters: 'all', a name, or NONE (added by hand; not in a library). */
  const [indexer, setIndexer] = useState(saved.indexer)
  const [library, setLibrary] = useState(saved.library)
  useEffect(() => saveDownloadView(key, { filter, sort, indexer, library, query }), [key, filter, sort, indexer, library, query])
  const [addOpen, setAddOpen] = useState(false)
  const downloads = view?.downloads ?? []
  const count = (test: (d: Schemas['Download']) => boolean) => downloads.filter(test).length
  const shows = (FILTERS.find((f) => f.id === filter) ?? FILTERS[0]!).test
  const shown = useMemo(() => {
    // Every word must appear in its name, release, title or library.
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = (d: Schemas['Download']) => {
      const text = [d.name, d.release_title, d.wanted_title, d.library_name, d.indexer_name].join(' ').toLowerCase()
      return words.every((w) => text.includes(w))
    }
    const fits = (chosen: string, name?: string | null) => chosen === 'all' || (chosen === NONE ? !name : name === chosen)
    return downloads.filter((d) => shows(d) && matches(d) && fits(indexer, d.indexer_name) && fits(library, d.library_name)).sort(SORTS[sort]!.compare)
  }, [downloads, shows, sort, query, indexer, library])
  const indexers = [...new Set(downloads.flatMap((d) => d.indexer_name ?? []))].sort()
  const libraries = [...new Set(downloads.flatMap((d) => d.library_name ?? []))].sort()
  // A remembered indexer or library with no download left: every one, rather than an empty list.
  useEffect(() => {
    if (!view) return
    if (indexer !== 'all' && indexer !== NONE && !downloads.some((d) => d.indexer_name === indexer)) setIndexer('all')
    if (library !== 'all' && library !== NONE && !downloads.some((d) => d.library_name === library)) setLibrary('all')
  }, [view])
  const unfinished = downloads.filter((d) => d.queue_position != null).length
  const selection = useSelection(shown, (d) => String(d.id))
  /** The picked downloads as they are now (the list reloads as they change). */
  const picked = selection.picked.flatMap((p) => downloads.find((d) => d.id === p.id) ?? [])
  /** Removing the picked downloads asks first: with their files or not. */
  const [removingPicked, setRemovingPicked] = useState<{ files: boolean } | null>(null)
  /** Downloads about to be replaced by another release (after a yes). */
  const [replacing, setReplacing] = useState<Schemas['Download'][] | null>(null)
  /** The download whose speed and sharing are being set. */
  const [tuning, setTuning] = useState<Schemas['Download'] | null>(null)

  async function load() {
    const [torrents, linked] = await Promise.all([unwrap(api().GET('/api/v1/downloads')), unwrap(api().GET('/api/v1/linked-copies'))])
    setView(torrents)
    setCopies(linked)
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

  /** Places the download asked about (null: not now), then asks about the next one. */
  async function place(chosen: Schemas['Destination'] | null) {
    const download = placing
    setPlacingList((list) => list.slice(1))
    if (!download || !chosen) return
    try {
      const updated = await unwrap(api().PUT('/api/v1/downloads/{id}/destination', { params: { path: { id: download.id } }, body: chosen }))
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  /** Pauses or resumes one download; a failure says why, and the list shows what came of it. */
  async function act(download: Schemas['Download'], action: 'pause' | 'resume') {
    const path = { params: { path: { id: download.id } } }
    try {
      await unwrap(action === 'pause' ? api().POST('/api/v1/downloads/{id}/pause', path) : api().POST('/api/v1/downloads/{id}/resume', path))
    } catch (e) {
      toast.error(`${download.release_title ?? download.name}: ${(e as Error).message}`)
    }
    await load().catch(() => {})
  }

  async function play(download: Schemas['Download']) {
    try {
      const files = await unwrap(api().GET('/api/v1/downloads/{id}/files', { params: { path: { id: download.id } } }))
      const playable = files.filter((f) => f.video || f.audio)
      if (!playable.length) return toast.error('This download has nothing to play.')
      if (playable.length === 1) return watch(download, playable[0]!)
      // Tracks in order: their names start with their number.
      setChoosing({ download, videos: playable.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  function watch(download: Schemas['Download'], file: Schemas['TorrentFile']) {
    setChoosing(null)
    setPlaying({ id: download.id, title: file.name.split('/').pop() ?? download.name, file: file.index, audio: file.audio, poster: download.poster_url })
  }

  /** Runs an action, then shows the list as it is, even after a failure (which says why). */
  async function run(action: () => Promise<unknown>) {
    try {
      await action()
    } catch (e) {
      toast.error((e as Error).message)
    }
    await load().catch(() => {})
  }
  const path = (d: Schemas['Download']) => ({ params: { path: { id: d.id } } })
  const recheck = (d: Schemas['Download']) => run(() => unwrap(api().POST('/api/v1/downloads/{id}/recheck', path(d))))
  const moveTo = (d: Schemas['Download'], position: number) => unwrap(api().PUT('/api/v1/downloads/{id}/position', { ...path(d), body: { position } }))
  const move = (d: Schemas['Download'], by: number) => run(() => moveTo(d, Math.max(0, (d.queue_position ?? 0) + by)))
  const startNow = (d: Schemas['Download']) => unwrap(api().POST('/api/v1/downloads/{id}/start-now', path(d)))
  const stopSharing = (d: Schemas['Download']) => unwrap(api().POST('/api/v1/downloads/{id}/stop-sharing', path(d)))
  const announce = (d: Schemas['Download']) =>
    run(async () => {
      await unwrap(api().POST('/api/v1/downloads/{id}/announce', path(d)))
      toast.success(`${d.release_title ?? d.name} is asking for peers`)
    })
  async function copyMagnet(d: Schemas['Download']) {
    try {
      const { trackers } = await unwrap(api().GET('/api/v1/downloads/{id}/details', path(d)))
      await navigator.clipboard.writeText(magnetLink(d.info_hash, d.name, trackers))
      toast.success('Magnet link copied')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const limitSpeed = (on: boolean) => run(() => unwrap(api().PUT('/api/v1/settings/downloads', { body: { speed_limited: on } })))
  const completed = downloads.filter((d) => d.completed_at)
  const stillSeeding = completed.filter((d) => d.state === 'seeding').length
  const removeFinished = () =>
    run(async () => {
      const { removed } = await unwrap(api().POST('/api/v1/downloads/remove-finished'))
      toast.success(removed ? `Removed ${removed} completed ${removed === 1 ? 'download' : 'downloads'} and ${removed === 1 ? 'its' : 'their'} files in the downloads folder. Your libraries keep theirs.` : 'Nothing has completed.')
    })

  /**
   * Runs `request` on each of `list`, a few at a time, then says how it went ("Paused 4 downloads",
   * or "3 of 4 paused" and why the others weren't) and ends selecting.
   */
  async function each(list: Schemas['Download'][], request: (d: Schemas['Download']) => Promise<unknown>, done: string) {
    const failed: string[] = []
    let next = 0
    await Promise.all(
      Array.from({ length: Math.min(4, list.length) }, async () => {
        while (next < list.length) {
          const d = list[next++]!
          try {
            await request(d)
          } catch (e) {
            failed.push(`${d.release_title ?? d.name}: ${(e as Error).message}`)
          }
        }
      }),
    )
    if (!failed.length) toast.success(`${done[0]!.toUpperCase()}${done.slice(1)} ${plural(list.length, 'download')}`)
    else toast.error(`${list.length - failed.length} of ${list.length} ${done}`, { description: failed.slice(0, 3).join('\n') + (failed.length > 3 ? '\n…' : '') })
    selection.stop()
    await load().catch(() => {})
  }
  const pickedSize = picked.reduce((sum, d) => sum + (d.size ?? 0), 0)
  /** What the bar offers for the picked downloads: only what applies to at least one. */
  const bulk: SelectionButton[] = [
    picked.some((d) => PAUSABLE.includes(d.state)) && { id: 'pause', label: 'Pause', icon: Pause, run: () => void each(picked.filter((d) => PAUSABLE.includes(d.state)), (d) => unwrap(api().POST('/api/v1/downloads/{id}/pause', path(d))), 'paused') },
    picked.some(canStartNow) && { id: 'start-now', label: 'Start now', icon: Zap, run: () => void each(picked.filter(canStartNow), startNow, 'started') },
    picked.some(canResume) && { id: 'resume', label: 'Resume', icon: Play, run: () => void each(picked.filter(canResume), (d) => unwrap(api().POST('/api/v1/downloads/{id}/resume', path(d))), 'resumed') },
    picked.some(canRecheck) && { id: 'recheck', label: 'Check files again', icon: RefreshCw, run: () => void each(picked.filter(canRecheck), (d) => unwrap(api().POST('/api/v1/downloads/{id}/recheck', path(d))), 'checking') },
    picked.length > 0 && { id: 'remove', label: 'Remove from list', icon: ListX, run: () => setRemovingPicked({ files: false }) },
    picked.length > 0 && { id: 'delete', label: 'Delete with files', icon: Trash2, run: () => setRemovingPicked({ files: true }) },
    // Less used: under More when the line is full.
    picked.some((d) => d.queue_position != null) && { id: 'top', label: 'Move to top', icon: ArrowUpToLine, run: () => void moveToTop(picked.filter((d) => d.queue_position != null)) },
    picked.some((d) => d.state === 'seeding') && { id: 'stop-sharing', label: 'Stop sharing', icon: CircleStop, run: () => void each(picked.filter((d) => d.state === 'seeding'), stopSharing, 'stopped sharing') },
    picked.some((d) => !d.imported_at) && { id: 'place', label: 'Choose a library…', icon: Library, run: () => (placeEach(picked.filter((d) => !d.imported_at)), selection.stop()) },
    picked.some(canAnnounce) && { id: 'announce', label: 'Ask for peers', icon: RadioTower, run: () => void each(picked.filter(canAnnounce), (d) => unwrap(api().POST('/api/v1/downloads/{id}/announce', path(d))), 'announced') },
    picked.some(canReplace) && { id: 'replace', label: 'Find another release', icon: Replace, run: () => setReplacing(picked.filter(canReplace)) },
  ].filter((b) => !!b)
  /** Puts `list` first in line, in the order they were picked. */
  async function moveToTop(list: Schemas['Download'][]) {
    // One at a time, last first: each lands at the top, so the first picked ends first.
    const failed: string[] = []
    for (const d of [...list].reverse()) await moveTo(d, 0).catch((e: Error) => failed.push(`${d.release_title ?? d.name}: ${e.message}`))
    if (failed.length) toast.error(`${list.length - failed.length} of ${list.length} moved to the top`, { description: failed.slice(0, 3).join('\n') })
    else toast.success(`Moved ${plural(list.length, 'download')} to the top`)
    selection.stop()
    await load().catch(() => {})
  }
  async function replace(list: Schemas['Download'][]) {
    setReplacing(null)
    await each(list, (d) => unwrap(api().POST('/api/v1/downloads/{id}/replace', path(d))), 'replaced')
  }
  async function removePicked(files: boolean) {
    setRemovingPicked(null)
    await each(picked, (d) => unwrap(api().DELETE('/api/v1/downloads/{id}', { params: { path: { id: d.id }, query: { delete_files: files } } })), files ? 'deleted' : 'removed')
  }

  /** Keyboard shortcuts (lib/shortcuts.ts, "Downloads"); the latest state, read by one listener. */
  const onKey = useRef<(event: KeyboardEvent) => void>(undefined)
  onKey.current = (event) => {
    const target = event.target as HTMLElement
    if (event.defaultPrevented || isTv() || target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
    const mod = event.metaKey || event.ctrlKey
    const id = Number((document.activeElement as HTMLElement | null)?.closest?.('[data-download]')?.getAttribute('data-download'))
    const focused = downloads.find((d) => d.id === id)
    const targets = selection.selecting && picked.length ? picked : focused ? [focused] : []
    const handled = () => event.preventDefault()
    if (event.key === '/' && !mod) {
      handled()
      search.current?.focus()
    } else if (event.key.toLowerCase() === 'a' && mod && !event.shiftKey && !event.altKey && shown.length) {
      handled()
      selection.start()
      selection.all()
    } else if (event.key.toLowerCase() === 'p' && !mod && !event.altKey && targets.length) {
      handled()
      // Pauses what runs; when nothing runs, resumes.
      const pausing = targets.filter((d) => PAUSABLE.includes(d.state))
      if (targets.length === 1 && !selection.selecting) void act(targets[0]!, pausing.length ? 'pause' : 'resume')
      else if (pausing.length) void each(pausing, (d) => unwrap(api().POST('/api/v1/downloads/{id}/pause', path(d))), 'paused')
      else void each(targets.filter(canResume), (d) => unwrap(api().POST('/api/v1/downloads/{id}/resume', path(d))), 'resumed')
    } else if ((event.key === 'Delete' || (event.key === 'Backspace' && mod)) && targets.length) {
      handled()
      if (selection.selecting && picked.length) setRemovingPicked({ files: false })
      else setRemoving(targets[0]!)
    }
  }
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey.current?.(event)
    addEventListener('keydown', listen)
    return () => removeEventListener('keydown', listen)
  }, [])

  /** A download's actions, for its ⋯ menu and its right-click menu. */
  function menu(d: Schemas['Download'], Item: MenuItem, Separator: ComponentType) {
    const actions = [
      canPlay(d) && { label: 'Play', icon: TvMinimalPlay, disabled: !!noPlay(d), run: () => play(d) },
      canStartNow(d) && { label: 'Start now', icon: Zap, run: () => run(() => startNow(d)) },
      PAUSABLE.includes(d.state) && { label: 'Pause', icon: Pause, run: () => act(d, 'pause') },
      canResume(d) && { label: 'Resume', icon: Play, run: () => act(d, 'resume') },
      d.queue_position != null && { label: 'Move to top', icon: ArrowUpToLine, disabled: d.queue_position === 0, run: () => run(() => moveTo(d, 0)) },
      d.queue_position != null && { label: 'Move up', icon: ChevronUp, disabled: d.queue_position === 0, run: () => move(d, -1) },
      d.queue_position != null && { label: 'Move down', icon: ChevronDown, disabled: d.queue_position >= unfinished - 1, run: () => move(d, 1) },
      d.queue_position != null && { label: 'Move to bottom', icon: ArrowDownToLine, disabled: d.queue_position >= unfinished - 1, run: () => run(() => moveTo(d, unfinished - 1)) },
      !d.files_removed && { label: 'Check files again', icon: RefreshCw, disabled: !canRecheck(d), run: () => recheck(d) },
      !d.files_removed && d.state !== 'failed' && { label: 'Speed and sharing…', icon: Gauge, run: () => setTuning(d) },
      d.state === 'seeding' && { label: 'Stop sharing', icon: CircleStop, run: () => run(() => stopSharing(d)) },
      canAnnounce(d) && { label: 'Ask for peers', icon: RadioTower, run: () => announce(d) },
      !d.files_removed && { label: 'Copy magnet link', icon: Magnet, run: () => copyMagnet(d) },
      !d.imported_at && { label: d.wanted_id ? 'Change library…' : 'Choose a library…', icon: Library, run: () => setPlacing(d) },
      canReplace(d) && { label: 'Find another release…', icon: Replace, run: () => setReplacing([d]) },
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
          <p className="mt-2 text-muted-foreground">What the built-in torrent client is fetching and sharing, and what comes from linked servers.</p>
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

      {copies.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="from-linked">
          <h3 id="from-linked" className="font-semibold">
            From linked servers
          </h3>
          <ul className="flex flex-col gap-3">
            {copies.map((copy) => (
              <li key={copy.id} className="flex flex-col gap-1.5 rounded-xl bg-surface px-5 py-3.5">
                <div className="flex items-center gap-1">
                  <p className="min-w-0 flex-1 truncate font-medium">
                    {copy.item_id == null ? (
                      copy.title
                    ) : (
                      <Link to={`/title/s-${key}-${copy.item_id}`} className="hover:underline">
                        {copy.title}
                      </Link>
                    )}
                  </p>
                  <CopyControls server={key} copy={copy} onChange={() => void load()} />
                </div>
                {copy.state !== 'done' && copy.state !== 'failed' && <CopyBar copy={copy} />}
                <p className={cn('text-sm break-words', copy.state === 'failed' ? 'text-danger' : 'text-muted-foreground')}>
                  From {copy.servers.join(' and ')} · {copyStatus(copy)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!!downloads.length && view && <Summary view={view} onLimit={(on) => void limitSpeed(on)} />}

      {!!downloads.length && (
        <div className="flex flex-wrap items-center gap-3">
          {/* Its own line: the controls beside it would squeeze the chips into a column. */}
          <div className="flex basis-full flex-wrap gap-1" role="radiogroup" aria-label="Show">
            {FILTERS.filter((f) => f.id === 'all' || f.id === filter || count(f.test)).map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn('rounded-full px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground', filter === f.id && 'bg-surface-raised font-medium text-foreground')}
              >
                {f.label} <span className="tabular-nums opacity-70">{count(f.test)}</span>
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input ref={search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search downloads" aria-label="Search downloads" spellCheck={false} className="h-9 w-56 pl-9" />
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
          {indexers.length > 0 && (
            <Choose label="Indexer" value={indexer} onChange={setIndexer} all="Every indexer" none="Added by hand" options={indexers} />
          )}
          {libraries.length > 0 && (
            <Choose label="Library" value={library} onChange={setLibrary} all="Every library" none="Not in a library" options={libraries} />
          )}
          <Button variant="secondary" className="h-9" aria-pressed={selection.selecting} onClick={selection.selecting ? selection.stop : selection.start}>
            <ListChecks /> {selection.selecting ? 'Done' : 'Select'}
          </Button>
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
            </DropdownMenuContent>
          </DropdownMenu>
          {completed.length > 0 && (
            <Button variant="secondary" className="h-9" onClick={() => setClearing(true)}>
              <Trash2 /> Remove completed
            </Button>
          )}
        </div>
      )}

      {!!shown.length && <Totals list={selection.selecting && picked.length ? picked : shown} picked={selection.selecting && picked.length > 0} />}

      {view && <DownloadLeftovers changes={downloads.length} />}

      {!view ? (
        <div className="flex flex-col gap-3">
          {[1, 2].map((n) => <Skeleton key={n} className="h-24 rounded-xl" />)}
        </div>
      ) : !downloads.length ? (
        !copies.length && <p className="text-muted-foreground">Nothing is downloading. Grab a release from a search, use Add a torrent, or drop a .torrent file anywhere.</p>
      ) : !shown.length ? (
        <p className="text-muted-foreground">{query.trim() ? `No download matches “${query.trim()}”.` : 'No download here.'}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((d) => {
            const selected = selection.selecting && selection.has(d)
            return (
            <ContextMenu key={d.id}>
              <ContextMenuTrigger asChild>
                <li
                  data-download={d.id}
                  className={cn('relative flex items-center gap-4 overflow-hidden rounded-xl bg-surface px-5 py-3.5', selection.selecting && 'cursor-pointer', selected && 'ring-2 ring-primary ring-inset')}
                  // ⌘/Ctrl-click starts selecting; while selecting, a click on the row (not on one of its buttons) ticks it.
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest('button, a, input, [role="menuitem"]')) return
                    if (!selection.selecting && !event.metaKey && !event.ctrlKey) return
                    if (!selection.selecting) selection.start()
                    selection.toggle(d, event.shiftKey)
                  }}
                >
                  {selection.selecting && (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={selected}
                      aria-label={`Select ${d.release_title ?? d.name}`}
                      className={cn(
                        'grid size-7 shrink-0 place-items-center rounded-full ring-2 transition-colors outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] focus-visible:outline-solid',
                        selected ? 'bg-primary text-primary-foreground ring-primary' : 'ring-muted-foreground/60 hover:ring-foreground',
                      )}
                      onClick={(event) => selection.toggle(d, event.shiftKey)}
                      // Shift-Space ticks a range, as Shift-click does.
                      onKeyDown={(event) => event.key === ' ' && event.shiftKey && (event.preventDefault(), selection.toggle(d, true))}
                    >
                      {selected && <Check className="size-4" strokeWidth={3} aria-hidden />}
                    </button>
                  )}
                  <Cover url={d.poster_url} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    {/* Phones: the name on its own line, the actions under it. */}
                    <div className="flex flex-wrap items-center gap-1">
                      <p className="min-w-0 flex-1 basis-full truncate font-medium sm:basis-0" title={d.release_title ?? d.name}>
                        {d.release_title ?? d.name}
                      </p>
                      {canPlay(d) && (
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Play ${d.name}`} disabled={!!noPlay(d)} title={noPlay(d)} onClick={() => void play(d)}>
                          <TvMinimalPlay />
                        </Button>
                      )}
                      {PAUSABLE.includes(d.state) ? (
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Pause ${d.name}`} onClick={() => void act(d, 'pause')}>
                          <Pause />
                        </Button>
                      ) : RESUMABLE.includes(d.state) && !d.files_removed ? (
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Resume ${d.name}`} onClick={() => void act(d, 'resume')}>
                          <Play />
                        </Button>
                      ) : null}
                      <DownloadPlan download={d} />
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
                        {d.start_now ? ' · started now' : d.state === 'waiting' && d.queue_place != null && ` · ${ordinal(d.queue_place)} in line`}
                        {d.state === 'failed' && d.error && ` · ${d.error}`}
                        {!!d.size && (d.progress >= 1 ? ` · ${formatBytes(d.size)}` : ` · ${formatBytes(d.downloaded)} of ${formatBytes(d.size)}`)}
                      </span>
                      {d.stalled_minutes != null && <span className="text-warning">No peers for {formatRuntime(d.stalled_minutes)}</span>}
                      {d.indexer_name && <span>From {d.indexer_name}</span>}
                      <DownloadStats d={d} />
                      {!d.wanted_id && !d.imported_at ? (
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
                        <span className="text-success">
                          Added to {destination(d) || 'your library'}
                          {d.files_removed && <span className="text-muted-foreground"> · done sharing, removed from the downloads folder</span>}
                        </span>
                      ) : (
                        <span>
                          {d.completed_at ? 'Adding to' : 'Goes to'} <PlannedFolder d={d} />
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
            )
          })}
        </ul>
      )}
      {selection.selecting && <SelectionFrame selection={selection} buttons={bulk} label="Selected downloads" empty="Pick downloads" />}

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
      <DownloadDestinationDialog
        key={placing?.id}
        open={!!placing}
        onOpenChange={(v) => !v && placeEach([])}
        name={placing?.release_title ?? placing?.name ?? ''}
        step={placingCount > 1 ? `${placingCount - placingList.length + 1} of ${placingCount}` : undefined}
        skipLabel={placingList.length > 1 ? 'Skip this one' : 'Not now'}
        onChoose={(d) => void place(d)}
      />

      <DownloadSpeedSharing download={tuning} onClose={() => setTuning(null)} onSaved={() => void load().catch(() => {})} />

      {playing && <MediaPlayer key={`${playing.id}-${playing.file}`} download={playing} meta={{ title: playing.title, poster: playing.poster }} onClose={() => setPlaying(null)} />}

      <AlertDialog open={clearing} onOpenChange={setClearing}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {completed.length === 1 ? 'the completed download' : `all ${completed.length} completed downloads`}?</AlertDialogTitle>
            <AlertDialogDescription>
              {stillSeeding ? `${stillSeeding} still ${stillSeeding === 1 ? 'shares' : 'share'}: ${stillSeeding === 1 ? 'it stops' : 'they stop'} now, even if the seed goal (ratio or time) isn’t reached yet. ` : ''}
              They leave Downloads, and their files are deleted from the downloads folder. What’s in your libraries stays.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void removeFinished()}>
              Remove completed
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!replacing} onOpenChange={(v) => !v && setReplacing(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>{replacing?.length === 1 ? `Find another release for ${replacing[0]!.wanted_title ?? replacing[0]!.name}?` : `Find other releases for ${plural(replacing?.length ?? 0, 'download')}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {replacing?.length === 1 ? 'This download stops, and its files in the downloads folder are deleted.' : 'They stop, and their files in the downloads folder are deleted.'} Lithium never grabs {replacing?.length === 1 ? 'this release' : 'those releases'} again for {replacing?.length === 1 ? 'this title' : 'these titles'}, and searches your indexers for the next best now.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep {replacing?.length === 1 ? 'it' : 'them'}</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void replace(replacing ?? [])}>
              Find another release
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removingPicked} onOpenChange={(v) => !v && setRemovingPicked(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {removingPicked?.files ? 'Delete' : 'Remove'} {plural(picked.length, 'download')}
              {removingPicked?.files && pickedSize > 0 ? ` (${formatBytes(pickedSize)})` : ''}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {removingPicked?.files
                ? 'They stop downloading and sharing, and their files in the downloads folder are deleted. What’s already in your libraries stays.'
                : 'They stop downloading and sharing, and leave Downloads. Their files stay.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void removePicked(!!removingPicked?.files)}>
              {removingPicked?.files ? 'Delete with files' : 'Remove from list'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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

const NONE = '__none'

/** A filter by indexer or library: every one, a name, or none. */
function Choose({ label, value, onChange, all, none, options }: { label: string; value: string; onChange: (v: string) => void; all: string; none: string; options: string[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-9 w-44" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
        <SelectItem value={NONE}>{none}</SelectItem>
      </SelectContent>
    </Select>
  )
}

/** "3 downloads · 12 GB · ↓ 4 MB/s ↑ 1 MB/s · all in around 23:40", for what's shown or picked. */
function Totals({ list, picked }: { list: Schemas['Download'][]; picked: boolean }) {
  const t = downloadTotals(list)
  const at = t.seconds != null && t.seconds < 7 * 86400 ? new Date(Date.now() + t.seconds * 1000) : null
  const when = at && (at.toDateString() === new Date().toDateString() ? at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : at.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }))
  return (
    // Not live: its speeds change every few seconds.
    <p className="-mt-6 text-sm text-muted-foreground tabular-nums">
      {plural(t.count, 'download')}
      {picked ? ' picked' : ' shown'}
      {t.size > 0 && ` · ${formatBytes(t.size)}`} · <ArrowDown className="inline size-3.5 align-[-2px]" aria-label="Download speed" /> {formatSpeed(t.down) || '0 B/s'}{' '}
      <ArrowUp className="inline size-3.5 align-[-2px]" aria-label="Upload speed" /> {formatSpeed(t.up) || '0 B/s'}
      {when && ` · all in around ${when}`}
    </p>
  )
}

/** Where the files go: the library and their folder in it, once known; else the library and title. */
function PlannedFolder({ d }: { d: Schemas['Download'] }) {
  const { plan } = usePlan(d)
  if (!plan) return <>{destination(d)}</>
  return (
    <>
      {plan.library}
      {plan.folder && <span className="font-mono text-xs"> / {plan.folder}</span>}
    </>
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

/** What the port status means, and what to do about it. */
function PortHelp({ port }: { port: Schemas['PortStatus'] }) {
  const fix = (
    <>
      <p className="mt-3 font-medium">To fix it</p>
      <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>Open your router’s settings page (often 192.168.1.1 or 192.168.0.1, or its app).</li>
        <li>Turn on UPnP (sometimes called “UPnP IGD” or “automatic port forwarding”). Lithium tries again every 10 minutes.</li>
        <li>
          Or forward port <span className="font-medium text-foreground tabular-nums">{port.port}</span>, TCP and UDP, to this server’s address on your network.
        </li>
      </ol>
      <p className="mt-3 text-muted-foreground">Behind a VPN, the port must be opened by the VPN provider instead, if it allows it.</p>
    </>
  )
  if (port.state === 'open')
    return (
      <p>
        Your router forwards port {port.port}{port.external_ip ? ` (public address ${port.external_ip})` : ''}, so other peers can connect to this server: downloads find more sources and share back.
      </p>
    )
  if (port.state === 'checking') return <p>Lithium is asking your router to open port {port.port} (UPnP).</p>
  return (
    <>
      <p>
        {port.state === 'refused'
          ? `Lithium asked your router to open port ${port.port} (UPnP), and it said no${port.detail ? `: “${port.detail}”` : ''}. Routers often do this when UPnP is turned off or limited.`
          : port.state === 'no_router'
            ? `No router answered when Lithium asked to open port ${port.port} (UPnP): it may be turned off, or not supported.`
            : `Port ${port.port} isn’t opened on your router.`}
      </p>
      <p className="mt-2 text-muted-foreground">Downloads still work, but only through peers that can be reached themselves, so they can be slower and share less.</p>
      {fix}
    </>
  )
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
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className={cn('-mx-2 flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-foreground/10', port.state === 'open' ? 'text-success' : port.state === 'refused' && 'text-warning')}>
            <Router className="size-3.5" aria-hidden="true" />
            {PORT[port.state]} · {port.port}
            <Info className="size-3.5 opacity-70" aria-label="Why, and how to fix it" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] text-sm">
          <PortHelp port={port} />
        </PopoverContent>
      </Popover>
      {view.schedule?.mode === 'off' && (
        <span className="flex items-center gap-1.5 text-warning" role="status">
          <Clock className="size-3.5" aria-hidden="true" />
          No transfer{view.schedule.until ? ` until ${view.schedule.until}` : ''} (schedule)
        </span>
      )}
      {view.low_disk && (
        <span className="flex items-center gap-1.5 text-warning" role="status">
          <HardDrive className="size-3.5" aria-hidden="true" />
          Downloads wait: low disk space
        </span>
      )}
      <label className="ml-auto flex cursor-pointer items-center gap-2 text-foreground">
        <Switch checked={view.speed_limited} onCheckedChange={onLimit} />
        Limit speed
        {view.schedule?.until && <span className="text-muted-foreground">· scheduled until {view.schedule.until}</span>}
      </label>
    </div>
  )
}
