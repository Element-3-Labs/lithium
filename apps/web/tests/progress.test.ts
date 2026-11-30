import { describe, expect, it } from 'vitest'
import { progressOf, track } from '../src/lib/progress'

describe('task progress', () => {
  it('measures done against the starting count and estimates the time left from the pace', () => {
    expect(progressOf(100, 100, 0, 1000)).toEqual({ percent: 0, eta: null })
    // 25 done in 10 s: 75 left at that pace is 30 s.
    expect(progressOf(100, 75, 0, 10_000)).toEqual({ percent: 25, eta: 30 })
    // Too early to estimate.
    expect(progressOf(100, 90, 0, 2000).eta).toBeNull()
  })
  it('remembers where a task started, grows when work is added, and forgets when done', () => {
    expect(track('a', 40, 0)).toEqual({ percent: 0, eta: null })
    expect(track('a', 20, 10_000)).toEqual({ percent: 50, eta: 10 })
    // More arrived: the total grows, the start time stays.
    expect(track('a', 60, 20_000)?.percent).toBe(0)
    expect(track('a', 0, 30_000)).toBeNull()
    expect(track('a', 5, 40_000)).toEqual({ percent: 0, eta: null })
  })
})
