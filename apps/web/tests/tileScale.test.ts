import { describe, expect, it } from 'vitest'
import { nextTileScale, tileScale } from '../src/lib/tileScale'

describe('tile scale', () => {
  it('steps bigger and smaller, stopping at the ends', () => {
    expect(nextTileScale(1, 'out')).toBe(1.25)
    expect(nextTileScale(1, 'in')).toBe(0.75)
    expect(nextTileScale(0.75, 'in')).toBe(0.75)
    expect(nextTileScale(2, 'out')).toBe(2)
  })
  it('reads only a size it knows', () => {
    expect(tileScale('1.5')).toBe(1.5)
    expect(tileScale(null)).toBe(1)
    expect(tileScale('7')).toBe(1)
  })
})
