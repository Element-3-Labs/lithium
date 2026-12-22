import { createContext } from 'react'
import { createStore } from './store'

/**
 * Where the focus is in the sidebar, for holding Down there (web `sidebarJump`): `above` the playlists
 * (holding Down goes to the first one), in them or `below` them (to the profile menu), or on the `profile` menu.
 */
export type SidebarPart = 'above' | 'playlists' | 'below' | 'profile'

/** The sidebar part a `Focusable` sits in (none outside the sidebar). */
export const SidebarPartContext = createContext<SidebarPart | null>(null)

/** The focused sidebar item's part and the item (`at`), null when the focus is elsewhere. */
export const sidebarFocus = createStore<{ part: SidebarPart; at: object } | null>(null)

/** A sidebar item took the focus. */
export const focusedIn = (part: SidebarPart, at: object) => sidebarFocus.set({ part, at })

/** `at` lost the focus: only it clears the part (the next item may have taken it already). */
export const blurred = (at: object) => sidebarFocus.set((now) => (now?.at === at ? null : now))
