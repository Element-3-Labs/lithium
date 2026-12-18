import { describe, expect, it } from 'vitest'
import { mediaLabel, servesKind } from './indexerMedia'

describe('indexer media types', () => {
  it('labels the chosen types in order, none for everything', () => {
    expect(mediaLabel(['show', 'movie'])).toBe('Movies, Shows')
    expect(mediaLabel([])).toBe('')
  })

  it('serves a library kind when unlimited or chosen', () => {
    expect(servesKind([], 'music')).toBe(true)
    expect(servesKind(['album'], 'music')).toBe(true)
    expect(servesKind(['album'], 'movies')).toBe(false)
  })
})
