import { plural, unwrap } from '@lithium/core'
import { ArrowDownToLine, Check, Clock, Ellipsis, Eye, EyeOff, FolderInput, Heart, ListEnd, ListMusic, ListPlus, type LucideIcon, Play, RefreshCw, RotateCcw, Wrench, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import FixMatchDialog from '@/components/FixMatchDialog'
import { askMove } from '@/components/MoveDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAboveBars } from '@/lib/aboveBars'
import { assistantButton, assistantReady } from '@/lib/assistant'
import { libraries } from '@/lib/libraries'
import { monitorChanges, setMonitored } from '@/lib/monitoring'
import { moveTargets } from '@/lib/moveTitles'
import { keepOffline, offlinePrefs, offlineSupported } from '@/lib/offline/actions'
import { askPlaylist, builtinEntry, builtins, type BuiltinKind, loadBuiltins, loadPlaylists } from '@/lib/playlists'
import { addToQueue, type Entry, playableOf, playNext, playNow } from '@/lib/queue'
import { type Picked, type Selection, type SelectionAction, selectionActions, watchNow } from '@/lib/selection'
import { api, isAdminOf, useServers } from '@/lib/servers'
import { cn } from '@/lib/utils'
import { noteWatchState, watchStates } from '@/lib/watchState'

/** Runs `run` on each picked item, a few at a time, then says how it went. */
async function each(picked: Picked[], run: (p: Picked) => Promise<unknown>, done: string) {
  const failed: string[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(4, picked.length) }, async () => {
      while (next < picked.length) {
        const p = picked[next++]!
        try {
          await run(p)
        } catch (e) {
          failed.push(`${p.item.title}: ${(e as Error).message}`)
        }
      }
    }),
  )
  if (!failed.length) toast.success(`${plural(picked.length, 'item')} ${done}`)
  else toast.error(`${picked.length - failed.length} of ${picked.length} ${done}`, { description: failed.slice(0, 3).join('\n') + (failed.length > 3 ? '\n…' : '') })
}

/** Adds what isn't in Favorites or Later yet, in one request. */
async function addBuiltin(picked: Picked[], kind: BuiltinKind) {
  const server = picked[0]!.server
  const playlist = builtins.get()[server]?.[kind]
  if (!playlist) throw new Error('it isn’t loaded yet, try again in a moment')
  const fresh = picked.map((p) => p.item.id).filter((id) => !builtinEntry(server, kind, id))
  if (fresh.length) await unwrap(api(server).POST('/api/v1/playlists/{id}/items', { params: { path: { id: playlist.id } }, body: { item_ids: fresh } }))
  loadBuiltins(server)
  loadPlaylists(server)
}

/** Everything the picked items play, in the order they were shown. */
async function entriesOf(picked: Picked[]): Promise<Entry[]> {
  const lists = await Promise.all(picked.map((p) => playableOf(p.server, { item: p.item.id })))
  return lists.flat()
}

const BUTTONS: Record<SelectionAction, { label: string; icon: LucideIcon }> = {
  play: { label: 'Play', icon: Play },
  next: { label: 'Play next', icon: ListPlus },
  queue: { label: 'Add to queue', icon: ListEnd },
  playlist: { label: 'Add to playlist…', icon: ListMusic },
  favorites: { label: 'Add to Favorites', icon: Heart },
  later: { label: 'Save for later', icon: Clock },
  watched: { label: 'Mark watched', icon: Check },
  unwatched: { label: 'Mark unwatched', icon: RotateCcw },
  monitor: { label: 'Monitor', icon: Eye },
  unmonitor: { label: 'Unmonitor', icon: EyeOff },
  offline: { label: 'Keep offline', icon: ArrowDownToLine },
  refresh: { label: 'Refresh metadata', icon: RefreshCw },
  fix: { label: 'Fix match…', icon: Wrench },
  move: { label: 'Move to library…', icon: FolderInput },
}

/**
 * Under a list while selecting: how many are picked, Select all and Clear, and the actions that
 * fit all of them. Each action says how it went, then selecting ends.
 */
export default function SelectionBar({ selection }: { selection: Selection }) {
  const servers = useServers()
  // Favorites, Later and monitoring change what's offered.
  builtins.use()
  monitorChanges.use()
  watchStates.use()
  const [fixing, setFixing] = useState<{ list: Picked[]; at: number } | null>(null)
  const { picked } = selection
  const libraryList = libraries.list.use()
  const actions = selectionActions(picked, {
    isAdmin: (key) => isAdminOf(servers.find((s) => s.key === key)),
    offline: offlineSupported(),
    canMove: (list) => moveTargets(libraryList, list[0]!.server, list.map((p) => p.item)).length > 0,
  })
  if (!selection.selecting && !fixing) return null

  async function act(action: SelectionAction) {
    const list = [...picked]
    const play = (then: (entries: Entry[]) => void) =>
      entriesOf(list)
        .then((entries) => (entries.length ? then(entries) : toast('Nothing to play here.')))
        .catch((e: Error) => toast.error(e.message))
    switch (action) {
      case 'play':
        return play((e) => playNow(e)).then(selection.stop)
      case 'next':
        return play(playNext).then(selection.stop)
      case 'queue':
        return play(addToQueue).then(selection.stop)
      case 'playlist':
        askPlaylist({ server: list[0]!.server, items: list.map((p) => p.item) })
        return selection.stop()
      case 'favorites':
      case 'later':
        try {
          await addBuiltin(list, action)
          toast.success(`${plural(list.length, 'item')} ${action === 'favorites' ? 'in Favorites' : 'saved for later'}`)
          selection.stop()
        } catch (e) {
          toast.error((e as Error).message)
        }
        return
      case 'watched':
      case 'unwatched': {
        const on = action === 'watched'
        await each(
          list.filter((p) => (on ? !watchNow(p).watched : watchNow(p).watched || watchNow(p).position > 0)),
          async ({ server, item }) => {
            const path = { params: { path: { id: item.id } } }
            noteWatchState(server, await unwrap(on ? api(server).PUT('/api/v1/items/{id}/watched', path) : api(server).DELETE('/api/v1/items/{id}/watched', path)))
          },
          on ? 'marked watched' : 'marked unwatched',
        )
        return selection.stop()
      }
      case 'monitor':
      case 'unmonitor': {
        const on = action === 'monitor'
        await each(list, ({ server, item }) => setMonitored(server, item.id, on), on ? 'monitored' : 'no longer monitored')
        return selection.stop()
      }
      case 'offline':
        await each(list, ({ server, item }) => keepOffline(server, 'item', item.id, item.title, offlinePrefs.get().quality ?? 'original'), 'kept offline')
        return selection.stop()
      case 'refresh':
        await each(list, ({ server, item }) => unwrap(api(server).POST('/api/v1/items/{id}/metadata/refresh', { params: { path: { id: item.id }, query: { mode: 'replace' } } })), 'refreshing')
        return selection.stop()
      case 'fix':
        setFixing({ list, at: 0 })
        return selection.stop()
      case 'move':
        askMove(list[0]!.server, list.map((p) => p.item))
        return selection.stop()
    }
  }

  const fix = fixing?.list[fixing.at]
  const nextFix = () => setFixing((f) => (f && f.at + 1 < f.list.length ? { ...f, at: f.at + 1 } : null))

  return (
    <>
      {selection.selecting && <SelectionFrame selection={selection} buttons={actions.map((action) => ({ id: action, ...BUTTONS[action], run: () => void act(action) }))} />}
      {fix && fixing && (
        <FixMatchDialog
          // A new dialog for each title: its search starts from it.
          key={`${fix.server}:${fix.item.id}`}
          server={fix.server}
          item={{ id: fix.item.id, kind: fix.item.kind, title: fix.item.title, year: fix.item.year }}
          walk={{ position: fixing.at + 1, total: fixing.list.length, onSkip: nextFix }}
          open
          onOpenChange={(open) => !open && setFixing(null)}
          onMatched={nextFix}
        />
      )}
    </>
  )
}

/** An action of a selection bar. */
export type SelectionButton = { id: string; label: string; icon: LucideIcon; run: () => void }

/**
 * The bar under a list while selecting: how many are picked, Select all and Clear, the `buttons`
 * (those that don't fit on one line under More) and Done.
 */
export function SelectionFrame({
  selection,
  buttons,
  label = 'Selected items',
  empty = 'Pick items',
}: {
  selection: { selecting: boolean; picked: unknown[]; all: () => void; clear: () => void; stop: () => void }
  buttons: SelectionButton[]
  label?: string
  empty?: string
}) {
  // At the bottom of the window, on the assistant's row (its button bottom right: the bar ends before it).
  const assistant = assistantButton.use() && assistantReady()
  const above = useAboveBars()
  // One line always: the actions that fit keep their labels, the rest are under More. Their
  // widths come from a hidden copy of the row.
  const strip = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(buttons.length)
  const offered = buttons.map((b) => b.id).join()
  useLayoutEffect(() => {
    const room = strip.current
    const row = measure.current
    if (!room || !row) return
    const fit = () => {
      const widths = [...row.children].map((b) => (b as HTMLElement).offsetWidth + 4)
      const more = widths.pop() ?? 0
      const all = widths.reduce((sum, w) => sum + w, 0)
      if (all <= room.clientWidth) return setFits(widths.length)
      let used = more
      let n = 0
      while (n < widths.length && used + widths[n]! <= room.clientWidth) used += widths[n++]!
      setFits(n)
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(room)
    return () => watch.disconnect()
  }, [offered, selection.selecting])
  return (
    <>
      {/* Room at the end of the page, so the bar never covers its last row. */}
      <div className="h-20" aria-hidden />
      {/* Across the page's column (right of the sidebar, as wide as the page), whatever its length. */}
        <div className={cn('pointer-events-none fixed inset-x-0 z-30 lg:left-[14.5rem]', above)}>
          <div className={cn('mx-auto max-w-[1600px] px-5 sm:px-10 lg:px-14', assistant && 'pr-20 sm:pr-24 lg:pr-24')}>
            <div
              role="toolbar"
              aria-label={label}
              className="pointer-events-auto flex min-h-14 items-center gap-1 overflow-hidden rounded-xl bg-surface-raised/95 p-2 shadow-lg ring-1 ring-border backdrop-blur"
            >
              <p role="status" className="shrink-0 px-2 font-medium whitespace-nowrap tabular-nums">
                {selection.picked.length ? `${selection.picked.length} selected` : empty}
              </p>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={selection.all}>
                Select all
              </Button>
              {selection.picked.length > 0 && (
                <Button variant="ghost" size="sm" className="shrink-0" onClick={selection.clear}>
                  Clear
                </Button>
              )}
              <span className="mx-1 h-6 w-px shrink-0 bg-border" aria-hidden />
              <div ref={strip} className="relative flex min-w-0 flex-1 items-center gap-1">
                {/* The row as it would be with every label, to measure (never seen nor focused). */}
                <div ref={measure} aria-hidden inert className="invisible absolute flex gap-1">
                  {buttons.map(({ id, label, icon: Icon }) => (
                    <Button key={id} variant="ghost" size="sm" tabIndex={-1}>
                      <Icon /> {label}
                    </Button>
                  ))}
                  <Button variant="ghost" size="sm" tabIndex={-1}>
                    <Ellipsis /> More
                  </Button>
                </div>
                {buttons.slice(0, fits).map(({ id, label, icon: Icon, run }) => (
                  <Button key={id} variant="ghost" size="sm" className="shrink-0" onClick={run}>
                    <Icon aria-hidden /> {label}
                  </Button>
                ))}
                {fits < buttons.length && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="shrink-0">
                        <Ellipsis aria-hidden /> More
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start">
                      {buttons.slice(fits).map(({ id, label, icon: Icon, run }) => (
                        <DropdownMenuItem key={id} onSelect={run}>
                          <Icon aria-hidden /> {label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={selection.stop}>
                <X aria-hidden /> Done
              </Button>
            </div>
          </div>
        </div>
    </>
  )
}
