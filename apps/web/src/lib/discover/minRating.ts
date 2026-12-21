import { parseMinRating } from './rows'
import { createStore } from '../store'

const KEY = 'lithium-discover-min-rating'
function read(): number | undefined {
  try {
    return parseMinRating(localStorage.getItem(KEY))
  } catch {
    return undefined
  }
}

/** This device's minimum rating for Discover's movies and shows, out of 10; none shows every title. */
export const minRating = createStore<number | undefined>(read())
export function setMinRating(value: number | undefined) {
  minRating.set(value)
  try {
    if (value === undefined) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(value))
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}
