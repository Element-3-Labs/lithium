import { describe, expect, it } from 'vitest'
import { bufferedRanges, endsAt, remaining, tileAt, upNextAt } from '../src/lib/playerTime'

describe('player time', () => {
  it('gives the time left, never below zero', () => {
    expect(remaining(40 * 60, 2 * 3600)).toBe(80 * 60)
    expect(remaining(130, 120)).toBe(0)
  })
  it('gives the clock time playback ends', () => {
    const now = new Date(2026, 0, 1, 21, 21, 0)
    expect(endsAt(now, 40 * 60, 2 * 3600, 'en-GB')).toBe('22:41')
    expect(endsAt(now, 0, 0, 'en-GB')).toBe('21:21')
  })
  it('maps buffered ranges through the session offset', () => {
    expect(bufferedRanges([{ start: 0, end: 10 }], 50, 100)).toEqual([{ start: 0.5, end: 0.6 }])
    expect(bufferedRanges([{ start: 0, end: 80 }], 50, 100)).toEqual([{ start: 0.5, end: 1 }])
    expect(bufferedRanges([{ start: 0, end: 10 }], 0, 0)).toEqual([])
  })
  it('shows Up next at the credits, else 30 s before the end, not before 80% of a short clip', () => {
    expect(upNextAt(3600, 3400)).toBe(3400)
    expect(upNextAt(3600)).toBe(3570)
    expect(upNextAt(20)).toBe(16)
  })

  it('finds the thumbnail tile for a time, clamped to the tiles made', () => {
    const layout = { interval: 10, width: 320, height: 180, columns: 10, rows: 10, count: 150, sheets: ['/s0', '/s1'] }
    expect(tileAt(layout, 0)).toEqual({ sheet: '/s0', column: 0, row: 0 })
    expect(tileAt(layout, 125)).toEqual({ sheet: '/s0', column: 2, row: 1 })
    expect(tileAt(layout, 1005)).toEqual({ sheet: '/s1', column: 0, row: 0 })
    expect(tileAt(layout, 99999)).toEqual({ sheet: '/s1', column: 9, row: 4 })
    expect(tileAt(layout, -5)).toEqual({ sheet: '/s0', column: 0, row: 0 })
    expect(tileAt({ ...layout, count: 0, sheets: [] }, 10)).toBeNull()
  })
})
