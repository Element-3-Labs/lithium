/**
 * The phone's page stack (see `PageStack`): which pages stay alive as the person moves on, and
 * whether the move slides. Pure, so it's tested on its own.
 */

/** The phone's tab pages: opening one there starts a new stack (beside a sidebar, they slide in like any page). */
export const TAB_ROOTS = ['/', '/search', '/music', '/video', '/you']

/** Pages kept alive, the shown one included: one further back loads again when reached. */
export const MOST = 4

/** On while pages slide pinned: the window has nothing to scroll then, and its 0 isn't where a page was. */
export const sliding = { on: false }

/** On while the phone's page stack shows the pages: it puts each one back where it was itself. */
export const stacking = { on: false }

export type Layer<T> = {
  /** The history entry the page was last shown at (Back to it is a step back). */
  key: string
  /** Same as the page's former key: a page stays the same page while only this stays the same. */
  page: string
  data: T
}

/** `back`: to a kept page (`under`: its place in the old stack); `up`: Back to a page above that isn't kept, in this one's place. */
export type Step = 'push' | 'back' | 'up' | null

/**
 * The stack once the app is at `next` (`type`: the router's navigation type; `up`: Back replaced
 * the page with the one above it), the slide to make, and for `back` the kept page shown again.
 */
export function stepTo<T>(stack: Layer<T>[], next: Layer<T>, type: 'PUSH' | 'POP' | 'REPLACE', path: string, up = false, tabs = true): { stack: Layer<T>[]; step: Step; under?: Layer<T> } {
  const top = stack.at(-1)
  // The same page at a new address (its filters in the query): it stays, with its state.
  if (top?.page === next.page) return { stack: [...stack.slice(0, -1), next], step: null }
  // Back to a kept page, one or more under this one.
  const kept = stack.findIndex((l) => l.key === next.key)
  if (kept >= 0 && kept < stack.length - 1) return { stack: [...stack.slice(0, kept), { ...stack[kept]!, ...next }], step: 'back', under: stack[kept] }
  if (type === 'REPLACE' && up && top) return { stack: [...stack.slice(0, -1), next], step: 'up' }
  if (type === 'PUSH' && top && !(tabs && TAB_ROOTS.includes(path))) return { stack: [...stack, next].slice(-MOST), step: 'push' }
  return { stack: [next], step: null }
}
