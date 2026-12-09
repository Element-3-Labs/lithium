import { describe, expect, it } from 'vitest'
import { discordUpdate, shownAs } from './discordPresence'
import type { NowPlaying } from './mediaSession'

const song = (over: Partial<NowPlaying> = {}): NowPlaying => ({
  title: 'Teardrop',
  artist: 'Massive Attack',
  album: 'Mezzanine',
  poster: '/api/v1/images/12?token=secret',
  server: 'http://192.168.1.2:8730',
  kind: 'music',
  paused: false,
  position: 30,
  duration: 330,
  toggle: () => {},
  ...over,
})

describe('discordUpdate', () => {
  it('shows a playing song, its position as of now', () => {
    expect(discordUpdate({ now: song(), at: 1_000 }, 3_000)).toEqual({ title: 'Teardrop', artist: 'Massive Attack', album: 'Mezzanine', duration: 330, position: 32, paused: false, cover: null })
  })

  it('shows nothing for a video, a paused song or nothing playing', () => {
    expect(discordUpdate({ now: song({ kind: 'video' }), at: 0 }, 0)).toBeNull()
    expect(discordUpdate({ now: song({ kind: undefined }), at: 0 }, 0)).toBeNull()
    expect(discordUpdate({ now: song({ paused: true }), at: 0 }, 0)).toBeNull()
    expect(discordUpdate(null, 0)).toBeNull()
  })

  it('never sends the server’s artwork address', () => {
    expect(JSON.stringify(discordUpdate({ now: song(), at: 0 }, 0))).not.toMatch(/192\.168|token|images/)
  })

  it('a live stream or an unknown length has no duration', () => {
    expect(discordUpdate({ now: song({ duration: Infinity }), at: 0 }, 0)?.duration).toBe(0)
    expect(discordUpdate({ now: song({ duration: NaN }), at: 0 }, 0)?.duration).toBe(0)
  })

  it('takes the artist line when the artist isn’t apart', () => {
    expect(discordUpdate({ now: song({ artist: undefined, subtitle: 'Massive Attack · Mezzanine', album: undefined }), at: 0 }, 0)).toMatchObject({ artist: 'Massive Attack · Mezzanine', album: null })
  })
})

describe('shownAs', () => {
  it('is the same while the song plays on, and changes on a seek or another song', () => {
    const at = (ms: number, now = song()) => shownAs(discordUpdate({ now, at: 0 }, ms), ms)
    expect(at(5_000)).toBe(at(0))
    expect(shownAs(discordUpdate({ now: song({ position: 120 }), at: 0 }, 0), 0)).not.toBe(at(0))
    expect(at(0, song({ title: 'Angel' }))).not.toBe(at(0))
    expect(shownAs(null, 0)).toBeNull()
  })
})
