import { formatDuration } from '@lithium/core'
import { ArrowDown, ArrowUp, Disc3, GripVertical, ListChecks, MicVocal, Play, Trash2, X } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import { PreviewTag, QueueButtons } from '@/components/QueuePlayer'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { ServerImg } from '@/lib/image'
import { useNav } from '@/lib/nav'
import { clearUpcoming, type Entry, entryLine, entryImage, jump, move, playFrom, queue, queuePanel, remove } from '@/lib/queue'
import { isTv } from '@/lib/tv'
import { cn } from '@/lib/utils'

/** A drag in progress: the entry, where it was, the slot (0…length) it would land before, and how far it moved. */
type Drag = { key: string; from: number; over: number; dy: number }
/** Pixels a press must move before it becomes a drag (a shorter move is still a click). */
const DRAG_START = 6
/** Near the list's top or bottom edge, a drag scrolls it. */
const EDGE = 48

/** The queue in a panel on the right: play any of it, reorder (drag, buttons, Alt+↑/↓), remove, clear. */
export default function QueuePanel() {
  const open = queuePanel.use()
  const state = queue.use()
  const navigate = useNav()
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const list = useRef<HTMLOListElement>(null)
  // The click that ends a drag would play the row.
  const dragged = useRef(false)
  const [said, setSaid] = useState('')
  // What had focus when the panel opened, to give it back on close (Escape or Back).
  const opener = useRef<Element | null>(null)
  const items = state?.items ?? []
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
    move(entry.key, to)
    setSaid(`${entry.item.title} moved to ${to + 1} of ${items.length}.`)
    focusControl(entry.key, act)
  }
  const drop = (keys: string[]) => {
    const titles = items.filter((e) => keys.includes(e.key)).map((e) => e.item.title)
    remove(keys)
    setSaid(titles.length === 1 ? `${titles[0]} removed.` : `${titles.length} removed.`)
  }
  /** Removes one entry and puts focus on the next one's Remove (or the one before, at the end). */
  const dropOne = (entry: Entry, index: number) => {
    const neighbour = items[index + 1] ?? items[index - 1]
    drop([entry.key])
    if (neighbour) focusControl(neighbour.key, 'remove')
  }
  const playHere = (entry: Entry, index: number) => {
    playFrom(index)
    setSaid(index ? `Playing ${entry.item.title}; the ones before it were removed.` : `Playing ${entry.item.title}.`)
  }
  /** The slot a pointer at `y` would drop into: before the first row whose middle is below it. */
  const slotAt = (y: number, moving: string, dy: number) => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(':scope > li[data-row]') ?? [])]
    const at = rows.findIndex((row) => {
      const box = row.getBoundingClientRect()
      // The dragged row is drawn where the pointer is: measure it at its own place.
      const top = box.top - (row.dataset.row === moving ? dy : 0)
      return y < top + box.height / 2
    })
    return at < 0 ? rows.length : at
  }
  /** Press and move a row (mouse anywhere on it, touch on its grip) to drag it; the line shows where it lands. */
  const startDrag = (entry: Entry, index: number) => (event: PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    const onGrip = !!target.closest('[data-grip]')
    if (selected || (event.pointerType === 'mouse' ? event.button !== 0 || (!onGrip && target.closest('[data-act]:not([data-act="play"])')) : !onGrip)) return
    const startY = event.clientY
    const startScroll = list.current?.scrollTop ?? 0
    const pointer = event.pointerId
    let current: Drag | null = null
    const onMove = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointer || (!current && Math.abs(e.clientY - startY) < DRAG_START)) return
      e.preventDefault()
      const box = list.current?.getBoundingClientRect()
      if (box && e.clientY < box.top + EDGE) list.current?.scrollBy(0, -12)
      else if (box && e.clientY > box.bottom - EDGE) list.current?.scrollBy(0, 12)
      // The row follows the pointer, also while the list scrolls under it.
      const dy = e.clientY - startY + (list.current?.scrollTop ?? 0) - startScroll
      current = { key: entry.key, from: index, over: slotAt(e.clientY, entry.key, current?.dy ?? 0), dy }
      setDrag(current)
    }
    const onEnd = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointer) return
      removeEventListener('pointermove', onMove)
      removeEventListener('pointerup', onEnd)
      removeEventListener('pointercancel', onEnd)
      setDrag(null)
      if (!current) return
      dragged.current = true
      setTimeout(() => (dragged.current = false))
      const to = current.over > current.from ? current.over - 1 : current.over
      if (e.type === 'pointerup' && to !== current.from) {
        move(current.key, to)
        setSaid(`${entry.item.title} moved to ${to + 1} of ${items.length}.`)
      }
    }
    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onEnd)
    addEventListener('pointercancel', onEnd)
  }
  const go = (id: number | null | undefined, server: string) => () => {
    queuePanel.set(false)
    navigate(`/title/s-${server}-${id}`)
  }
  const actionsOf = (entry: Entry, index: number): MenuAction[] => [
    { label: 'Play from here', icon: Play, onSelect: () => playHere(entry, index) },
    { label: 'Play, keeping the ones before', icon: Play, onSelect: () => jump(index) },
    { label: 'Move up', icon: ArrowUp, onSelect: () => shift(entry, index, -1), group: true },
    { label: 'Move down', icon: ArrowDown, onSelect: () => shift(entry, index, 1) },
    { label: 'Remove', icon: Trash2, onSelect: () => dropOne(entry, index) },
    ...(entry.preview
      ? [{ label: 'Go to album', icon: Disc3, onSelect: () => (queuePanel.set(false), navigate(`/title/${entry.preview!.ref}`)), group: true }]
      : entry.albumId
        ? [{ label: 'Go to album', icon: Disc3, onSelect: go(entry.albumId, entry.server), group: true }]
        : []),
    ...(entry.artistId ? [{ label: 'Go to artist', icon: MicVocal, onSelect: go(entry.artistId, entry.server) }] : []),
  ]
  const onKey = (entry: Entry, index: number) => (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    event.stopPropagation()
    shift(entry, index, event.key === 'ArrowUp' ? -1 : 1)
  }
  const upcoming = state ? items.length - state.index - 1 : 0

  return (
    <Sheet open={open && !!state} onOpenChange={(value) => queuePanel.set(value)}>
      <SheetContent
        side="right"
        className="w-full gap-0 bg-surface p-0 sm:max-w-md"
        onOpenAutoFocus={() => (opener.current = document.activeElement)}
        onCloseAutoFocus={(event) => {
          // Back where it was opened from; else (opened with Q, or that control was redrawn) the bar's Queue button.
          const back = opener.current instanceof HTMLElement && opener.current !== document.body && opener.current.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-queue-button]')
          if (!back) return
          event.preventDefault()
          back.focus()
        }}
      >
        <div className="flex flex-col gap-3 border-b border-border px-5 pt-5 pb-4">
          <SheetTitle className="text-xl">Queue</SheetTitle>
          <SheetDescription>{upcoming ? `${upcoming} up next` : 'Nothing after this one.'}</SheetDescription>
          <div className="flex flex-wrap items-center gap-1">
            <QueueButtons />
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
                <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                  <ListChecks /> Select
                </Button>
                <Button variant="ghost" size="sm" disabled={!upcoming} onClick={() => (clearUpcoming(), setSaid('Up next cleared.'))}>
                  <X /> Clear up next
                </Button>
              </>
            )}
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
        <ol ref={list} className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-3" aria-label="Queue">
          {items.map((entry, index) => {
            const now = index === state?.index
            const poster = entryImage(entry, 160)
            const length = entry.item.length ?? 0
            // The drop line: above this row, or below the last one; not where the row already is.
            const lands = drag && drag.over !== drag.from && drag.over !== drag.from + 1
            const lineAbove = lands && drag.over === index
            const lineBelow = lands && drag.over === items.length && index === items.length - 1
            return (
              <li
                key={entry.key}
                data-row={entry.key}
                onPointerDown={startDrag(entry, index)}
                style={drag?.key === entry.key ? { transform: `translateY(${drag.dy}px)` } : undefined}
                className={cn(
                  'group relative flex items-center gap-2 rounded-lg py-1.5 pr-2 pl-1 select-none',
                  now && 'bg-surface-raised',
                  drag?.key === entry.key && 'z-10 cursor-grabbing opacity-70 bg-surface-raised shadow-[0_12px_32px_-8px_rgb(0_0_0/0.7)] ring-1 ring-primary/50',
                  index < (state?.index ?? 0) && 'opacity-60',
                )}
              >
                {lineAbove && <span aria-hidden className="pointer-events-none absolute inset-x-2 -top-[3px] h-1 rounded-full bg-primary" />}
                {lineBelow && <span aria-hidden className="pointer-events-none absolute inset-x-2 -bottom-[3px] h-1 rounded-full bg-primary" />}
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
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md p-1.5 pr-3 text-left outline-none hover:bg-foreground/10 focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                  >
                    <span className="size-12 flex-none overflow-hidden rounded-md bg-surface-raised">
                      {poster && <ServerImg server={entry.server} src={poster} alt="" className="size-full object-cover" />}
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
            )
          })}
        </ol>
      </SheetContent>
    </Sheet>
  )
}
