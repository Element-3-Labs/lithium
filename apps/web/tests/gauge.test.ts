import { describe, expect, it } from 'vitest'
import { gaugeParts } from '../src/lib/overview'

describe('gauge parts', () => {
  it('lays parts end to end as fractions of the whole', () => {
    expect(gaugeParts([3, 19], 100)).toEqual([
      { from: 0, to: 0.03 },
      { from: 0.03, to: 0.22 },
    ])
  })

  it('never passes the whole, and ignores negatives and an empty limit', () => {
    expect(gaugeParts([80, 50], 100).at(-1)).toEqual({ from: 0.8, to: 1 })
    expect(gaugeParts([-5, 10], 100)).toEqual([
      { from: 0, to: 0 },
      { from: 0, to: 0.1 },
    ])
    expect(gaugeParts([5], 0)).toEqual([{ from: 0, to: 0 }])
  })
})
