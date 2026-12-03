import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { useEffect } from 'react'

/** Not on TVs (the remote moves focus, which scrolls into view) nor with reduced motion. */
const wanted = () => !document.documentElement.classList.contains('tv') && !matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Smooth page scrolling for mice and trackpads (Lenis). Rows, lists and panels that scroll on
 * their own keep their native scrolling, and it pauses while a dialog locks the page. Left out on
 * TVs (the remote moves focus, which scrolls into view) and with reduced motion.
 */
export function installSmoothScroll() {
  if (!wanted()) return
  new Lenis({
    autoRaf: true,
    // A scrollable row, panel, menu or dropdown list under the pointer scrolls itself, natively.
    allowNestedScroll: true,
    // Stops while the page can't scroll (a dialog's scroll lock), starts again after.
    autoToggle: true,
    prevent: (node) => !!node.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-lenis-prevent]'),
  })
}

/**
 * Smooth scrolling inside one element that scrolls by itself, such as a dialog's list (the page's
 * smoothing leaves dialogs alone), for as long as it's there.
 */
export function useSmoothScroll(wrapper: HTMLElement | null) {
  useEffect(() => {
    if (!wrapper || !wanted()) return
    const lenis = new Lenis({ wrapper, content: wrapper, autoRaf: true })
    return () => lenis.destroy()
  }, [wrapper])
}
