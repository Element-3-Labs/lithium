import { useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigationType } from 'react-router'
import { createStore } from '@/lib/store'

/**
 * The poster that moves between a tile and its detail page during a page transition.
 * View transitions need each name on one element only, and an item can show on several
 * shelves, so one tile at most "owns" the name: the one clicked, or on the way back the
 * first one showing that item. With no owner, the detail page's poster carries it.
 */
interface Hero {
  id: string | null
  /** The tile holding the name; null means the detail page. */
  owner: string | null
}

const hero = createStore<Hero>({ id: null, owner: null })

/** True while the page shows because of the browser's back or forward buttons (not the first load). */
export function useHistoryNavigation(): boolean {
  const type = useNavigationType()
  const { key } = useLocation()
  return type === 'POP' && key !== 'default'
}

/** For a tile showing title `id` (its reference): whether it carries the name, and `claim()` to call on click. */
export function useHeroTile(id: string) {
  const me = useId()
  const popping = useHistoryNavigation()
  // Once, on mount; mutated in place (no re-render needed: this tile reads it just below).
  useState(() => {
    const current = hero.get()
    if (popping && current.id === id && current.owner === null) current.owner = me
  })
  const current = hero.use()
  return {
    named: current.id === id && current.owner === me,
    // Synchronous, so the outgoing page is captured with the name on this tile.
    claim: () => flushSync(() => hero.set({ id, owner: me })),
  }
}

/** For a detail page showing title `id` (its reference): whether its poster carries the name. */
export function useHeroDetail(id: string): boolean {
  const popping = useHistoryNavigation()
  useState(() => {
    const current = hero.get()
    if (current.id === id) current.owner = null
    // Coming back to this page from another item keeps that item's name for its tile here.
    else if (!popping) Object.assign(current, { id, owner: null })
  })
  const current = hero.use()
  return current.id === id && current.owner === null
}
