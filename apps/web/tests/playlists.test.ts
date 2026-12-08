import { describe, expect, it } from 'vitest'
import { ruleChips } from '@/components/playlists/RuleEditor'

describe('smart playlist rules', () => {
  it('read as short phrases, leaving out what isn’t set', () => {
    expect(ruleChips({ kinds: ['movie', 'episode'], libraries: [3], genres: ['Crime'], year_from: 1990, year_to: 1999, unwatched: true, min_rating: 7, sort: 'rating', limit: 50 }, (id) => (id === 3 ? 'Films' : undefined))).toEqual([
      'Movies, Episodes',
      'Films',
      'Crime',
      '1990–1999',
      'Not watched yet',
      'Rated 7+',
      'Best rated first',
    ])
    expect(ruleChips({ kinds: ['music'], year_from: 2000, sort: 'added', limit: 100 }, () => undefined)).toEqual(['Music', 'From 2000', 'Newest added first'])
  })
})
