import { describe, expect, it } from 'vitest'
import { describeWindow, limitsBody, limitsDraft } from '../src/parental'

describe('parental limits', () => {
  it('round-trips tags and hours, with midnight as 00:00 in the time field', () => {
    const draft = limitsDraft({ blocked_tags: ['horror', 'gore'], allowed_tags: null, schedule: [{ days: [1], from: '16:00', to: '24:00' }] })
    expect(draft).toEqual({ blocked: 'horror, gore', allowed: '', hours: [{ days: [1], from: '16:00', to: '00:00' }] })
    expect(limitsBody({ ...draft, blocked: ' horror ,, gore, ', allowed: ' ' })).toEqual({
      blocked_tags: ['horror', 'gore'],
      allowed_tags: null,
      schedule: [{ days: [1], from: '16:00', to: '00:00' }],
    })
    expect(limitsBody({ blocked: '', allowed: 'family', hours: null })).toEqual({ blocked_tags: [], allowed_tags: ['family'], schedule: null })
  })

  it('names days as ranges', () => {
    expect(describeWindow({ days: [5, 1, 2, 3, 4], from: '16:00', to: '20:00' })).toBe('Mon–Fri 16:00–20:00')
    expect(describeWindow({ days: [6, 7], from: '09:00', to: '00:00' })).toBe('Sat, Sun 09:00–24:00')
    expect(describeWindow({ days: [1, 3], from: '09:00', to: '10:00' })).toBe('Mon, Wed 09:00–10:00')
    expect(describeWindow({ days: [1, 2, 3, 4, 5, 6, 7], from: '07:00', to: '21:00' })).toBe('Every day 07:00–21:00')
  })
})
