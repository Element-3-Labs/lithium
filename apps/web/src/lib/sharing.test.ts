import { describe, expect, it } from 'vitest'
import { sharingGoal, sharingOf } from './sharing'

describe('sharing', () => {
  it('reads a goal as its choice', () => {
    expect(sharingOf({})).toBe('global')
    expect(sharingOf({ seed_ratio: 1, seed_minutes: 0 })).toBe('once')
    expect(sharingOf({ seed_ratio: 0, seed_minutes: 1440 })).toBe('day')
    expect(sharingOf({ seed_ratio: 2, seed_minutes: null })).toBe('custom')
  })

  it('saves a choice as its goal', () => {
    expect(sharingGoal('global', '3', '')).toEqual({ seed_ratio: null, seed_minutes: null })
    expect(sharingGoal('always', '', '')).toEqual({ seed_ratio: 0, seed_minutes: 0 })
    expect(sharingGoal('custom', '1.5', '2.5')).toEqual({ seed_ratio: 1.5, seed_minutes: 150 })
    expect(sharingGoal('custom', '', '')).toEqual({ seed_ratio: null, seed_minutes: null })
  })
})
