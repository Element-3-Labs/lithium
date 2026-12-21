import { describe, expect, it } from 'vitest'
import { resultSummary } from '../src/syncResult'

describe('resultSummary', () => {
  it('reads each count, one or several', () => {
    expect(resultSummary({ counts: { 'watched or resumed': 3, plays: 1, unmatched: 2 }, unmatched: [] })).toBe('3 watched or resumed · 1 play · 2 not in Lithium')
  })
  it('says nothing new when only misses came back', () => {
    expect(resultSummary({ counts: { unmatched: 1 }, unmatched: [] })).toBe('Nothing new · 1 not in Lithium')
    expect(resultSummary(null)).toBe('Nothing new')
    expect(resultSummary({ counts: { hidden: 2 }, unmatched: [] })).toBe('Nothing new · 2 titles in libraries they can’t see')
  })
})
