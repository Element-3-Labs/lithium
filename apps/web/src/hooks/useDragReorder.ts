import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react'

/**
 * A drag in progress: the row and where it was; `over`, the place it would take among the
 * others (its new index); `top` and `height`, where it's drawn in the list while it floats.
 */
export type Drag = { key: string; from: number; over: number; top: number; height: number }
/** The gap that opens where a dragged row would land (an `<li aria-hidden>` of the row's height). */
export const GAP_CLASS = 'flex-none rounded-lg bg-foreground/[0.06] ring-1 ring-foreground/10 ring-inset'
/** Pixels a press must move before it becomes a drag (a shorter move is still a click). */
const DRAG_START = 6
/** Near the list's top or bottom edge, a drag scrolls it. */
const EDGE = 48

/**
 * Reordering a list (`<ol>` of `li[data-row=key]`) by dragging: press and move a row (a mouse
 * anywhere on it but its other buttons, a finger on its `[data-grip]`); it floats under the
 * pointer, a gap opens where it would land, and `onDrop(key, to)` moves it. Rows glide to their
 * new places (FLIP), also after moves and removals made another way; reduced motion keeps them still.
 * `dragged` is true for the click that ends a drag, so it doesn't also activate the row.
 */
export function useDragReorder(list: RefObject<HTMLOListElement | null>, onDrop: (key: string, to: number) => void, enabled = true) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragged = useRef(false)
  const tops = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const next = new Map<string, number>()
    list.current?.querySelectorAll<HTMLElement>(':scope > li[data-row]').forEach((row) => {
      const key = row.dataset.row!
      // offsetTop: within the list, so scrolling it isn't a move.
      next.set(key, row.offsetTop)
      const was = tops.current.get(key)
      if (still || was == null || Math.abs(was - row.offsetTop) < 1 || key === drag?.key) return
      row.animate([{ transform: `translateY(${was - row.offsetTop}px)` }, { transform: 'none' }], { duration: 160, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
    })
    tops.current = next
  })

  /** The place among the other rows (not `moving`) a pointer at `y` drops into: before the first whose middle is below it. */
  const slotAt = (y: number, moving: string) => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(':scope > li[data-row]') ?? [])].filter((row) => row.dataset.row !== moving)
    const at = rows.findIndex((row) => {
      const box = row.getBoundingClientRect()
      return y < box.top + box.height / 2
    })
    return at < 0 ? rows.length : at
  }

  const startDrag = (key: string, index: number) => (event: PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    const onGrip = !!target.closest('[data-grip]')
    if (!enabled || (event.pointerType === 'mouse' ? event.button !== 0 || (!onGrip && target.closest('[data-act]:not([data-act="play"])')) : !onGrip)) return
    const startY = event.clientY
    const startScroll = list.current?.scrollTop ?? 0
    const row = event.currentTarget
    const origin = { top: row.offsetTop, height: row.offsetHeight }
    const pointer = event.pointerId
    let current: Drag | null = null
    const onMove = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointer || (!current && Math.abs(e.clientY - startY) < DRAG_START)) return
      e.preventDefault()
      const box = list.current?.getBoundingClientRect()
      if (box && e.clientY < box.top + EDGE) list.current?.scrollBy(0, -12)
      else if (box && e.clientY > box.bottom - EDGE) list.current?.scrollBy(0, 12)
      // The row follows the pointer, also while the list scrolls under it.
      const top = origin.top + e.clientY - startY + (list.current?.scrollTop ?? 0) - startScroll
      current = { key, from: index, over: slotAt(e.clientY, key), top, height: origin.height }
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
      if (e.type === 'pointerup' && current.over !== current.from) onDrop(current.key, current.over)
    }
    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onEnd)
    addEventListener('pointercancel', onEnd)
  }

  /** Where the gap goes for row `index` of `count`: before it, after it (the last row), or neither. */
  const gapAt = (key: string, index: number, count: number) => {
    if (!drag) return { before: false, after: false }
    const others = index - (drag.from < index ? 1 : 0)
    return { before: drag.key !== key && others === drag.over, after: index === count - 1 && drag.over === count - 1 }
  }

  return { drag, dragged, startDrag, gapAt }
}
