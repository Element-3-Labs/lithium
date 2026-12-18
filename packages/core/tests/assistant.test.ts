import { describe, expect, it } from 'vitest'
import { actionLabel, changeDetails, isChange, messagesOf, needsRecap } from '../src/assistant'

const answer = (reply: string) => ({ reply, sections: [], actions: [] })

describe('assistant', () => {
  it('sends each question and answer in turn, failed ones as questions only', () => {
    expect(messagesOf([{ question: 'horror?', answer: answer('Alien.') }, { question: 'hm', error: 'down' }], 'funnier')).toEqual([
      { role: 'user', text: 'horror?' },
      { role: 'assistant', text: 'Alien.' },
      { role: 'user', text: 'hm' },
      { role: 'user', text: 'funnier' },
    ])
  })

  it('offers a recap after two weeks away', () => {
    const now = Date.parse('2026-12-15T12:00:00Z')
    expect(needsRecap('2026-11-30T12:00:00Z', now)).toBe(true)
    expect(needsRecap('2026-12-10T12:00:00Z', now)).toBe(false)
    expect(needsRecap(null, now)).toBe(false)
    expect(needsRecap('soon', now)).toBe(false)
  })

  it('labels a button the model left unnamed', () => {
    expect(actionLabel({ kind: 'save_playlist', label: ' ', item_ids: [] })).toBe('Save as playlist')
    expect(actionLabel({ kind: 'play', label: 'Play Alien', item_ids: [1] })).toBe('Play Alien')
  })

  it('reads a prepared change as what it does, then each field it sets', () => {
    const change = { kind: 'apply' as const, label: 'Slower downloads', method: 'PUT', path: '/settings/downloads', body: { limits: { down_kbps: 500 }, languages: ['en', 'fr'], folder: null } }
    expect(isChange(change)).toBe(true)
    expect(isChange({ kind: 'play', label: '' })).toBe(false)
    expect(changeDetails(change)).toEqual(['Set /settings/downloads', 'limits.down_kbps: 500', 'languages: en, fr', 'folder: none'])
    expect(changeDetails({ kind: 'apply', label: '', method: 'DELETE', path: '/downloads/4' })).toEqual(['Delete /downloads/4'])
    expect(actionLabel({ kind: 'apply', label: ' ' })).toBe('Apply')
  })
})
