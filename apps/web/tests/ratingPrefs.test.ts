import { describe, expect, it } from 'vitest'
import { parseRatingSource } from '../src/lib/ratingPrefs'

describe('rating source', () => {
  it('reads a known source, else the best score', () => {
    expect(parseRatingSource('metacritic')).toBe('metacritic')
    expect(parseRatingSource('letterboxd')).toBe('best')
    expect(parseRatingSource(null)).toBe('best')
  })
})
