import { isTv } from './tv'

const CONTROLS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]'

/** How long a page may take to show (or reshow) its first media before focus is left alone. */
const WAIT_MS = 20_000

/** Whether arrival focus applies: TV mode, or a keyboard user (`data-keys`, see `spatialNav`). */
export const keyboardOrTv = () => isTv() || document.documentElement.hasAttribute('data-keys')

/**
 * Where a page starts for keys: the first media within `[data-arrival]` when the page marks where to
 * start (the calendar: today, or the day itself when it's empty), else that list's or form's first
 * control; without a mark, the page's first media.
 */
export function arrivalTarget(main: Element): HTMLElement | null {
  // The innermost mark: a page's own (a settings page's form) beats its layout's (the whole section).
  const arrival = [...main.querySelectorAll<HTMLElement>('[data-arrival]')].find((el) => !el.querySelector('[data-arrival]'))
  return (
    arrival?.querySelector<HTMLElement>('[data-media]') ??
    (arrival && arrival.tabIndex >= 0 ? arrival : null) ??
    (arrival ? [...arrival.querySelectorAll<HTMLElement>(CONTROLS)].find((el) => el.tabIndex >= 0 && el.offsetParent !== null) : null) ??
    main.querySelector<HTMLElement>('[data-media]')
  )
}

/**
 * Focuses the first media tile (`[data-media]`) in `main` once the page shows one: the first within
 * `[data-arrival]` when the page marks where to start (or, without media there, its first control). Slow pages
 * (Discover) are waited for; when a page replaces its tiles (cached rows, then fresh ones) and focus
 * falls off, it goes back to the first one. It stops at the person's first key, click or tap, when
 * focus goes elsewhere (the page's heading or search field, the menu), or after a while. Returns a
 * cancel function (the page changed again).
 */
export function focusFirstMedia(main: HTMLElement, wait = WAIT_MS): () => void {
  let done = false
  /** What this put focus on, to tell its own focus from someone else's. */
  let placed: Element | null = null
  const start = document.activeElement
  const tryFocus = () => {
    if (done) return
    const active = document.activeElement
    // Back keeps focus after it took the person here: it's not where a page starts.
    const lost = !active || active === document.body || !!active.closest('[data-back]')
    if (!lost) {
      // Still where this put it: move up when an earlier row shows its tiles (it loaded later).
      if (active === placed) {
        const first = arrivalTarget(main)
        if (first && first !== placed) (first.focus({ preventScroll: true }), (placed = first))
        return
      }
      // The page focused something of its own (its heading, a search field), or focus moved on
      // from where it was when the page opened (the menu): leave it.
      if (main.contains(active) || active !== start) return void finish()
    }
    const first = arrivalTarget(main)
    if (!first) return
    first.focus({ preventScroll: true })
    placed = first
  }
  const observer = new MutationObserver(tryFocus)
  const timer = setTimeout(finish, wait)
  // The person takes over: their key, click or tap.
  const stop = (event: Event) => {
    if (event.isTrusted) finish()
  }
  addEventListener('keydown', stop, true)
  addEventListener('pointerdown', stop, true)
  function finish() {
    done = true
    observer.disconnect()
    clearTimeout(timer)
    removeEventListener('keydown', stop, true)
    removeEventListener('pointerdown', stop, true)
  }
  observer.observe(main, { childList: true, subtree: true })
  tryFocus()
  return finish
}
