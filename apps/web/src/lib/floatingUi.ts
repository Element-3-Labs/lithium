import { createStore } from './store'
import { isTv } from './tv'

const KEY = 'lithium-floating-ui'
function read(): boolean {
  try {
    // On unless this device turned it off.
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

/** This device's choice: the sidebar and the player bars float, inset with rounded corners (on by default). */
export const floatingUi = createStore(read())
export function setFloatingUi(on: boolean) {
  floatingUi.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

/** Keeps `html.floating` (the `floating:` variant) in step with the choice; never on a TV. */
export function installFloatingUi() {
  const apply = (on: boolean) => document.documentElement.classList.toggle('floating', on && !isTv())
  apply(floatingUi.get())
  return floatingUi.subscribe(() => apply(floatingUi.get()))
}

/**
 * A player bar docked at the bottom, beside the sidebar on wide screens; with Floating UI, inset
 * from the edges with rounded corners.
 */
export const dockedBar =
  'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur lg:left-[14.5rem] floating:inset-x-3 floating:bottom-3 floating:rounded-xl floating:border floating:shadow-lg lg:floating:left-[15.25rem]'
