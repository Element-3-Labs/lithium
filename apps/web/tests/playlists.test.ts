import { describe, expect, it } from 'vitest'
import { ruleChips } from '@/components/playlists/RuleEditor'
import { accepts, can, mediaKind } from '@/lib/playlists'

describe('playlists', () => {
  it('ranks roles: each includes the ones below it', () => {
    expect(can('edit', 'add')).toBe(true)
    expect(can('add', 'edit')).toBe(false)
    expect(can('owner', 'manage')).toBe(true)
    expect(can('view', 'view')).toBe(true)
  })
  it('counts containers as what they hold', () => {
    expect(mediaKind('album')).toBe('music')
    expect(mediaKind('season')).toBe('episode')
    expect(mediaKind('movie')).toBe('movie')
    expect(mediaKind('person')).toBe(null)
  })
  it('takes an item when the role may add and the kind is allowed', () => {
    const musicOnly = { kind: 'manual', role: 'add', allowed_kinds: ['music'] }
    expect(accepts(musicOnly, 'artist')).toBe(true)
    expect(accepts(musicOnly, 'movie')).toBe(false)
    expect(accepts({ ...musicOnly, role: 'view' }, 'track')).toBe(false)
    expect(accepts({ kind: 'manual', role: 'owner', allowed_kinds: null }, 'show')).toBe(true)
    expect(accepts({ kind: 'smart', role: 'owner', allowed_kinds: null }, 'movie')).toBe(false)
  })
})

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
