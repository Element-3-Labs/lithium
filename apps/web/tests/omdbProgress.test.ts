import { describe, expect, it } from 'vitest'
import { omdbProgress } from '../src/lib/omdbProgress'

describe('OMDb progress', () => {
  const now = new Date(2026, 11, 6, 10, 0)
  it('counts what is scored and how long the rest takes', () => {
    expect(omdbProgress({ omdb_total: 0, omdb_scored: 0, omdb_paused_until: null }, now)).toBe('Movies and shows are scored once they are matched.')
    expect(omdbProgress({ omdb_total: 3124, omdb_scored: 3124, omdb_paused_until: null }, now)).toBe('All 3,124 titles scored.')
    expect(omdbProgress({ omdb_total: 3124, omdb_scored: 1240, omdb_paused_until: null }, now)).toBe('1,240 of 3,124 titles scored · about 2 more days at OMDb’s free 1,000 a day.')
    expect(omdbProgress({ omdb_total: 3124, omdb_scored: 2500, omdb_paused_until: null }, now)).toBe('2,500 of 3,124 titles scored.')
  })
  it('says when a paused OMDb resumes', () => {
    const tomorrow = new Date(2026, 11, 7, 9, 30).toISOString()
    expect(omdbProgress({ omdb_total: 10, omdb_scored: 4, omdb_paused_until: tomorrow }, now)).toMatch(/^4 of 10 titles scored · Daily limit reached, resumes tomorrow at /)
  })
})
