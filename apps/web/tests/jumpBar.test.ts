import { describe, expect, it } from 'vitest'
import { groupAt, marks } from '../src/lib/jumpBar'

const index = [
  { label: '#', offset: 0, count: 2 },
  { label: 'B', offset: 2, count: 3 },
  { label: 'M', offset: 5, count: 1 },
]

describe('jump bar', () => {
  it('shows every letter for titles, empty ones without an offset', () => {
    const asc = marks(index, 'title', 'asc')
    expect(asc).toHaveLength(27)
    expect(asc.slice(0, 3)).toEqual([index[0], { label: 'A', offset: null, count: 0 }, index[1]])
    expect(marks(index, 'title', 'desc')[0]).toEqual({ label: 'Z', offset: null, count: 0 })
  })
  it('shows only the groups for other sorts', () => {
    const years = [{ label: '2020s', offset: 0, count: 4 }, { label: 'Unknown', offset: 4, count: 1 }]
    expect(marks(years, 'year', 'desc')).toEqual(years)
  })
  it('finds the group of a position', () => {
    expect(groupAt(index, 0)).toBe('#')
    expect(groupAt(index, 4)).toBe('B')
    expect(groupAt(index, 99)).toBe('M')
    expect(groupAt([], 3)).toBeNull()
  })
})
