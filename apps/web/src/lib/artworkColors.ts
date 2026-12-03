import { createStore } from './store'

const KEY = 'lithium-artwork-colors'
function read(): boolean {
  try {
    // On unless this device turned it off.
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

/** This device's choice: pages take the colours of the artwork they show (on by default). */
export const artworkColors = createStore(read())
export function setArtworkColors(on: boolean) {
  artworkColors.set(on)
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}
