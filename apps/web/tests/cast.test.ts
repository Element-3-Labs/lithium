import { describe, expect, it } from 'vitest'
import { allowedByDefault, REPORT_EVERY, reportDue } from '../src/lib/cast'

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
