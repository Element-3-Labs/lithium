import { parseRatingSource, type RatingSource } from '@lithium/core'
import { storage } from './storage'
import { createStore } from './store'

// The person's choices about scores (web lib/ratingPrefs.ts): icons or names on score chips, and the
// source behind the libraries' "Rating" sort. Kept on this TV and synced as theirs (lib/settingSync.ts).

export const scoreIcons = createStore(true)
export const ratingSource = createStore<RatingSource>('best')

/** Reads this TV's choices (once, at launch). */
export async function loadRatings() {
  const [icons, source] = await Promise.all([storage.get('scoreIcons'), storage.get('ratingSource')]).catch(() => [null, null])
  scoreIcons.set(icons !== 'off')
  ratingSource.set(parseRatingSource(source))
}

export function setScoreIcons(on: boolean) {
  scoreIcons.set(on)
  void storage.set('scoreIcons', on ? 'on' : 'off').catch(() => {})
}

export function setRatingSource(source: RatingSource) {
  ratingSource.set(source)
  void storage.set('ratingSource', source).catch(() => {})
}
