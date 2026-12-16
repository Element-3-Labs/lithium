import { describe, expect, it } from 'vitest'
import { CAR_ROOT, carId, carItem, carNumber, carRef } from '../src/car'

describe('car', () => {
  it('reads the ids it makes', () => {
    expect(carRef(carId('album', 12))).toEqual({ kind: 'album', key: '12' })
    expect(carRef('suggested:genre:Rock')).toEqual({ kind: 'suggested', key: 'genre:Rock' })
    expect(carRef('equalizer:bass-boost')).toEqual({ kind: 'equalizer', key: 'bass-boost' })
    expect(carRef('queue')).toBeNull()
    expect(carRef('recent')).toBeNull()
    expect(carRef('album:')).toBeNull()
    expect(carRef('show:3')).toBeNull()
    expect(carNumber('playlist:7', 'playlist')).toBe(7)
    expect(carNumber('playlist:7', 'album')).toBeNull()
    expect(carNumber('playlist:x', 'playlist')).toBeNull()
  })

  it('lists the root as browsable lists', () => {
    expect(CAR_ROOT.map((n) => n.id)).toEqual(['recent', 'playlists', 'artists', 'radios'])
    expect(CAR_ROOT.every((n) => n.browsable && !n.playable)).toBe(true)
  })

  it('opens artists and plays the rest', () => {
    const art = (p: string) => `https://s${p}`
    expect(carItem({ id: 1, kind: 'artist', title: 'Nina', poster_url: '/a.jpg' }, art)).toEqual({ id: 'artist:1', title: 'Nina', artwork: 'https://s/a.jpg', browsable: true, playable: false })
    expect(carItem({ id: 2, kind: 'album', title: 'Blue', year: 1971, show_title: 'Joni' }, art)).toMatchObject({ id: 'album:2', subtitle: 'Joni · 1971', playable: true, browsable: false })
    expect(carItem({ id: 3, kind: 'mix', title: 'Calm' }, art)).toMatchObject({ id: 'mix:3', subtitle: 'Radio', playable: true })
    expect(carItem({ id: 4, kind: 'station', title: 'FIP' }, art)).toMatchObject({ id: 'station:4', playable: true })
  })
})
