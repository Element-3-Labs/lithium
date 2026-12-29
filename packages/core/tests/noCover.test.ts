import { describe, expect, it } from 'vitest'
import { animationHas, BOUNCE, bounceAt, bounceStart, coverAnimationOf, hasCover, LITHIUM_MARK, markSize, smokeColors } from '../src/noCover'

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

describe('the bounce', () => {
  it('goes from one side to the other and back', () => {
    expect(bounceAt(0, 5)).toBe(0)
    expect(bounceAt(2.5, 5)).toBe(0.5)
    expect(bounceAt(5, 5)).toBe(1)
    expect(bounceAt(7.5, 5)).toBe(0.5)
    expect(bounceAt(10, 5)).toBe(0)
  })
  it('meets a corner each `corner` seconds, and never in between', () => {
    const inCorner = (at: number) => [BOUNCE.x, BOUNCE.y].every((each) => Math.min(bounceAt(at, each), 1 - bounceAt(at, each)) < 1e-6)
    expect(inCorner(BOUNCE.corner)).toBe(true)
    expect(inCorner(2 * BOUNCE.corner)).toBe(true)
    // Every wall it touches across, but the corner's own.
    for (let n = 1; n * BOUNCE.x < BOUNCE.corner - 0.1; n++) expect(inCorner(n * BOUNCE.x)).toBe(false)
  })
  it('starts each music in its own place, away from a corner', () => {
    const starts = ['a', 'b', '/api/v1/items/1/images/poster?v=d-', '/api/v1/items/2/images/poster?v=d-'].map(bounceStart)
    expect(new Set(starts).size).toBe(4)
    for (const at of starts) {
      expect(at % BOUNCE.corner).toBeGreaterThanOrEqual(5)
      expect(at % BOUNCE.corner).toBeLessThan(65)
    }
    expect(bounceStart('a')).toBe(starts[0])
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
  })
})
