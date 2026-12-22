import { describe, expect, it } from 'vitest'
import { bufferedRanges, endsAt, episodeDone, loadWatch, remaining, upNextAt } from '../src/playerTime'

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
})

describe('loadWatch', () => {
  it('says loading is stuck when nothing more loads for 20 s with more to load', () => {
    let t = 0
    const watch = loadWatch(() => t)
    expect(watch.stuck(40, 3000, 30)).toBe(false)
    t = 19_000
    expect(watch.stuck(40, 3000, 30)).toBe(false)
    t = 21_000
    expect(watch.stuck(40, 3000, 30)).toBe(true)
    // More loaded: fine again.
    expect(watch.stuck(44, 3000, 30)).toBe(false)
  })

  it('isn’t stuck while a minute and more is loaded ahead: the player has enough for now (an Apple TV, 97 s ahead)', () => {
    let t = 0
    const watch = loadWatch(() => t)
    watch.stuck(2732, 5400, 2635)
    t = 60_000
    expect(watch.stuck(2732, 5400, 2635)).toBe(false)
    // The same quiet load once what's ahead runs low: stuck.
    expect(watch.stuck(2732, 5400, 2710)).toBe(true)
  })

  it('isn’t stuck once the whole stream is loaded, and starts over on reset', () => {
    let t = 0
    const watch = loadWatch(() => t)
    watch.stuck(2999.5, 3000, 2990)
    t = 60_000
    expect(watch.stuck(2999.5, 3000, 2990)).toBe(false)
    watch.stuck(100, 3000, 90)
    t = 90_000
    watch.reset()
    t = 100_000
    expect(watch.stuck(0, 3000, 0)).toBe(false)
  })
})

describe('episodeDone', () => {
  it('counts an episode finished from the point Up next shows', () => {
    expect(episodeDone(3400, 3600, 3400)).toBe(true)
    expect(episodeDone(3399, 3600, 3400)).toBe(false)
    expect(episodeDone(3570, 3600)).toBe(true)
    expect(episodeDone(3500, 3600)).toBe(false)
    expect(episodeDone(0, 0)).toBe(false)
  })
})
