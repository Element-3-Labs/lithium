import { pageParent } from '@lithium/core'
import { type Href, router } from 'expo-router'
import { useEffect } from 'react'
import { createStore } from './store'

/**
 * Back goes up, wherever the person came from: an album to its artist, then its library, then Home
 * (`pageParent`; web lib/parentPage.ts). A title page knows better from its data: `useParentPage`.
 */
const told = createStore<Record<string, string>>({})

/** The page Back goes to from `pathname`; `null` on Home. */
export const parentOf = (pathname: string) => told.get()[pathname] ?? pageParent(pathname)

/** Follows `parentOf` (the Back button shows when there's somewhere to go). */
export const useParentOf = (pathname: string) => told.use()[pathname] ?? pageParent(pathname)

/** The page at `pathname` goes up to `parent`, once its data says where. */
export function useParentPage(pathname: string, parent: string | null | undefined) {
  useEffect(() => {
    if (!parent) return
    told.set((t) => ({ ...t, [pathname]: parent }))
    return () => told.set(({ [pathname]: _, ...rest }) => rest)
  }, [pathname, parent])
}

/** To the page above: back down the stack when it's there (it shows as it was), else in place of this one. */
export function goUp(pathname: string): boolean {
  const to = parentOf(pathname)
  if (!to) return false
  router.dismissTo(to as Href)
  return true
}
