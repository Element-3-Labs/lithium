import { describe, expect, it } from 'vitest'
import { animationHas, coverAnimationOf, DRIFT, driftAt, driftStart, hasCover, LITHIUM_MARK, markSize, smokeColors } from '../src/noCover'

describe('hasCover', () => {
  it('is false without a picture, or with the one the server draws', () => {
    expect(hasCover(null)).toBe(false)
    expect(hasCover('')).toBe(false)
    expect(hasCover('/api/v1/items/12/images/poster?v=d-2026-12-01')).toBe(false)
    expect(hasCover('/api/v1/items/12/images/poster?v=d-')).toBe(false)
  })
  it('is true for a picture of its own', () => {
    expect(hasCover('/api/v1/items/12/images/poster?v=1733-2026&h=d-abc')).toBe(true)
    expect(hasCover('https://example.org/logo.png')).toBe(true)
  })
})

describe('the drift', () => {
  it('stays about the middle, on all sides of it, and slow', () => {
    const places = Array.from({ length: 60000 }, (_, i) => driftAt(i / 60))
    for (const way of ['x', 'y'] as const) {
      const all = places.map((place) => place[way])
      expect(Math.max(...all.map(Math.abs))).toBeLessThanOrEqual(DRIFT)
      expect(Math.min(...all)).toBeLessThan(-0.8 * DRIFT)
      expect(Math.max(...all)).toBeGreaterThan(0.8 * DRIFT)
      expect(Math.max(...all.slice(1).map((at, i) => Math.abs(at - all[i]!) * 60))).toBeLessThan(0.5)
    }
  })
  it('starts each music in its own place, always the same', () => {
    expect(new Set(['a', 'b', 'One song', 'Another'].map(driftStart)).size).toBe(4)
    expect(driftStart('One song')).toBe(driftStart('One song'))
  })
})

describe('markSize', () => {
  it('keeps the shape, and the area of Lithium’s own', () => {
    const own = markSize(LITHIUM_MARK)
    const wide = markSize({ width: 200, height: 100 })
    expect(own.across / own.down).toBeCloseTo(436 / 480)
    expect(wide.across / wide.down).toBeCloseTo(2)
    expect(wide.across * wide.down).toBeCloseTo(own.across * own.down)
  })
  it('leaves a very long or tall one room to move', () => {
    expect(markSize({ width: 1000, height: 50 }).across).toBeCloseTo(0.55)
    expect(markSize({ width: 50, height: 1000 }).down).toBeCloseTo(0.55)
  })
})

describe('smokeColors', () => {
  it('takes the logo’s colours, Lithium’s without one', () => {
    expect(smokeColors(null).light).toBe('#f0960f')
    expect(smokeColors({ background: '#0e3920', accent: '#2fd074' })).toEqual({ ground: '#092515', smoke: '#14542f', light: '#2cc56e' })
  })
  it('dims the light of a white logo, for the text over it', () => {
    expect(smokeColors({ background: '#242424', accent: '#ffffff' }).light).toBe('#9e9e9e')
  })
})

describe('coverAnimationOf', () => {
  it('keeps a known choice, else the covers', () => {
    expect(coverAnimationOf('dvd')).toBe('dvd')
    expect(coverAnimationOf('queue')).toBe('queue')
    expect(coverAnimationOf('spectrum')).toBe('spectrum')
    expect(coverAnimationOf(null)).toBe('covers')
    expect(coverAnimationOf('from-a-later-version')).toBe('covers')
  })
})

describe('animationHas', () => {
  it('gives each animation its own options', () => {
    expect(animationHas('covers', 'react')).toBe(true)
    expect(animationHas('dvd', 'react')).toBe(true)
    expect(animationHas('queue', 'react')).toBe(false)
    expect(animationHas('spectrum', 'react')).toBe(false)
    expect(animationHas('spectrum', 'glow')).toBe(true)
    expect(animationHas('vinyl', 'arm')).toBe(true)
    expect(animationHas('vinyl', 'react')).toBe(false)
  })
})
