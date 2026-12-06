import { createStore } from './store'

// This device's choices about scores: icons or names on score chips, and the source behind the
// libraries' "Rating" sort.

const ICONS = 'lithium-score-icons'
const SOURCE = 'lithium-rating-source'

export type RatingSource = 'best' | 'tmdb' | 'imdb' | 'rotten_tomatoes' | 'metacritic'
export const RATING_SOURCES: { value: RatingSource; label: string }[] = [
  { value: 'best', label: 'Best score' },
  { value: 'tmdb', label: 'TMDB' },
  { value: 'imdb', label: 'IMDb' },
  { value: 'rotten_tomatoes', label: 'Rotten Tomatoes' },
  { value: 'metacritic', label: 'Metacritic' },
]

/** A stored source, or `best` for anything else. */
export const parseRatingSource = (stored: string | null): RatingSource => RATING_SOURCES.find((s) => s.value === stored)?.value ?? 'best'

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
export const scoreIcons = createStore(read(ICONS) !== 'off')
export function setScoreIcons(on: boolean) {
  scoreIcons.set(on)
  write(ICONS, on ? 'on' : 'off')
}

export const ratingSource = createStore(parseRatingSource(read(SOURCE)))
export function setRatingSource(source: RatingSource) {
  ratingSource.set(source)
  write(SOURCE, source)
}
