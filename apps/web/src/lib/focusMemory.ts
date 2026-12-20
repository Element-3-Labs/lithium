import { focusFirstMedia } from './focusFirstMedia'
import { entryKey, sessionMap } from './sessionMap'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** How long Back waits for the remembered element to show (the page loads its content after it shows). */
const WAIT_MS = 5000

/** Which element of a page had focus: a link by its address (and which of the links there), else its place among the controls. */
export type Spot = { href: string; nth: number } | { nth: number }

const isSpot = (v: unknown): v is Spot => {
  const s = v as Partial<{ href: unknown; nth: unknown }> | null
  return typeof s === 'object' && s !== null && Number.isInteger(s.nth) && (s.href === undefined || typeof s.href === 'string')
}

/** Focus per history entry, kept across a reload of the tab. */
const spots = sessionMap('lithium.focus', isSpot)

const controls = (main: Element) => [...main.querySelectorAll<HTMLElement>(FOCUSABLE)]

/** Where `el` sits in `main`, to find it again once the page is drawn anew. */
export function spotOf(main: Element, el: HTMLElement): Spot {
  const href = el.getAttribute('href')
  if (el.tagName === 'A' && href) return { href, nth: [...main.querySelectorAll(`a[href="${CSS.escape(href)}"]`)].indexOf(el) }
  return { nth: controls(main).indexOf(el) }
}

/** The element at `spot` in `main`, once it's there. */
export function findSpot(main: Element, spot: Spot): HTMLElement | null {
  const list = 'href' in spot ? [...main.querySelectorAll<HTMLElement>(`a[href="${CSS.escape(spot.href)}"]`)] : controls(main)
  return list[spot.nth] ?? null
}

/** Notes what gets focus in `main` while history entry `key` shows. Returns the cleanup. */
export function noteFocus(main: HTMLElement, key: string): () => void {
  const note = (event: FocusEvent) => {
    if (event.target instanceof HTMLElement && main.contains(event.target) && !event.target.closest('[data-back]')) spots.set(entryKey(key), spotOf(main, event.target))
  }
  main.addEventListener('focusin', note)
  return () => main.removeEventListener('focusin', note)
}

/**
 * Back or Forward to entry `key`: focus goes back where it was once that element shows (and again if
 * the page redraws it), else the page starts on its first media. Stops at the person's own key, click
 * or tap. Returns a cancel function.
 */
export function restoreFocus(main: HTMLElement, key: string): () => void {
  const spot = spots.get(entryKey(key))
  if (!spot) return focusFirstMedia(main)
  let placed: HTMLElement | null = null
  const tryFocus = () => {
    if (placed?.isConnected && document.activeElement === placed) return
    // Focus moved on from what this placed (not just dropped with a redraw): leave it.
    if (placed && document.activeElement && document.activeElement !== document.body) return finish()
    const el = findSpot(main, spot)
    if (!el) return
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    placed = el
  }
  const observer = new MutationObserver(tryFocus)
  let cancelFirst: (() => void) | null = null
  const timer = setTimeout(() => {
    finish()
    if (!placed) cancelFirst = focusFirstMedia(main)
  }, WAIT_MS)
  const stop = (event: Event) => event.isTrusted && finish()
  addEventListener('keydown', stop, true)
  addEventListener('pointerdown', stop, true)
  function finish() {
    observer.disconnect()
    clearTimeout(timer)
    removeEventListener('keydown', stop, true)
    removeEventListener('pointerdown', stop, true)
  }
  observer.observe(main, { childList: true, subtree: true })
  tryFocus()
  return () => {
    finish()
    cancelFirst?.()
  }
}
