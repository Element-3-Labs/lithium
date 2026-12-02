import { isTv } from './tv'

/** How long a page may take to show its first media before focus is left alone. */
const WAIT_MS = 4000

/** Whether arrival focus applies: TV mode, or a keyboard user (`data-keys`, see `spatialNav`). */
export const keyboardOrTv = () => isTv() || document.documentElement.hasAttribute('data-keys')

/**
 * Focuses the first media tile (`[data-media]`) in `main` once the page shows one, unless focus
 * already went into the page (its heading, a search field) or the page gave up waiting. Returns a
 * cancel function (the page changed again).
 */
export function focusFirstMedia(main: HTMLElement, wait = WAIT_MS): () => void {
  let done = false
  const tryFocus = () => {
    if (done) return true
    const active = document.activeElement
    // The page focused something itself: leave it.
    if (active && active !== document.body && main.contains(active)) return finish()
    const first = main.querySelector<HTMLElement>('[data-media]')
    if (!first) return false
    first.focus({ preventScroll: true })
    return finish()
  }
  const observer = new MutationObserver(() => void tryFocus())
  const timer = setTimeout(() => finish(), wait)
  function finish() {
    done = true
    observer.disconnect()
    clearTimeout(timer)
    return true
  }
  if (!tryFocus()) observer.observe(main, { childList: true, subtree: true })
  return finish
}
