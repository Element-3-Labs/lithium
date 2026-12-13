import { describe, expect, it } from 'vitest'
import { pageParent, titleParent } from '../src/parents'

describe('pageParent', () => {
  it.each([
    ['/', null],
    ['/search', '/'],
    ['/music', '/'],
    ['/libraries/home/3', '/'],
    ['/people/home/9', '/'],
    ['/calendar', '/'],
    ['/discover', '/'],
    ['/discover/trending', '/discover'],
    ['/playlists', '/'],
    ['/playlists/home/4', '/playlists'],
    ['/settings', '/'],
    ['/settings/appearance', '/settings'],
    ['/server', '/'],
    ['/server/home', '/server'],
    ['/server/home/settings/email', '/server/home'],
    ['/server/home/wanted', '/server/home'],
    ['/server/home/wanted/7', '/server/home/wanted'],
  ])('%s → %s', (path, parent) => expect(pageParent(path)).toBe(parent))
})

describe('titleParent', () => {
  const item = (kind: string, parent_id: number | null = 5) => ({ kind: kind as never, parent_id, library_id: 2 })
  it('a merged episode goes to its season, a merged season to its show', () => {
    expect(titleParent('tmdb-603~2e5', item('episode'), 'home')).toBe('/title/tmdb-603~2')
    expect(titleParent('tmdb-603~2', item('season'), 'home')).toBe('/title/tmdb-603')
  })
  it('a title of one server goes to its parent item', () => {
    for (const kind of ['episode', 'season', 'album', 'track']) expect(titleParent('s-home-9', item(kind), 'home')).toBe('/title/s-home-5')
  })
  it('a top title, or one without its parent, goes to its library', () => {
    for (const kind of ['movie', 'show', 'artist', 'video']) expect(titleParent('tmdb-1', item(kind), 'home')).toBe('/libraries/home/2')
    expect(titleParent('mbid-x', item('album', null), 'home')).toBe('/libraries/home/2')
  })
})
