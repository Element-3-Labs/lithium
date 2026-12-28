import { describe, expect, it } from 'vitest'
import { failureKind, higherQuality, lowerQuality, retryable, retryDelay, tooSlow, cacheTrusted, reopenDelay, skipLanded, reopenNow, waitWatch } from '../src/recovery'

describe('recovery', () => {
  it('waits longer each retry, up to 30 s', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000])
  })

  it('tells a lost session and unreadable data from a network failure', () => {
    expect(failureKind({ status: 404 })).toBe('gone')
    expect(failureKind({ mediaError: 3 })).toBe('decode')
    expect(failureKind({ mediaError: 4 })).toBe('decode')
    expect(failureKind({ mediaError: 2 })).toBe('network')
    expect(failureKind({ status: 0 })).toBe('network')
    expect(failureKind({ status: 503 })).toBe('network')
  })

  it('retries no answer, timeouts and a busy or failing server, not a refusal', () => {
    expect([undefined, 0, 408, 429, 500, 503].map(retryable)).toEqual([true, true, true, true, true, true])
    expect([400, 401, 403, 404].map(retryable)).toEqual([false, false, false, false])
  })

  it('lowers to what the measured speed carries, one step when it is unknown', () => {
    // An 8 Mb/s original on a 3 Mb/s link: 2 Mb/s fits with room (2 × 1.3 ≤ 3).
    expect(lowerQuality(null, 8_000_000, 3_000_000)).toBe(2_000_000)
    // Speed unknown: one step below what plays.
    expect(lowerQuality(null, 8_000_000, 0)).toBe(4_000_000)
    expect(lowerQuality(4_000_000, 8_000_000, 0)).toBe(2_000_000)
    // Nothing fits the speed: the lowest at once; the lowest stays.
    expect(lowerQuality(null, 8_000_000, 400_000)).toBe(500_000)
    expect(lowerQuality(1_000_000, 8_000_000, 1_000_000)).toBe(500_000)
    expect(lowerQuality(500_000, 8_000_000, 400_000)).toBeUndefined()
  })

  it('goes back up one step only with room to spare', () => {
    expect(higherQuality(2_000_000, 8_000_000, 7_000_000)).toBe(4_000_000)
    expect(higherQuality(2_000_000, 8_000_000, 5_000_000)).toBeUndefined()
    // Above 4 Mb/s, an 8 Mb/s original's next step is the original itself.
    expect(higherQuality(4_000_000, 8_000_000, 13_000_000)).toBeNull()
    expect(higherQuality(null, 8_000_000, 50_000_000)).toBeUndefined()
  })

  it('calls the connection too slow after two stalls in 30 s, or one long one', () => {
    expect(tooSlow([1000], 2000)).toBe(false)
    expect(tooSlow([1000, 20_000], 25_000)).toBe(true)
    expect(tooSlow([1000, 40_000], 45_000)).toBe(false)
    expect(tooSlow([], 0, 4000)).toBe(true)
  })
})

describe('a skip in a stream', () => {
  it('is done once the clock is there, not while it stands where it was', () => {
    const skip = { from: 288, to: 40, since: 1000 }
    expect(skipLanded(skip, 288.3, 2000)).toBe(false)
    expect(skipLanded(skip, 40.2, 2000)).toBe(true)
    // A few seconds off (the nearest picture it can start from): there too.
    expect(skipLanded(skip, 35, 2000)).toBe(true)
    // It never came: the clock is believed again.
    expect(skipLanded(skip, 288.3, 17_000)).toBe(true)
    // A short one, forward.
    expect(skipLanded({ from: 100, to: 110, since: 0 }, 100.25, 300)).toBe(false)
    expect(skipLanded({ from: 100, to: 110, since: 0 }, 109, 300)).toBe(true)
  })
})

describe('opening a stream again', () => {
  it('waits longer after each one that never played, and leaves the cache out after two', () => {
    expect([0, 1, 2, 3, 9].map(reopenDelay)).toEqual([0, 1000, 2000, 4000, 30_000])
    expect([0, 1, 2, 5].map(cacheTrusted)).toEqual([true, true, false, false])
  })

  it('plays what is held of a lost stream first, to the end when it reaches it', () => {
    expect(reopenNow(500, 1200)).toBe(false)
    expect(reopenNow(14, 1200)).toBe(true)
    expect(reopenNow(0, 1200)).toBe(true)
    expect(reopenNow(10, 10.5)).toBe(false)
  })

  it('acts after 3 s on a player that ignores what is held, after 8 s when nothing is', () => {
    const run = (held: number[]) => {
      const watch = waitWatch()
      return held.map((h) => watch(h))
    }
    expect(run([594, 594, 594])).toEqual([null, null, 'player'])
    expect(run([0, 0, 0, 0, 0, 0, 0, 0]).slice(-2)).toEqual([null, 'server'])
    // Data just arrived: the player has its 3 s to play it.
    expect(run([0, 0, 0, 0, 10, 10, 10]).slice(-2)).toEqual([null, 'player'])
  })
})
