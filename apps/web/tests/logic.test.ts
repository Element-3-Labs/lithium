import { describe, expect, it } from 'vitest'
import { pickNeighbor, rangeKey, type Box } from '../src/lib/spatialNav'

describe('spatial navigation', () => {
  const box = (left: number, top: number): Box => ({ left, top, width: 100, height: 100 })
  // A 3x2 grid of tiles plus a sidebar item at the far left.
  const grid = [box(200, 0), box(320, 0), box(440, 0), box(200, 120), box(320, 120), box(440, 120)]
  const sidebar = box(0, 0)

  it('moves within a grid', () => {
    expect(pickNeighbor(grid[0]!, grid, 'right')).toBe(1)
    expect(pickNeighbor(grid[1]!, grid, 'down')).toBe(4)
    expect(pickNeighbor(grid[4]!, grid, 'up')).toBe(1)
    expect(pickNeighbor(grid[5]!, grid, 'left')).toBe(4)
  })
  it('prefers the aligned neighbor over a closer diagonal one', () => {
    const candidates = [box(320, 120), box(200, 260)]
    expect(pickNeighbor(box(200, 120), candidates, 'down')).toBe(1)
  })
  it('reaches the sidebar from the first column and stops at edges', () => {
    expect(pickNeighbor(grid[0]!, [sidebar, ...grid], 'left')).toBe(0)
    expect(pickNeighbor(grid[2]!, grid, 'right')).toBe(-1)
  })
})

describe('sliders with a D-pad', () => {
  it('passes a slider through until OK starts adjusting it', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) expect(rangeKey(key, false)).toBe('move')
    expect(rangeKey('Enter', false)).toBe('start')
    // With a keyboard (not a TV), Left/Right seek at once and Up/Down move on; OK and Back aren't its business.
    expect(rangeKey('ArrowLeft', false, false)).toBe('adjust')
    expect(rangeKey('ArrowRight', false, false)).toBe('adjust')
    expect(rangeKey('ArrowDown', false, false)).toBe('move')
    expect(rangeKey('Enter', false, false)).toBe(null)
    expect(rangeKey('Escape', false, false)).toBe(null)
    expect(rangeKey('Escape', false)).toBeNull()
    expect(rangeKey('Home', false)).toBeNull()
  })
  it('adjusts with Left/Right, and stops with OK, Back, Up or Down', () => {
    expect(rangeKey('ArrowLeft', true)).toBe('adjust')
    expect(rangeKey('ArrowRight', true)).toBe('adjust')
    expect(rangeKey('Enter', true)).toBe('stop')
    expect(rangeKey('Escape', true)).toBe('stop')
    expect(rangeKey('ArrowUp', true)).toBe('stop-and-move')
    expect(rangeKey('ArrowDown', true)).toBe('stop-and-move')
    expect(rangeKey('k', true)).toBeNull()
  })
})
