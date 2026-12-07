import { describe, expect, it } from 'vitest'
import { firstVisible, pickNeighbor, rangeKey, type Box } from '../src/lib/spatialNav'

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
  it('goes from a wide field to the first of the choices under it', () => {
    const field = { left: 0, top: 0, width: 600, height: 44 }
    const choices = [0, 150, 300, 450].map((left) => ({ left, top: 80, width: 130, height: 36 }))
    expect(pickNeighbor(field, choices, 'down')).toBe(0)
    expect(pickNeighbor(choices[2]!, [field], 'up')).toBe(0)
  })
  it('goes sideways to the choice beside a wide one, not the next row', () => {
    // Icon choices: "Automatic" spans two columns, Film beside it, Skull under its right half.
    const automatic = { left: 0, top: 0, width: 84, height: 40 }
    const film = { left: 88, top: 0, width: 40, height: 40 }
    const skull = { left: 44, top: 44, width: 40, height: 40 }
    expect(pickNeighbor(automatic, [skull, film], 'right')).toBe(1)
  })
  it('goes on from a full-width control, with nothing past its edge', () => {
    const seek = { left: 0, top: 0, width: 1000, height: 20 }
    expect(pickNeighbor(seek, [{ left: 900, top: 24, width: 40, height: 40 }], 'right')).toBe(0)
  })
  it('stays put sideways rather than jumping to a control far above', () => {
    const toggle = { left: 0, top: 900, width: 50, height: 30 }
    expect(pickNeighbor(toggle, [{ left: 60, top: 0, width: 50, height: 30 }], 'right')).toBe(-1)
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
    expect(rangeKey('Escape', false)).toBeNull()
    expect(rangeKey('Home', false)).toBeNull()
  })
  it('adjusts with Left/Right, and stops with OK, Back, Up or Down', () => {
    expect(rangeKey('ArrowLeft', true)).toBe('adjust')
    expect(rangeKey('ArrowRight', true)).toBe('adjust')
    expect(rangeKey('Enter', true)).toBe('stop')
    expect(rangeKey('Escape', true)).toBe('stop')
    expect(rangeKey('ArrowUp', true)).toBe('stop-and-move')
    // A vertical slider (an equalizer band): Up and Down change it, Left and Right move on.
    expect(rangeKey('ArrowUp', true, true)).toBe('adjust')
    expect(rangeKey('ArrowDown', true, true)).toBe('adjust')
    expect(rangeKey('ArrowRight', true, true)).toBe('stop-and-move')
    expect(rangeKey('ArrowDown', true)).toBe('stop-and-move')
    expect(rangeKey('k', true)).toBeNull()
  })
})

describe('firstVisible', () => {
  const box = (left: number, top: number): Box => ({ left, top, width: 100, height: 150 })
  it('picks the first tile on screen, in page order', () => {
    // Scrolled: the first row is above the screen; the second row's last tile is off to the right.
    const tiles = [box(0, -400), box(120, -400), box(0, 100), box(120, 100), box(1300, 100)]
    expect(firstVisible(tiles, 1280, 800)).toBe(2)
  })
  it('counts a tile partly on screen, and skips ones below or hidden', () => {
    expect(firstVisible([{ left: 0, top: 0, width: 0, height: 0 }, box(0, -100)], 1280, 800)).toBe(1)
    expect(firstVisible([box(0, 900), box(-200, 100)], 1280, 800)).toBe(-1)
  })
})
