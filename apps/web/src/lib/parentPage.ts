import { pageParent } from '@lithium/core'
import { useLayoutEffect } from 'react'
import { isPhone } from './phone'
import { createStore } from './store'

/**
 * Back goes up, wherever the person came from: an album to its artist, then its library, then Home
 * (`pageParent`). A page that knows better from its data (a title) says so with `useParentPage`.
 */
const told = createStore<Record<string, string>>({})

/** Other addresses of a shown page: a title's `s-<server>-<id>` pages, the same title as its merged one. */
const aliases = new Map<string, string[]>()

/** The pages kept under the shown one (PageStack), bottom first, with their history entry's index. */
export const keptPages: { pages: { path: string; idx: number | undefined }[] } = { pages: [] }

/** The page Back goes to from `pathname`; `null` on Home. */
export function parentOf(pathname: string): string | null {
  return told.get()[pathname] ?? pageParent(pathname)
}

/** Follows `parentOf` (the Back button shows when there's somewhere to go). */
export function useParentOf(pathname: string): string | null {
  return told.use()[pathname] ?? pageParent(pathname)
}

/** The page at `pathname` goes up to `parent` (once its data says where), and is also known as `also`. */
export function useParentPage(pathname: string, parent: string | null | undefined, also: string[] = []) {
  const alsoKey = also.join(' ')
  useLayoutEffect(() => {
    if (!parent) return
    // By address: a kept page (still mounted) is told once, and is still known when it shows again.
    told.set((t) => ({ ...t, [pathname]: parent }))
    aliases.set(pathname, also)
    return () => {
      told.set(({ [pathname]: _, ...rest }) => rest)
      aliases.delete(pathname)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `also` by its contents
  }, [pathname, parent, alsoKey])
}

const historyIdx = () => (history.state as { idx?: number } | null)?.idx

/**
 * Back: to the page above. Kept under this one (PageStack), history goes back to it, so it shows as
 * it was; else the parent replaces this page's history entry. Nothing on Home.
 */
export function goBack(pathname: string, navigate: (to: string, options: { replace: true; state: { up: true }; viewTransition: boolean }) => void) {
  const to = parentOf(pathname)
  if (!to) return
  const at = historyIdx()
  const kept = [...keptPages.pages].reverse().find((p) => p.path === to || aliases.get(p.path)?.includes(to))
  const steps = kept?.idx !== undefined && at !== undefined && kept.idx < at ? kept.idx - at : 0
  if (steps) return fade(() => history.go(steps))
  navigate(to, { replace: true, state: { up: true }, viewTransition: !isPhone() })
}

/** Beside the phone's slides, a step through history cross-fades as links do (lib/nav.tsx). */
export function fade(go: () => void) {
  if (isPhone() || !document.startViewTransition) return go()
  const change = () =>
    new Promise<void>((done) => {
      // The page underneath shows once the router has handled the step back (a frame after it).
      addEventListener('popstate', () => requestAnimationFrame(() => done()), { once: true })
      setTimeout(done, 500)
      go()
    })
  // A page change right after skips this fade: nothing to report.
  document.startViewTransition(change).ready.catch(() => {})
}

/** The current history entry's index (React Router numbers them), for the pages PageStack keeps. */
export const currentIdx = historyIdx
