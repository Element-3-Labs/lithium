import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { artistGroups, matchingArtists, wantedMatches, type ArtistGroup } from './wanted'

const album = (id: number, artist: string | null, extra: Partial<Schemas['WantedEntry']> = {}) =>
  ({ id, kind: 'album', title: `Album ${id}`, artist, year: 2000 + id, poster_url: `/cover/${id}`, artist_item_id: null, artist_poster_url: null, ...extra }) as Schemas['WantedEntry']
const followed = (id: number, name: string, extra: Partial<Schemas['MonitoredArtist']> = {}) =>
  ({ id, name, mbid: `mb-${id}`, library_id: 1, monitor: 'future', added_at: '', checked_at: null, item_id: null, poster_url: null, ...extra }) as Schemas['MonitoredArtist']

describe('artistGroups', () => {
  it('groups albums by artist, whatever the case, with monitored artists alongside, by name', () => {
    const groups = artistGroups([album(1, 'Justice'), album(2, 'justice'), album(3, 'Air')], [followed(1, 'Justice'), followed(2, 'Daft Punk', { item_id: 7, poster_url: '/p/7' })])
    expect(groups.map((g) => [g.name, g.albums.length, !!g.monitored])).toEqual([
      ['Air', 1, false],
      ['Daft Punk', 0, true],
      ['Justice', 2, true],
    ])
    expect(groups[1]).toMatchObject({ itemId: 7, poster: '/p/7' })
  })

  it("uses the library artist's picture, else the newest wanted album's cover", () => {
    const [withPhoto] = artistGroups([album(1, 'Air', { artist_item_id: 4, artist_poster_url: '/p/4' })], [])
    expect(withPhoto).toMatchObject({ itemId: 4, poster: '/p/4' })
    const [cover] = artistGroups([album(1, 'Air'), album(5, 'Air'), album(9, 'Air', { poster_url: null })], [])
    expect(cover?.poster).toBe('/cover/5')
  })

  it('puts albums with no artist under Unknown artist', () => {
    expect(artistGroups([album(1, null)], [])[0]?.name).toBe('Unknown artist')
  })
})

const wantedAlbum = (title: string, artist: string) => ({ title, artist }) as ArtistGroup['albums'][number]

describe('Wanted search', () => {
  it('finds titles by title or artist, case and accents ignored', () => {
    expect(wantedMatches({ title: 'The Matrix', artist: null }, 'MAT')).toBe(true)
    expect(wantedMatches({ title: 'Amélie', artist: null }, 'amelie')).toBe(true)
    expect(wantedMatches({ title: 'Homework', artist: 'Daft Punk' }, 'daft')).toBe(true)
    expect(wantedMatches({ title: 'Heat', artist: null }, 'mat')).toBe(false)
    expect(wantedMatches({ title: 'Heat', artist: null }, '  ')).toBe(true)
  })

  it('finds artists by name with all their albums, else by one of their albums', () => {
    const groups: ArtistGroup[] = [
      { name: 'Daft Punk', albums: [wantedAlbum('Homework', 'Daft Punk'), wantedAlbum('Discovery', 'Daft Punk')] },
      { name: 'Justice', albums: [] },
    ]
    expect(matchingArtists(groups, 'punk').map((g) => [g.name, g.albums.length])).toEqual([['Daft Punk', 2]])
    expect(matchingArtists(groups, 'homework').map((g) => [g.name, g.albums.map((a) => a.title)])).toEqual([['Daft Punk', ['Homework']]])
    expect(matchingArtists(groups, 'zzz')).toEqual([])
    expect(matchingArtists(groups, '')).toBe(groups)
  })
})
