import { describe, expect, it } from 'vitest'
import { goesThrough, resist, swipeOf } from './useSwipe'

describe('swipeOf', () => {
  it('takes the main axis past the threshold', () => {
    expect(swipeOf(-80, 10)).toBe('left')
    expect(swipeOf(5, 90)).toBe('down')
    expect(swipeOf(30, 0)).toBeNull()
    expect(swipeOf(70, 70)).toBeNull()
  })
})

describe('goesThrough', () => {
  it('goes past a quarter when let go slowly', () => {
    expect(goesThrough(260, 0, 1000)).toBe(true)
    expect(goesThrough(-260, 0.1, 1000)).toBe(true)
    expect(goesThrough(200, 0, 1000)).toBe(false)
  })
  it('follows a flick, either way', () => {
    expect(goesThrough(30, 1, 1000)).toBe(true)
    expect(goesThrough(-30, -1, 1000)).toBe(true)
    // Dragged far, then flicked back: it returns.
    expect(goesThrough(600, -1, 1000)).toBe(false)
  })
})

describe('resist', () => {
  it('gives less the further it goes, keeping the direction', () => {
    expect(resist(0)).toBe(0)
    expect(resist(100)).toBe(50)
    expect(resist(-300)).toBe(-75)
    expect(resist(1000)).toBeLessThan(100)
  })
})
