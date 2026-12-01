import { type KeyboardEvent, type MouseEvent, type PointerEvent, useRef } from 'react'

/** How long a press must last to open an item's menu (a TV remote's OK held, a finger, Enter or Space). */
export const LONG_PRESS = 500
/** A finger that moves this far is scrolling, not pressing. */
const SLOP = 10

/**
 * The timing of one press: `start` when it begins, `end` when it's released. It fires `onLong` once
 * the press lasted `delay`; `end` then says whether it was a short press (the item's own action
 * runs) or a long one (it doesn't). `cancel` drops it (the finger scrolled).
 */
export function createLongPress(onLong: () => void, delay = LONG_PRESS) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let state: 'idle' | 'pressing' | 'long' = 'idle'
  return {
    start() {
      if (state === 'pressing') return
      state = 'pressing'
      timer = setTimeout(() => {
        state = 'long'
        onLong()
      }, delay)
    },
    end(): 'short' | 'long' | 'none' {
      clearTimeout(timer)
      const was = state
      state = 'idle'
      return was === 'pressing' ? 'short' : was === 'long' ? 'long' : 'none'
    },
    cancel() {
      clearTimeout(timer)
      state = 'idle'
    },
  }
}

/** Opens the menu of `element` the way a right-click would, at a point or anchored under it. */
function openMenu(element: HTMLElement, at?: { x: number; y: number }) {
  const box = element.getBoundingClientRect()
  const point = at ?? { x: box.left + Math.min(24, box.width / 2), y: box.bottom - Math.min(8, box.height / 2) }
  element.dispatchEvent(new globalThis.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: point.x, clientY: point.y }))
}

const typing = (target: EventTarget) => target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable]')
/** Space presses buttons; on links and tiles it keeps scrolling the page. */
const pressable = (element: HTMLElement) => element.tagName === 'BUTTON' || element.getAttribute('role') === 'button'

/**
 * Handlers (spread on a context-menu trigger) that open its menu by holding: a finger (touch or pen),
 * or Enter or Space (a TV remote's OK). A short press keeps the element's own action, run on
 * release; auto-repeat is ignored. The ContextMenu key and Shift+F10 open it anchored to the element.
 */
export function longPressHandlers() {
  let at: { x: number; y: number } | undefined
  let target: HTMLElement | null = null
  let swallowClick = false
  let keyboardMenu = 0
  const press = createLongPress(() => {
    if (!target) return
    // A finger lifted after a long press clicks; a key released doesn't (its press was prevented).
    swallowClick = !!at
    openMenu(target, at)
  })
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.pointerType === 'mouse') return
      target = event.currentTarget
      at = { x: event.clientX, y: event.clientY }
      press.start()
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (at && (Math.abs(event.clientX - at.x) > SLOP || Math.abs(event.clientY - at.y) > SLOP)) press.cancel()
    },
    onPointerUp: () => void press.end(),
    onPointerCancel: () => press.cancel(),
    // The click that ends a long press would open the item too.
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!swallowClick) return
      swallowClick = false
      event.preventDefault()
      event.stopPropagation()
    },
    onContextMenuCapture(event: MouseEvent<HTMLElement>) {
      // The browser's own menu event after the menu key: ours, anchored, is already open.
      if (event.isTrusted && Date.now() - keyboardMenu < 600) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (typing(event.target)) return
      const element = event.currentTarget
      if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
        event.preventDefault()
        keyboardMenu = Date.now()
        return openMenu(element)
      }
      if (event.key !== 'Enter' && !(event.key === ' ' && pressable(element))) return
      event.preventDefault()
      if (event.repeat) return
      target = element
      at = undefined
      press.start()
    },
    onKeyUp(event: KeyboardEvent<HTMLElement>) {
      if (event.key !== 'Enter' && event.key !== ' ') return
      const result = press.end()
      if (result === 'none') return
      event.preventDefault()
      if (result === 'short') event.currentTarget.click()
    },
  }
}

/** [`longPressHandlers`], kept for the element's lifetime so a press survives re-renders. */
export function useLongPress() {
  const handlers = useRef<ReturnType<typeof longPressHandlers>>(undefined)
  return (handlers.current ??= longPressHandlers())
}
