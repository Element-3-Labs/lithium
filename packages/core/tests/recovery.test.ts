import { describe, expect, it } from 'vitest'
import { failureKind, higherQuality, lowerQuality, retryable, retryDelay, tooSlow } from '../src/recovery'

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

  it('lowers to what the measured speed carries, else one step', () => {
    // An 8 Mb/s original on a 3 Mb/s link: 2 Mb/s fits with room (2 × 1.3 ≤ 3).
    expect(lowerQuality(null, 8_000_000, 3_000_000)).toBe(2_000_000)
    // Speed unknown: one step below what plays.
    expect(lowerQuality(null, 8_000_000, 0)).toBe(4_000_000)
    expect(lowerQuality(4_000_000, 8_000_000, 0)).toBe(2_000_000)
    // Nothing fits the speed: still one step down; the lowest stays.
    expect(lowerQuality(2_000_000, 8_000_000, 500_000)).toBe(1_000_000)
    expect(lowerQuality(1_000_000, 8_000_000, 500_000)).toBeUndefined()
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
