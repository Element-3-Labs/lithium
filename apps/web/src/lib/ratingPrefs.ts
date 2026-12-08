import { parseRatingSource, type RatingSource } from '@lithium/core'
import { createStore } from './store'

// This device's choices about scores: icons or names on score chips, and the source behind the
// libraries' "Rating" sort.

export const SCORE_ICONS_KEY = 'lithium-score-icons'
export const RATING_SOURCE_KEY = 'lithium-rating-source'

export { parseRatingSource, RATING_SOURCES, type RatingSource } from '@lithium/core'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

/** Score chips show icons (on unless this device turned them off). */
export const scoreIcons = createStore(read(SCORE_ICONS_KEY) !== 'off')
export function setScoreIcons(on: boolean) {
  scoreIcons.set(on)
  write(SCORE_ICONS_KEY, on ? 'on' : 'off')
}

export const ratingSource = createStore(parseRatingSource(read(RATING_SOURCE_KEY)))
export function setRatingSource(source: RatingSource) {
  ratingSource.set(source)
  write(RATING_SOURCE_KEY, source)
}
