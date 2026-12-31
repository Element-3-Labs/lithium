import { createStore } from './store'

/** "Tonearm" on the full player's vinyl: the arm which follows the song. On unless turned off on this device. */
const KEY = 'lithium-tonearm'
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}
export const tonearm = createStore(read())
export function setTonearm(on: boolean) {
  tonearm.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
}
