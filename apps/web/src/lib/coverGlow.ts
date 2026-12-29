import { createStore } from './store'

/** "Glow" on the full player's audio spectrum: its line crackles like a current. Off unless turned on on this device. */
const KEY = 'lithium-cover-glow'
function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}
export const coverGlow = createStore(read())
export function setCoverGlow(on: boolean) {
  coverGlow.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
}
