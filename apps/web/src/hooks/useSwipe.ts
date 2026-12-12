import { type MouseEvent, type PointerEvent, type RefObject, useRef } from 'react'

export type Direction = 'left' | 'right' | 'up' | 'down'

/** Pixels a finger travels before it counts as a swipe. */
const THRESHOLD = 60

/** The swipe a move from its start makes: along its main axis, past the threshold, else none. */
export function swipeOf(dx: number, dy: number, threshold = THRESHOLD): Direction | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return null
  // Mostly sideways or mostly up and down: a diagonal counts as neither.
  if (Math.abs(dx) > Math.abs(dy) * 1.5) return dx < 0 ? 'left' : 'right'
  if (Math.abs(dy) > Math.abs(dx) * 1.5) return dy < 0 ? 'up' : 'down'
  return null
}

/**
 * Touch swipes on an element (give it `touch-none` so the page doesn't scroll instead). A mouse
 * doesn't swipe: every gesture also has a button.
 */
export function useSwipe(on: Partial<Record<Direction, () => void>>) {
  const start = useRef<{ x: number; y: number } | null>(null)
  return {
    onPointerDown: (event: PointerEvent) => {
      // A slider (the timeline, the volume) moves its handle instead.
      const slider = (event.target as Element).closest('input')
      start.current = event.pointerType === 'mouse' || slider ? null : { x: event.clientX, y: event.clientY }
    },
    onPointerUp: (event: PointerEvent) => {
      const from = start.current
      start.current = null
      const direction = from && swipeOf(event.clientX - from.x, event.clientY - from.y)
      if (direction) on[direction]?.()
    },
    onPointerCancel: () => void (start.current = null),
  }
}

/**
 * Whether a drag let go `distance` px along, at `velocity` px/ms, over something `size` px long,
 * goes through: a flick goes the way it flicks, a slow release past a quarter of the size.
 */
export function goesThrough(distance: number, velocity: number, size: number): boolean {
  if (Math.abs(velocity) > 0.5) return Math.sign(velocity) === Math.sign(distance)
  return Math.abs(distance) > size / 4
}

/** A drag with nowhere to go gives less the further it goes (a rubber band). */
export const resist = (distance: number) => distance / (1 + Math.abs(distance) / 100)

/** Pixels a finger moves before its drag picks an axis. */
export const LOCK = 8
/** How a released drag settles: the iOS sheet curve. */
const SETTLE = 'transform 300ms cubic-bezier(0.32, 0.72, 0, 1)'

/** Moves `element` to `transform`, sliding unless motion is reduced, then calls `done`. */
export function settle(element: HTMLElement, transform: string, done?: () => void) {
  // Settled, it gives back the layer a drag gave it (`will-change`).
  const finish = () => ((element.style.transition = ''), (element.style.willChange = ''), done?.())
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || element.style.transform === transform) {
    element.style.transform = transform
    return finish()
  }
  element.style.transition = SETTLE
  element.style.transform = transform
  element.addEventListener('transitionend', finish, { once: true })
}

/**
 * A sheet that follows a finger dragging it toward `side` (down, or right for a side panel), 1:1
 * (transform only), from the element given these handlers (`touch-none`, or `touch-pan-y` for a
 * side panel that scrolls): let go past a quarter of its size or with a flick that way, it closes,
 * sliding on from where it was; else it springs back. A mouse doesn't drag.
 */
export function useDragToClose(sheet: RefObject<HTMLElement | null>, close: () => void, side: 'down' | 'right' = 'down') {
  const across = side === 'right'
  const drag = useRef<{ id: number; x: number; y: number; along?: boolean; d: number; v: number; t: number } | null>(null)
  // When a drag last ended: the click that follows it isn't a tap.
  const ended = useRef(0)
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || drag.current || (event.target as Element).closest('input')) return
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, d: 0, v: 0, t: event.timeStamp }
    },
    onPointerMove: (event: PointerEvent) => {
      const g = drag.current
      if (!g || g.id !== event.pointerId) return
      const dx = event.clientX - g.x
      const dy = event.clientY - g.y
      // Along the way it closes, and the other axis.
      const [d, other] = across ? [dx, dy] : [dy, dx]
      if (g.along === undefined) {
        if (Math.max(Math.abs(d), Math.abs(other)) < LOCK) return
        g.along = Math.abs(d) > Math.abs(other)
        if (!g.along) return void (drag.current = null)
      }
      if (event.timeStamp > g.t) g.v = 0.7 * ((d - g.d) / (event.timeStamp - g.t)) + 0.3 * g.v
      g.d = d
      g.t = event.timeStamp
      const element = sheet.current
      if (!element) return
      element.style.transition = ''
      element.style.willChange = 'transform'
      element.style.transform = `translate${across ? 'X' : 'Y'}(${d > 0 ? d : resist(d)}px)`
    },
    onPointerUp: (event: PointerEvent) => {
      const g = drag.current
      if (!g || g.id !== event.pointerId) return
      drag.current = null
      const element = sheet.current
      if (!g.along || !element) return
      ended.current = event.timeStamp
      // The finger rested before letting go: no flick.
      const v = event.timeStamp - g.t > 100 ? 0 : g.v
      if (g.d > 0 && goesThrough(g.d, v, across ? element.clientWidth : element.clientHeight)) return close()
      settle(element, '')
    },
    onPointerCancel: () => {
      drag.current = null
      if (sheet.current) settle(sheet.current, '')
    },
    onClickCapture: (event: MouseEvent) => {
      if (event.timeStamp - ended.current < 400) (event.preventDefault(), event.stopPropagation())
    },
  }
}
