import { describe, expect, it } from 'vitest'
import { shownEnough } from './bleedDim'

// A 1000-wide page with 50 of padding each side: tiles must be 98% inside 50…950.
describe('shownEnough', () => {
  it('keeps a tile wholly inside the page', () => expect(shownEnough(100, 200, 50, 1000)).toBe(true))
  it('dims a tile cut by the left padding', () => expect(shownEnough(40, 200, 50, 1000)).toBe(false))
  it('dims a tile cut by the right padding', () => expect(shownEnough(800, 200, 50, 1000)).toBe(false))
  it('keeps a tile 98% inside', () => expect(shownEnough(46, 200, 50, 1000)).toBe(true))
})
