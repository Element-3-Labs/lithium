import { describe, expect, it } from 'vitest'
import { episodeCode, formatBitrate, formatHours, formatLong, share } from '../src/lib/overview'

describe('overview formatting', () => {
  it('writes long durations in the largest sensible unit', () => {
    expect(formatLong(312 * 86400)).toBe('312 days')
    expect(formatLong(14 * 3600)).toBe('14 hours')
    expect(formatLong(45 * 60)).toBe('45 min')
    expect(formatLong(2)).toBe('under 1 min')
  })
  it('writes hours for charts', () => {
    expect(formatHours(0)).toBe('0 h')
    expect(formatHours(3.5 * 3600)).toBe('3.5 h')
    expect(formatHours(2 * 3600)).toBe('2 h')
    expect(formatHours(12.4 * 3600)).toBe('12 h')
    expect(formatHours(25 * 60)).toBe('25 min')
    expect(formatHours(2)).toBe('1 min')
  })
  it('writes bitrates and shares', () => {
    expect(formatBitrate(8_400_000)).toBe('8.4 Mbps')
    expect(formatBitrate(320_000)).toBe('320 kbps')
    expect(share(1, 3)).toBe(33)
    expect(share(1, 0)).toBe(0)
    expect(episodeCode(1, 2)).toBe('S01E02')
    expect(episodeCode(null, 2)).toBe('')
  })
})
