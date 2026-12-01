import { describe, expect, it } from 'vitest'
import { allowedByDefault, livePosition, REPORT_EVERY, reportDue } from '../src/lib/cast'

describe('casting', () => {
  it('lets TV and desktop apps receive by default, browsers only when the person allows it', () => {
    expect(allowedByDefault(null, true)).toBe(true)
    expect(allowedByDefault(null, false)).toBe(false)
    expect(allowedByDefault('true', false)).toBe(true)
    expect(allowedByDefault('false', true)).toBe(false)
  })
  it('reports state every 2 seconds, and at once on a change', () => {
    expect(reportDue(0, REPORT_EVERY - 1, false)).toBe(false)
    expect(reportDue(0, REPORT_EVERY, false)).toBe(true)
    expect(reportDue(0, 1, true)).toBe(true)
  })
})

describe('the remote', () => {
  it('moves the reported position on while playing, not while paused, and not past the end', () => {
    const state = { position: 10, duration: 60, paused: false }
    expect(livePosition(state, 1000, 3000)).toBe(12)
    expect(livePosition({ ...state, paused: true }, 1000, 3000)).toBe(10)
    expect(livePosition(state, 0, 100_000)).toBe(60)
  })
})
