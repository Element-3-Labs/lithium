import { type RefObject, useEffect, useRef } from 'react'
import { type Direction, swipeOf } from './useSwipe'

/**
 * A trackpad's gestures, as wheel events: two fingers sliding (a swipe) and a pinch (ctrl + wheel in
 * Chrome and WebView2, `gesture*` events in Safari and the Mac app). Wheel events have no start or
 * end: a gesture starts after a pause, so the momentum of one already going isn't a new one.
 */
let lastWheel = -Infinity
let previousWheel = -Infinity
if (typeof window !== 'undefined')
  addEventListener(
    'wheel',
    (event) => {
      previousWheel = lastWheel
      lastWheel = event.timeStamp
    },
    { capture: true, passive: true },
  )

/** How long the wheel is still before a new gesture can start. */
const PAUSE = 150

/** Whether `event` starts a new gesture (the wheel was still before it). */
export const startsGesture = (event: WheelEvent) => event.timeStamp - previousWheel > PAUSE

/** Whether something between `target` and `root` can still scroll the way fingers moving `direction` scroll it. */
export function scrollsFirst(target: EventTarget | null, root: Element | null, direction: Direction): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== root?.parentElement; el = el.parentElement) {
    const style = getComputedStyle(el)
    if (direction === 'left' || direction === 'right') {
      if (el.scrollWidth <= el.clientWidth || !/auto|scroll/.test(style.overflowX)) continue
      if (direction === 'right' ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true
    } else {
      if (el.scrollHeight <= el.clientHeight || !/auto|scroll/.test(style.overflowY)) continue
      if (direction === 'down' ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true
    }
  }
  return false
}

/** Fingers moving across `ref` (natural scrolling: the fingers go the way the content goes). */
const SWIPE = 50

/**
 * Two-finger swipes on `ref` while `active`: once per gesture, the way the fingers went, when
 * `on` has that way and nothing under the fingers scrolls that way first. Other ways scroll as usual.
 */
export function useTrackpadSwipe(ref: RefObject<HTMLElement | null>, on: Partial<Record<Direction, () => void>>, active = true) {
  const latest = useRef(on)
  latest.current = on
  useEffect(() => {
    if (!active) return
    let gesture: { x: number; y: number; done: boolean } | null = null
    // On the window, the element looked up at each event: a dialog's content comes a render after it opens.
    const listener = (event: WheelEvent) => {
      const el = ref.current
      if (event.ctrlKey || !el || !(event.target instanceof Node) || !el.contains(event.target)) return
      if (startsGesture(event)) gesture = { x: 0, y: 0, done: false }
      if (!gesture) return
      // Its momentum after it's done goes nowhere (not on to the page).
      if (gesture.done) return event.preventDefault()
      gesture.x -= event.deltaX
      gesture.y -= event.deltaY
      const direction = swipeOf(gesture.x, gesture.y, SWIPE)
      if (!direction) return
      const action = latest.current[direction]
      if (!action || scrollsFirst(event.target, el, direction)) return void (gesture = null)
      event.preventDefault()
      gesture.done = true
      action()
    }
    addEventListener('wheel', listener, { passive: false })
    return () => removeEventListener('wheel', listener)
  }, [ref, active])
}

/** How far a pinch goes (ctrl + wheel's deltaY) before it counts once; a long pinch counts again. */
const PINCH = 40

/**
 * A pinch on `ref` while `active`: `onPinch('out')` spreading the fingers, `'in'` closing them,
 * each time it goes far enough. The browser's own zoom is kept from happening there.
 */
export function usePinch(ref: RefObject<HTMLElement | null>, onPinch: (way: 'in' | 'out') => void, active = true) {
  const latest = useRef(onPinch)
  latest.current = onPinch
  useEffect(() => {
    const el = ref.current
    if (!el || !active) return
    let sum = 0
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      if (startsGesture(event)) sum = 0
      sum += event.deltaY
      if (Math.abs(sum) < PINCH) return
      latest.current(sum < 0 ? 'out' : 'in')
      sum = 0
    }
    // Safari and the Mac app: `scale` is from the start of the pinch.
    let from = 1
    const start = (event: Event) => {
      event.preventDefault()
      from = 1
    }
    const change = (event: Event) => {
      event.preventDefault()
      const scale = (event as Event & { scale: number }).scale
      if (Math.abs(Math.log(scale / from)) < 0.2) return
      latest.current(scale > from ? 'out' : 'in')
      from = scale
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('gesturestart', start)
    el.addEventListener('gesturechange', change)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('gesturestart', start)
      el.removeEventListener('gesturechange', change)
    }
  }, [ref, active])
}
