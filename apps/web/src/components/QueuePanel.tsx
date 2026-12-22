import { useSmoothScroll } from '@/lib/smoothScroll'
import { useTrackpadSwipe } from '@/hooks/useTrackpad'
import { formatDuration } from '@lithium/core'
import { LIGHT_ROW, useProgressive } from '@/hooks/useProgressive'
import { ArrowDown, ArrowUp, Disc3, GripVertical, Info, ListChecks, ListMusic, MicVocal, Play, Trash2, X } from 'lucide-react'
import { showMediaInfo } from '@/components/MediaInfoDialog'
import { Fragment, type KeyboardEvent, useRef, useState } from 'react'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import { PreviewTag, QueueButtons } from '@/components/QueuePlayer'
import { Button } from '@/components/ui/button'
import { CrossfadeButton } from '@/components/settings/DeviceControls'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { GAP_CLASS, useDragReorder } from '@/hooks/useDragReorder'
import { useDragToClose } from '@/hooks/useSwipe'
import { ServerImg } from '@/lib/image'
import { useNav } from '@/lib/nav'
import { askPlaylist } from '@/lib/playlists'
import { clearUpcoming, type Entry, entryLine, entryPoster, jump, move, playFrom, queue, queueHeadings, queuePanel, remove } from '@/lib/queue'
import { type AppCommand, refOf } from '@/lib/agentControl'
import { command, controlling, tell, useControlled, useRemoteQueue } from '@/lib/remote'
import { isTv } from '@/lib/tv'
import { cn } from '@/lib/utils'

/**
 * The queue in a panel: play any of it, reorder (drag, buttons, Alt+↑/↓), remove, clear. While
 * another app is controlled, it is that app's queue, and every change is sent to it.
 */
export default function QueuePanel() {
  const open = queuePanel.use()
  const local = queue.use()
  const held = controlling.use()
  const app = useControlled()
  const remote = useRemoteQueue(app)
  const state = held ? remote : local
  const send = (body: AppCommand) => app && tell(command(app.id, body))
  const edit = held
    ? {
        move: (key: string, to: number) => {
          const from = items.findIndex((e) => e.key === key)
          if (from >= 0) send({ type: 'queue', action: 'move', index: from, to, refs: [refOf(items[from]!)] })
        },
        remove: (keys: string[]) => send({ type: 'queue', action: 'remove', refs: items.filter((e) => keys.includes(e.key)).map(refOf) }),
        // The other app has no "drop the ones before": both play it, keeping them.
        playFrom: (index: number) => send({ type: 'player', command: 'jump', index }),
        jump: (index: number) => send({ type: 'player', command: 'jump', index }),
        clear: () => send({ type: 'queue', action: 'clear' }),
      }
    : { move, remove, playFrom, jump, clear: clearUpcoming }
  const navigate = useNav()
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const list = useRef<HTMLOListElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const dragToClose = useDragToClose(sheet, () => queuePanel.set(false))
  // Two fingers down on a trackpad close it too, once its list is at its top.
  useTrackpadSwipe(sheet, { down: () => queuePanel.set(false) }, open)
  const [said, setSaid] = useState('')
  // What had focus when the panel opened, to give it back on close (Escape or Back).
  const opener = useRef<Element | null>(null)
  const items = state?.items ?? []
  const playing = items[state?.index ?? 0]
  // A long queue builds its rows as they scroll near, from the top to past the playing one.
  const { shown, sentinel } = useProgressive(items.length, { minimum: (state?.index ?? 0) + 50, root: list })
  // The list mounts with the dialog, after it opens: followed as an element, not a ref read once.
  const [listElement, setListElement] = useState<HTMLOListElement | null>(null)
  useSmoothScroll(listElement)
  const { drag, dragged, startDrag, gapAt } = useDragReorder(
    list,
    (key, to) => {
      edit.move(key, to)
      setSaid(`${items.find((e) => e.key === key)?.item.title} moved to ${to + 1} of ${items.length}.`)
    },
    !selected,
  )
  // Up/down buttons are for remotes; a mouse drags, a keyboard has Alt+↑/↓, and the menu has both.
  const tv = isTv()

  /** Focuses a row's control (`play`, `up`, `down`, `remove`) once drawn; a disabled one gives way to another. */
  const focusControl = (key: string, act: string) =>
    requestAnimationFrame(() => {
      const row = list.current?.querySelector(`[data-row="${CSS.escape(key)}"]`)
      ;(row?.querySelector<HTMLElement>(`[data-act="${act}"]:not(:disabled)`) ?? row?.querySelector<HTMLElement>('[data-act]:not(:disabled)'))?.focus()
    })
  const shift = (entry: Entry, index: number, by: number, act = 'play') => {
    const to = index + by
    if (to < 0 || to >= items.length) return
    edit.move(entry.key, to)
    setSaid(`${entry.item.title} moved to ${to + 1} of ${items.length}.`)
    focusControl(entry.key, act)
  }
  const drop = (keys: string[]) => {
    const titles = items.filter((e) => keys.includes(e.key)).map((e) => e.item.title)
    edit.remove(keys)
    setSaid(titles.length === 1 ? `${titles[0]} removed.` : `${titles.length} removed.`)
  }
  /** Removes one entry and puts focus on the next one's Remove (or the one before, at the end). */
  const dropOne = (entry: Entry, index: number) => {
    const neighbour = items[index + 1] ?? items[index - 1]
    drop([entry.key])
    if (neighbour) focusControl(neighbour.key, 'remove')
  }
  const playHere = (entry: Entry, index: number) => {
    edit.playFrom(index)
    setSaid(index ? `Playing ${entry.item.title}; the ones before it were removed.` : `Playing ${entry.item.title}.`)
  }
  const go = (id: number | null | undefined, server: string) => () => {
    queuePanel.set(false)
    navigate(`/title/s-${server}-${id}`)
  }
  const actionsOf = (entry: Entry, index: number): MenuAction[] => [
    { label: 'Play from here', icon: Play, onSelect: () => playHere(entry, index) },
    ...(held ? [] : [{ label: 'Play, keeping the ones before', icon: Play, onSelect: () => edit.jump(index) }]),
    { label: 'Move up', icon: ArrowUp, onSelect: () => shift(entry, index, -1), group: true },
    { label: 'Move down', icon: ArrowDown, onSelect: () => shift(entry, index, 1) },
    { label: 'Remove', icon: Trash2, onSelect: () => dropOne(entry, index) },
    ...(entry.preview
      ? [{ label: 'Go to album', icon: Disc3, onSelect: () => (queuePanel.set(false), navigate(`/title/${entry.preview!.ref}`)), group: true }]
      : entry.albumId
        ? [{ label: 'Go to album', icon: Disc3, onSelect: go(entry.albumId, entry.server), group: true }]
        : []),
    ...(entry.artistId ? [{ label: 'Go to artist', icon: MicVocal, onSelect: go(entry.artistId, entry.server) }] : []),
    // A preview from the catalog has no file of its own.
    ...(entry.preview ? [] : [{ label: 'Media info', icon: Info, onSelect: () => showMediaInfo(entry.server, entry.item.id), group: true }]),
  ]
  const onKey = (entry: Entry, index: number) => (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    event.stopPropagation()
    shift(entry, index, event.key === 'ArrowUp' ? -1 : 1)
  }
  const upcoming = state ? items.length - state.index - 1 : 0
  // Headings above the person's additions and above what the queue goes on with by itself.
  const headings = queueHeadings(state)
  /** The queue into a playlist: one server's media per playlist, the playing one's (previews can't go). */
  function save() {
    const server = items[state?.index ?? 0]?.server
    const kept = items.filter((e) => !e.preview && e.server === server)
    const left = items.length - kept.length
    if (!server || !kept.length) return
    queuePanel.set(false)
    askPlaylist({
      server,
      items: kept.map((e) => ({ id: e.item.id, kind: e.item.kind, title: e.item.title })),
      note: left ? `${left} ${left === 1 ? 'item stays' : 'items stay'} out: a playlist holds one server’s media, and previews can’t go in.` : undefined,
    })
  }

  return (
    <Dialog open={open && !!state} onOpenChange={(value) => queuePanel.set(value)}>
      <DialogContent
        showCloseButton={false}
        ref={sheet}
        // A phone: centered, 4rem clear of its top and bottom, rising from the bottom. Wider screens: along the
        // right edge, full height, as the video player's Settings but wider (36rem), sliding in from the right.
        className="flex h-[calc(100dvh-8rem)] max-h-[64rem] flex-col gap-0 overflow-hidden rounded-xl bg-surface p-0 [--sheet-from:translateY(100dvh)] data-[state=closed]:animate-[sheet-out_250ms_cubic-bezier(0.4,0,1,1)] data-[state=open]:animate-[sheet-in_400ms_cubic-bezier(0.32,0.72,0,1)] sm:top-0 sm:right-0 sm:left-auto sm:h-dvh sm:max-h-none sm:max-w-xl sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:border-y-0 sm:border-r-0 sm:[--sheet-from:translateX(100%)] floating:sm:top-3 floating:sm:right-3 floating:sm:h-[calc(100dvh-1.5rem)] floating:sm:rounded-xl floating:sm:border"
        onOpenAutoFocus={() => (opener.current = document.activeElement)}
        onCloseAutoFocus={(event) => {
          // Back where it was opened from; else (opened with Q, or that control was redrawn) the bar's Queue button.
          const back = opener.current instanceof HTMLElement && opener.current !== document.body && opener.current.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-queue-button]')
          if (!back) return
          event.preventDefault()
          back.focus()
        }}
      >
        {/* Its head drags it down to close (touch). */}
        <div {...dragToClose} className="flex touch-none flex-col gap-3 border-b border-border px-5 pt-5 pb-4 pointer-coarse:pt-2">
          <div aria-hidden className="mx-auto hidden h-1 w-10 rounded-full bg-muted-foreground/40 pointer-coarse:block" />
          <DialogTitle className="text-xl">{held ? `Queue on ${held.device}` : 'Queue'}</DialogTitle>
          <DialogDescription>{upcoming ? `${upcoming} up next` : 'Nothing after this one.'}</DialogDescription>
          <div className="flex flex-wrap items-center gap-1">
            <QueueButtons />
            <CrossfadeButton video={!!playing && playing.item.kind !== 'track' && playing.item.kind !== 'station'} />
            <span className="flex-1" />
            {selected ? (
              <>
                <Button variant="secondary" size="sm" disabled={!selected.size} onClick={() => (drop([...selected]), setSelected(null))}>
                  <Trash2 /> Remove {selected.size || ''}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
                  Done
                </Button>
              </>
            ) : (
              <>
                {!held && (
                  <Button variant="ghost" size="sm" onClick={save}>
                    <ListMusic /> Save
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                  <ListChecks /> Select
                </Button>
                <Button variant="ghost" size="sm" disabled={!upcoming} onClick={() => (edit.clear(), setSaid('Up next cleared.'))}>
                  <X /> Clear up next
                </Button>
              </>
            )}
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
        <ol
          ref={(element) => {
            list.current = element
            setListElement(element)
          }}
          className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-3" aria-label="Queue">
          {items.slice(0, shown).map((entry, index) => {
            const now = index === state?.index
            const poster = entryPoster(entry)
            const length = entry.item.length ?? 0
            const floating = drag?.key === entry.key
            // Where the dragged row would land: a gap of its height, before this row or after the last.
            const at = gapAt(entry.key, index, items.length)
            const gap = drag && <li aria-hidden className={GAP_CLASS} style={{ height: drag.height }} />
            return (
              <Fragment key={entry.key}>
              {headings.has(index) && (
                <li role="none" className="px-3 pt-3 pb-1 first:pt-0">
                  <h3 className="text-sm font-medium text-muted-foreground">{headings.get(index)}</h3>
                </li>
              )}
              {at.before && gap}
              <li
                data-row={entry.key}
                onPointerDown={startDrag(entry.key, index)}
                style={floating ? { top: drag.top, height: drag.height } : undefined}
                className={cn(
                  // Hovered, a row looks like the playing one: the whole row lights, not just its middle.
                  'group relative flex items-center gap-2 rounded-lg py-1.5 pr-2 pl-1 transition-colors select-none hover:bg-surface-raised',
                  now && 'bg-surface-raised',
                  !floating && LIGHT_ROW,
                  floating && 'absolute inset-x-3 z-10 cursor-grabbing bg-surface-raised opacity-80 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)] ring-1 ring-primary/50',
                  index < (state?.index ?? 0) && 'opacity-60',
                )}
              >
                {selected ? (
                  <input
                    type="checkbox"
                    aria-label={`Select ${entry.item.title}`}
                    checked={selected.has(entry.key)}
                    onChange={(event) => {
                      const next = new Set(selected)
                      if (event.target.checked) next.add(entry.key)
                      else next.delete(entry.key)
                      setSelected(next)
                    }}
                    className="ml-3 size-4 flex-none cursor-pointer accent-[var(--primary)]"
                  />
                ) : (
                  <span data-grip aria-hidden className="grid h-12 w-6 flex-none cursor-grab touch-none place-items-center text-muted-foreground active:cursor-grabbing">
                    <GripVertical className="size-4" />
                  </span>
                )}
                <ItemContextMenu actions={actionsOf(entry, index)}>
                  <button
                    type="button"
                    data-act="play"
                    data-queue-key={entry.key}
                    aria-current={now || undefined}
                    aria-label={`${now ? 'Playing: ' : 'Play from here: '}${entry.item.title}${entryLine(entry) ? `, ${entryLine(entry)}` : ''}`}
                    onClick={() => !dragged.current && playHere(entry, index)}
                    onKeyDown={onKey(entry, index)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md p-1.5 pr-3 text-left outline-none focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                  >
                    <span className="size-12 flex-none overflow-hidden rounded-md bg-surface-raised">
                      {poster && <ServerImg server={entry.server} src={poster} width={48} alt="" className="size-full object-cover" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={cn('truncate font-medium', now && 'text-primary')}>{entry.item.title}</span>
                        {entry.preview && <PreviewTag />}
                      </span>
                      {entryLine(entry) && <span className="block truncate text-sm text-muted-foreground">{entryLine(entry)}</span>}
                    </span>
                    {length >= 1 && <span className="flex-none text-sm text-muted-foreground tabular-nums">{formatDuration(length)}</span>}
                  </button>
                </ItemContextMenu>
                {tv && (
                  <>
                <Button variant="ghost" size="icon" className="size-8" data-act="up" aria-label={`Move ${entry.item.title} up`} disabled={index === 0} onClick={() => shift(entry, index, -1, 'up')}>
                  <ArrowUp className="size-4" />
                </Button>
                <Button variant="ghost" size="icon" className="size-8" data-act="down" aria-label={`Move ${entry.item.title} down`} disabled={index === items.length - 1} onClick={() => shift(entry, index, 1, 'down')}>
                  <ArrowDown className="size-4" />
                </Button>
                  </>
                )}
                <Button variant="ghost" size="icon" className="size-8" data-act="remove" aria-label={`Remove ${entry.item.title}`} onClick={() => dropOne(entry, index)}>
                  <X className="size-4" />
                </Button>
              </li>
              {at.after && gap}
              </Fragment>
            )
          })}
          {shown < items.length && <li ref={sentinel} aria-hidden className="h-px flex-none" />}
        </ol>
      </DialogContent>
    </Dialog>
  )
}
