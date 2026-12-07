import { describe, expect, it } from 'vitest'
import { swipeOf } from '@/hooks/useSwipe'
import { closeNowPlaying, leaveNowPlaying, nowPlaying, openNowPlaying } from '@/lib/nowPlaying'
import { sleepGain, sleepIn, sleepLabel, sleepsAfter } from '@/lib/sleepTimer'

describe('swipes', () => {
  it('needs the threshold and a clear axis', () => {
    expect(swipeOf(30, 0)).toBeNull()
    expect(swipeOf(-80, 10)).toBe('left')
    expect(swipeOf(80, -10)).toBe('right')
    expect(swipeOf(5, -90)).toBe('up')
    expect(swipeOf(-5, 90)).toBe('down')
    // A diagonal is neither.
    expect(swipeOf(70, 70)).toBeNull()
  })
})

describe('sleep timer', () => {
  const a = { albumId: 1 }
  it('stops after this song, or where the album ends', () => {
    expect(sleepsAfter(null, a, a)).toBe(false)
    expect(sleepsAfter(sleepIn(15), a, a)).toBe(false)
    expect(sleepsAfter({ end: 'song' }, a, a)).toBe(true)
    expect(sleepsAfter({ end: 'album' }, a, { albumId: 1 })).toBe(false)
    expect(sleepsAfter({ end: 'album' }, a, { albumId: 2 })).toBe(true)
    expect(sleepsAfter({ end: 'album' }, a, undefined)).toBe(true)
    expect(sleepsAfter({ end: 'album' }, a, { albumId: null })).toBe(true)
  })

  it('fades over the last ten seconds', () => {
    const sleep = sleepIn(1, 0)
    expect(sleepGain(sleep, 0)).toBe(1)
    expect(sleepGain(sleep, 50_000)).toBe(1)
    expect(sleepGain(sleep, 55_000)).toBe(0.5)
    expect(sleepGain(sleep, 70_000)).toBe(0)
    expect(sleepGain({ end: 'song' })).toBe(1)
  })

  it('says what is left', () => {
    expect(sleepLabel(null)).toBe('Sleep timer')
    expect(sleepLabel(sleepIn(30, 0), 60_000)).toBe('Stops in 29 min')
    expect(sleepLabel(sleepIn(1, 0), 59_000)).toBe('Stops in 1 min')
    expect(sleepLabel({ end: 'album' })).toBe('Stops after this album')
  })
})

describe('the full player and Back', () => {
  it('adds a history entry that Back takes away', async () => {
    const length = history.length
    openNowPlaying()
    expect(nowPlaying.get()).toBe(true)
    expect(history.length).toBe(length + 1)
    const popped = new Promise((resolve) => addEventListener('popstate', resolve, { once: true }))
    closeNowPlaying()
    await popped
    expect(nowPlaying.get()).toBe(false)
  })

  it('leaves without going back for a link', () => {
    openNowPlaying()
    leaveNowPlaying()
    expect(nowPlaying.get()).toBe(false)
  })
})

describe('lyrics', () => {
  it('follows the line being sung', async () => {
    const { currentLine } = await import('@/components/player/LyricsPanel')
    const lines = [{ at_ms: 1000 }, { at_ms: 4000 }, { at_ms: 9000 }]
    expect(currentLine(lines, 0)).toBe(-1)
    expect(currentLine(lines, 1000)).toBe(0)
    expect(currentLine(lines, 8999)).toBe(1)
    expect(currentLine(lines, 60_000)).toBe(2)
    expect(currentLine([], 5000)).toBe(-1)
  })
})
