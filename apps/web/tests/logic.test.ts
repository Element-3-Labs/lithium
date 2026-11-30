import { describe, expect, it } from 'vitest'
import { pickNeighbor, type Box } from '../src/lib/spatialNav'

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
