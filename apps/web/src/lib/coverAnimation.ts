import { type CoverAnimation, coverAnimationOf } from '@lithium/core'
import { createStore } from './store'

/** What the full player shows in the cover's square, chosen on this device. */
const KEY = 'lithium-cover-animation'
function read() {
  try {
    return coverAnimationOf(localStorage.getItem(KEY))
  } catch {
    return coverAnimationOf(null)
  }
}
export const coverAnimation = createStore<CoverAnimation>(read())
export function setCoverAnimation(animation: CoverAnimation) {
  coverAnimation.set(animation)
  try {
    localStorage.setItem(KEY, animation)
  } catch {
    // Storage off: the choice lasts until the page reloads.
  }
}
