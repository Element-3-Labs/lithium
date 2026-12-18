import { plural, unwrap } from '@lithium/core'
import { ArrowDownToLine, Check, Clock, Eye, EyeOff, Heart, ListEnd, ListMusic, ListPlus, type LucideIcon, Play, RefreshCw, RotateCcw, Wrench, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import FixMatchDialog from '@/components/FixMatchDialog'
import { Button } from '@/components/ui/button'
import { monitorChanges, setMonitored } from '@/lib/monitoring'
import { keepOffline, offlinePrefs, offlineSupported } from '@/lib/offline/actions'
import { askPlaylist, builtinEntry, builtins, type BuiltinKind, loadBuiltins, loadPlaylists } from '@/lib/playlists'
import { addToQueue, type Entry, playableOf, playNext, playNow } from '@/lib/queue'
import { type Picked, type Selection, type SelectionAction, selectionActions, watchNow } from '@/lib/selection'
import { api, isAdminOf, useServers } from '@/lib/servers'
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
  if (!selection.selecting && !fixing) return null
  const actions = selectionActions(picked, { isAdmin: (key) => isAdminOf(servers.find((s) => s.key === key)), offline: offlineSupported() })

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
    }
  }

  const fix = fixing?.list[fixing.at]
  const nextFix = () => setFixing((f) => (f && f.at + 1 < f.list.length ? { ...f, at: f.at + 1 } : null))

  return (
    <>
      {selection.selecting && (
        <div
          role="toolbar"
          aria-label="Selected items"
          className="sticky bottom-[calc(var(--bar,0px)+var(--dock,0px)+1rem)] z-30 flex flex-wrap items-center gap-2 rounded-xl bg-surface-raised/95 p-3 shadow-lg ring-1 ring-border backdrop-blur"
        >
          <p role="status" className="mr-2 px-1 font-medium tabular-nums">
            {picked.length ? `${picked.length} selected` : 'Pick items'}
          </p>
          <Button variant="ghost" size="sm" onClick={selection.all}>
            Select all
          </Button>
          {picked.length > 0 && (
            <Button variant="ghost" size="sm" onClick={selection.clear}>
              Clear
            </Button>
          )}
          <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
          {actions.map((action) => {
            const { label, icon: Icon } = BUTTONS[action]
            return (
              <Button key={action} variant="secondary" size="sm" onClick={() => void act(action)}>
                <Icon /> {label}
              </Button>
            )
          })}
          <Button variant="ghost" size="sm" className="ml-auto" onClick={selection.stop}>
            <X /> Done
          </Button>
        </div>
      )}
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
