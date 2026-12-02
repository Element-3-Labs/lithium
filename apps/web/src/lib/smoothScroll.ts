import Lenis from 'lenis'
import 'lenis/dist/lenis.css'

/**
 * Smooth page scrolling for mice and trackpads (Lenis). Rows, lists and panels that scroll on
 * their own keep their native scrolling, and it pauses while a dialog locks the page. Left out on
 * TVs (the remote moves focus, which scrolls into view) and with reduced motion.
 */
export function installSmoothScroll() {
  if (document.documentElement.classList.contains('tv') || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  new Lenis({
    autoRaf: true,
    // A scrollable row, panel, menu or dropdown list under the pointer scrolls itself, natively.
    allowNestedScroll: true,
    // Stops while the page can't scroll (a dialog's scroll lock), starts again after.
    autoToggle: true,
    prevent: (node) => !!node.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-lenis-prevent]'),
  })
}
