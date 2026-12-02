import { describe, expect, it } from 'vitest'
import { crossfadeFor, fadeGain, parseCrossfade } from '../src/lib/crossfade'

const on = { seconds: 6, albums: true }

describe('crossfadeFor', () => {
  it('overlaps songs of different albums by the chosen seconds', () => {
    expect(crossfadeFor({ albumId: 1, length: 200 }, { albumId: 2, length: 180 }, on)).toBe(6)
  })
  it('keeps an album gapless, unless asked otherwise', () => {
    expect(crossfadeFor({ albumId: 1, length: 200 }, { albumId: 1, length: 180 }, on)).toBe(0)
    expect(crossfadeFor({ albumId: 1, length: 200 }, { albumId: 1, length: 180 }, { ...on, albums: false })).toBe(6)
  })
  it('none when off, at the end of the queue, or for the same song again', () => {
    expect(crossfadeFor({ albumId: 1 }, { albumId: 2 }, { ...on, seconds: 0 })).toBe(0)
    expect(crossfadeFor({ albumId: 1 }, undefined, on)).toBe(0)
    expect(crossfadeFor({ albumId: 1 }, { albumId: 2 }, on, true)).toBe(0)
  })
  it('never more than half of either song', () => {
    expect(crossfadeFor({ albumId: 1, length: 8 }, { albumId: 2, length: 200 }, on)).toBe(4)
  })
})

describe('the fade', () => {
  it('is equal-power: silent to full, and both halves together keep the loudness', () => {
    expect(fadeGain(0)).toBe(0)
    expect(fadeGain(1)).toBeCloseTo(1)
    expect(fadeGain(0.5) ** 2 + fadeGain(1 - 0.5) ** 2).toBeCloseTo(1)
  })
})

describe('the saved setting', () => {
  it('reads what was saved, kept between 0 and 12 seconds, and falls back to off', () => {
    expect(parseCrossfade('{"seconds":20,"albums":false}')).toEqual({ seconds: 12, albums: false })
    expect(parseCrossfade(null)).toEqual({ seconds: 0, albums: true })
    expect(parseCrossfade('nope')).toEqual({ seconds: 0, albums: true })
  })
})
