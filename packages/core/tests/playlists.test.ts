import { describe, expect, it } from 'vitest'
import { accepts, can, mediaKind } from '../src/playlists'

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
