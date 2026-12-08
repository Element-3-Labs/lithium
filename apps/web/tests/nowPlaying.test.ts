import { describe, expect, it } from 'vitest'
import { swipeOf } from '@/hooks/useSwipe'
import { closeNowPlaying, leaveNowPlaying, nowPlaying, openNowPlaying } from '@/lib/nowPlaying'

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
