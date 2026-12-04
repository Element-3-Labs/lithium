import { describe, expect, it } from 'vitest'
import { clearMatch } from '../src/lib/commandPalette'

const rows = (...labels: [string, string][]) => labels.map(([id, label]) => ({ id, label }))

describe('what spoken words clearly mean', () => {
  it('runs the only command, or the one named exactly', () => {
    expect(clearMatch(rows(['verb:a', 'Play Muse']), 'muse', 'play')?.id).toBe('verb:a')
    expect(clearMatch(rows(['verb:a', 'Play Muse Live'], ['verb:b', 'Play Muse']), 'muse', 'play')?.id).toBe('verb:b')
    expect(clearMatch(rows(['verb:a', 'Play Muse Live'], ['verb:b', 'Play Museum']), 'muse', 'play')).toBeNull()
  })
  it('opens what is named exactly, accents and case aside', () => {
    expect(clearMatch(rows(['title:1', 'Amélie'], ['search', 'Search for “amelie”']), 'amelie', null)?.id).toBe('title:1')
    expect(clearMatch(rows(['title:1', 'Amélie 2'], ['search', 'Search for “amelie”']), 'amelie', null)).toBeNull()
  })
})
