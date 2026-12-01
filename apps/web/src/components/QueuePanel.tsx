import { formatDuration } from '@lithium/core'
import { ArrowDown, ArrowUp, Disc3, GripVertical, ListChecks, MicVocal, Play, Trash2, X } from 'lucide-react'
import { type DragEvent, type KeyboardEvent, useRef, useState } from 'react'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import { PreviewTag, QueueButtons } from '@/components/QueuePlayer'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { ServerImg } from '@/lib/image'
import { useNav } from '@/lib/nav'
import { clearUpcoming, type Entry, entryLine, entryImage, jump, move, playFrom, queue, queuePanel, remove } from '@/lib/queue'
import { cn } from '@/lib/utils'

/** Focuses the row of `key` once it's drawn at its new place. */
const focusRow = (key: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-queue-key="${CSS.escape(key)}"]`)?.focus())

/** The queue in a panel on the right: play any of it, reorder (drag, buttons, Alt+↑/↓), remove, clear. */
export default function QueuePanel() {
  const open = queuePanel.use()
  const state = queue.use()
  const navigate = useNav()
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  // What had focus when the panel opened, to give it back on close (Escape or Back).
  const opener = useRef<Element | null>(null)
  const items = state?.items ?? []

  const shift = (entry: Entry, index: number, by: number) => {
    const to = index + by
    if (to < 0 || to >= items.length) return
    move(entry.key, to)
    setSaid(`${entry.item.title} moved to ${to + 1} of ${items.length}.`)
    focusRow(entry.key)
  }
  const drop = (keys: string[]) => {
    const titles = items.filter((e) => keys.includes(e.key)).map((e) => e.item.title)
    remove(keys)
    setSaid(titles.length === 1 ? `${titles[0]} removed.` : `${titles.length} removed.`)
  }
  const go = (id: number | null | undefined, server: string) => () => {
    queuePanel.set(false)
    navigate(`/title/s-${server}-${id}`)
  }
  const actionsOf = (entry: Entry, index: number): MenuAction[] => [
    { label: 'Play', icon: Play, onSelect: () => jump(index) },
    { label: 'Move up', icon: ArrowUp, onSelect: () => shift(entry, index, -1), group: true },
    { label: 'Move down', icon: ArrowDown, onSelect: () => shift(entry, index, 1) },
    { label: 'Remove', icon: Trash2, onSelect: () => drop([entry.key]) },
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
  const onDrop = (index: number) => (event: DragEvent) => {
    event.preventDefault()
    if (dragging) move(dragging, index)
    setDragging(null)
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
        <ol className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-3" aria-label="Queue">
          {items.map((entry, index) => {
            const now = index === state?.index
            const poster = entryImage(entry, 160)
            const length = entry.item.length ?? 0
            return (
              <li
                key={entry.key}
                draggable={!selected}
                onDragStart={(event) => {
                  setDragging(entry.key)
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(event) => dragging && event.preventDefault()}
                onDrop={onDrop(index)}
                onDragEnd={() => setDragging(null)}
                className={cn('group flex items-center gap-2 rounded-lg py-1.5 pr-2 pl-1', now && 'bg-surface-raised', dragging === entry.key && 'opacity-50', index < (state?.index ?? 0) && 'opacity-60')}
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
                    className="ml-3 size-4 flex-none accent-[var(--primary)]"
                  />
                ) : (
                  <GripVertical className="ml-1 size-4 flex-none cursor-grab text-muted-foreground" aria-hidden />
                )}
                <button
                  type="button"
                  aria-label={`Play ${entry.item.title} and remove the ones before it`}
                  onClick={() => (playFrom(index), setSaid(index ? `Playing ${entry.item.title}; the ones before it were removed.` : `Playing ${entry.item.title}.`))}
                  className="size-12 flex-none overflow-hidden rounded-md bg-surface-raised outline-none focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                >
                  {poster && <ServerImg server={entry.server} src={poster} alt="" className="size-full object-cover" />}
                </button>
                <ItemContextMenu actions={actionsOf(entry, index)}>
                  <button
                    type="button"
                    data-queue-key={entry.key}
                    aria-current={now || undefined}
                    aria-label={`${now ? 'Playing: ' : 'Play '}${entry.item.title}${entryLine(entry) ? `, ${entryLine(entry)}` : ''}`}
                    onClick={() => jump(index)}
                    onKeyDown={onKey(entry, index)}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2.5 text-left outline-none hover:bg-surface-raised focus-visible:outline-3 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)]"
                  >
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
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Move ${entry.item.title} up`} disabled={index === 0} onClick={() => shift(entry, index, -1)}>
                  <ArrowUp className="size-4" />
                </Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Move ${entry.item.title} down`} disabled={index === items.length - 1} onClick={() => shift(entry, index, 1)}>
                  <ArrowDown className="size-4" />
                </Button>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Remove ${entry.item.title}`} onClick={() => drop([entry.key])}>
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
