import { describe, expect, it, vi } from 'vitest'
import { actionHandlers, applyMediaSession, type NowPlaying, previous } from '@/lib/mediaSession'
import { isSquare, splitGenres, stationProblem } from '@/lib/radio'

const live = (over: Partial<NowPlaying> = {}): NowPlaying => ({ title: 'Jazz FM', paused: false, position: 0, duration: Infinity, toggle: vi.fn(), ...over })

describe('a live station', () => {
  it('offers no seeking to the system, and no time bar', () => {
    const handlers = actionHandlers(live())
    expect(handlers.seekto).toBeNull()
    expect(handlers.seekbackward).toBeNull()
    expect(handlers.seekforward).toBeNull()
    const session = { playbackState: 'none', setActionHandler: vi.fn(), setPositionState: vi.fn() }
    applyMediaSession(session as unknown as MediaSession, live())
    expect(session.setPositionState).toHaveBeenCalledWith(undefined)
  })

  it('previous goes to the station before, never "restarts"', () => {
    const before = vi.fn()
    previous(live({ position: 120, previous: before }))
    expect(before).toHaveBeenCalledOnce()
  })
})

describe('station helpers', () => {
  it('says why a station can’t play', () => {
    expect(stationProblem('http://x/live', 'https:')).toMatch(/only streams over http/)
    expect(stationProblem('https://x/live', 'https:')).toBe('This station can’t play right now.')
    expect(stationProblem('http://x/live', 'http:')).toBe('This station can’t play right now.')
  })

  it('reads typed genres', () => {
    expect(splitGenres(' jazz, smooth jazz ,, ')).toEqual(['jazz', 'smooth jazz'])
  })
})

describe('a station logo', () => {
  it('is square, give or take 1%', () => {
    expect(isSquare(512, 512)).toBe(true)
    expect(isSquare(1000, 990)).toBe(true)
    expect(isSquare(1000, 989)).toBe(false)
    expect(isSquare(300, 200)).toBe(false)
  })
})
