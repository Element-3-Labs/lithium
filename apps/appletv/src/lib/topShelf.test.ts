import type { RecentRow } from '@lithium/core'
import { describe, expect, it } from 'vitest'
import { SHELF_SIZE, shelfItems } from './topShelf'

const servers = [{ key: 'k1', url: 'http://10.0.0.2:8730', token: 'tok' }]
const row = (id: number, kind: string, poster: string | null = `/api/v1/items/${id}/poster`): RecentRow =>
  ({ server: 'k1', added_at: '2026-12-01', new_episodes: 0, item: { id, kind, title: `T${id}`, poster_url: poster, external_ids: {} } }) as unknown as RecentRow

describe('shelfItems', () => {
  it('keeps videos with a poster, fetched from their server with its token, linking to their page', () => {
    const [movie, ...rest] = shelfItems([row(1, 'movie'), row(2, 'album'), row(3, 'show', null), row(4, 'show')], servers)
    expect(rest.map((i) => i.title)).toEqual(['T4'])
    expect(movie).toEqual({
      title: 'T1',
      image: 'http://10.0.0.2:8730/api/v1/items/1/poster?width=800',
      headers: { Accept: 'image/jpeg,image/*', Authorization: 'Bearer tok' },
      open: 'lithium://title/s-k1-1',
      play: 'lithium://title/s-k1-1?do=play',
    })
  })

  it('asks for the poster without its ThumbHash', () => {
    expect(shelfItems([row(1, 'movie', '/api/v1/items/1/images/poster?v=3&h=3OcRJYB4')], servers)[0]!.image).toBe('http://10.0.0.2:8730/api/v1/items/1/images/poster?v=3&width=800')
  })

  it("sends no token with a provider's poster, and skips a server it doesn't know", () => {
    const tmdb = row(5, 'movie', 'https://image.tmdb.org/t/p/w500/x.jpg')
    expect(shelfItems([tmdb], servers)[0]!.headers).toEqual({ Accept: 'image/jpeg,image/*' })
    expect(shelfItems([{ ...row(6, 'movie'), server: 'other' }], servers)).toEqual([])
  })

  it(`stops at ${SHELF_SIZE}`, () => {
    expect(shelfItems(Array.from({ length: 30 }, (_, i) => row(i + 1, 'movie')), servers)).toHaveLength(SHELF_SIZE)
  })
})
