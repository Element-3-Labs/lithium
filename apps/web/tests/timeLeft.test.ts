import { describe, expect, it } from 'vitest'
import { secondsLeft, timeLeftLabel } from '../src/lib/timeLeft'

describe('secondsLeft', () => {
  const now = 1_000_000
  it('follows the pace of the last minutes', () => {
    // 20 done in 60 s, 400 left: 1,200 s.
    expect(secondsLeft([{ at: now - 60_000, left: 420 }, { at: now, left: 400 }], now)).toBe(1200)
    // An old, faster pace no longer counts.
    expect(secondsLeft([{ at: now - 600_000, left: 2000 }, { at: now - 60_000, left: 420 }, { at: now, left: 400 }], now)).toBe(1200)
  })
  it('says nothing too soon, or when nothing moves', () => {
    expect(secondsLeft([{ at: now - 5000, left: 420 }, { at: now, left: 400 }], now)).toBeNull()
    expect(secondsLeft([{ at: now - 60_000, left: 400 }, { at: now, left: 400 }], now)).toBeNull()
    expect(secondsLeft([], now)).toBeNull()
  })
})

describe('timeLeftLabel', () => {
  it('reads plainly', () => {
    expect(timeLeftLabel(30)).toBe('less than a minute left')
    expect(timeLeftLabel(12 * 60)).toBe('about 12 min left')
    expect(timeLeftLabel(80 * 60)).toBe('about 1 h 20 min left')
    expect(timeLeftLabel(120 * 60)).toBe('about 2 h left')
  })
})
