import { expect, it } from 'vitest'
import { endGlide, leaveGlide, TRACK_GLIDE, trackGlide } from '../src/trackGlide'

it('goes to the new song from where the bar was, eased, and only at another song', () => {
  expect(trackGlide('a', 1, 0.5, 0)).toEqual({ at: 0.5, moving: false })
  expect(trackGlide('a', 1, 0.8, 100)).toEqual({ at: 0.8, moving: false })
  expect(trackGlide('a', 2, 0, 200)).toEqual({ at: 0.8, moving: true })
  expect(trackGlide('a', 2, 0, 200 + TRACK_GLIDE / 4).at).toBeGreaterThan(0.6)
  expect(trackGlide('a', 2, 0, 200 + TRACK_GLIDE / 2).at).toBeCloseTo(0.4)
  expect(trackGlide('a', 2, 0, 200 + TRACK_GLIDE)).toEqual({ at: 0, moving: false })
})

it('goes on from where it is when songs are skipped fast, and lands on a song that moved on', () => {
  trackGlide('b', 1, 1, 0)
  trackGlide('b', 2, 0, 0)
  const { at } = trackGlide('b', 2, 0, TRACK_GLIDE / 2)
  expect(trackGlide('b', 3, 0, TRACK_GLIDE / 2).at).toBe(at)
  expect(trackGlide('b', 3, 0.1, 2 * TRACK_GLIDE)).toEqual({ at: 0.1, moving: false })
})

it('goes on in the bar drawn anew for the next song, not in one that comes back later', () => {
  trackGlide('c', 1, 0.6, 0)
  leaveGlide('c', 0)
  expect(trackGlide('c', 2, 0, 10)).toEqual({ at: 0.6, moving: true })
  leaveGlide('c', 20)
  expect(trackGlide('c', 3, 0, 5000)).toEqual({ at: 0, moving: false })
})

it('stops when the bar is moved by hand', () => {
  trackGlide('d', 1, 1, 0)
  trackGlide('d', 2, 0, 0)
  endGlide('d')
  expect(trackGlide('d', 2, 0.3, 10)).toEqual({ at: 0.3, moving: false })
})
