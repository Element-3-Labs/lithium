import { type PointerEvent, useRef } from 'react'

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
