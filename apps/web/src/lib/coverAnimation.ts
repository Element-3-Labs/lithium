import { createStore } from './store'

/** Which visualizer the full player shows (its id), chosen on this device; `visualizerOf` says what that is here. */
const KEY = 'lithium-cover-animation'
function read() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
export const coverAnimation = createStore(read())
export function setCoverAnimation(id: string) {
  coverAnimation.set(id)
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
}
