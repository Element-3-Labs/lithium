import { describe, expect, it } from 'vitest'
import { aheadOf, endWait, waitKind } from '../src/waits'

describe('waits', () => {
  it('names the wait', () => {
    expect(waitKind(false, false)).toBe('start')
    expect(waitKind(false, true)).toBe('start')
    expect(waitKind(true, true)).toBe('seek')
    expect(waitKind(true, false)).toBe('stall')
  })

  it('measures what is loaded past the position', () => {
    const ranges = [
      { start: 0, end: 30 },
      { start: 100, end: 160 },
    ]
    expect(aheadOf(ranges, 10)).toBe(20)
    expect(aheadOf(ranges, 120)).toBe(40)
    expect(aheadOf(ranges, 50)).toBe(0)
    // Just before a range (a seek landing on its edge) counts as in it.
    expect(aheadOf(ranges, 99.8)).toBeCloseTo(60.2)
    expect(aheadOf([], 10)).toBe(0)
  })

  it('reports every stall, and starts and seeks over a second', () => {
    expect(endWait({ since: 1000, kind: 'stall', position: 61.44, ahead: 0.26 }, 1400)).toEqual({ kind: 'stall', waited_ms: 400, position: 61.4, ahead: 0.3, held: null, reopened: false })
    expect(endWait({ since: 1000, kind: 'seek', position: 10, ahead: 0 }, 1800)).toBeNull()
    expect(endWait({ since: 1000, kind: 'start', position: 0, ahead: 0, held: 12 }, 3500)).toMatchObject({ kind: 'start', waited_ms: 2500, held: 12 })
    // A stream reopened is always told.
    expect(endWait({ since: 1000, kind: 'seek', position: 10, ahead: 0 }, 1100, true)).toMatchObject({ reopened: true })
  })

  it('never sends a negative or broken number', () => {
    expect(endWait({ since: 2000, kind: 'stall', position: Number.NaN, ahead: -3 }, 1000)).toMatchObject({ waited_ms: 0, position: 0, ahead: 0 })
  })
})
