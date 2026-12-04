import { describe, expect, it, vi } from 'vitest'
import { desktopKey, type NowPlaying } from '../src/lib/mediaSession'

const playing = (paused: boolean): NowPlaying => ({ title: 'Song', paused, position: 30, duration: 200, toggle: vi.fn(), seek: vi.fn(), next: vi.fn(), previous: vi.fn() })

describe('the Mac’s media keys in the desktop app', () => {
  it('play and pause only toggle when they change something', () => {
    const paused = playing(true)
    desktopKey(paused, 'pause', 0, 1_000)
    expect(paused.toggle).not.toHaveBeenCalled()
    desktopKey(paused, 'play', 0, 2_000)
    expect(paused.toggle).toHaveBeenCalledOnce()
    const on = playing(false)
    desktopKey(on, 'play', 0, 3_000)
    desktopKey(on, 'toggle', 0, 4_000)
    expect(on.toggle).toHaveBeenCalledOnce()
  })
  it('one press reported by both the Mac and the web view acts once', () => {
    const now = playing(false)
    desktopKey(now, 'pause', 0, 50_000)
    desktopKey(now, 'toggle', 0, 50_050)
    expect(now.toggle).toHaveBeenCalledOnce()
  })
  it('the same key twice at once is one press', () => {
    const now = playing(false)
    desktopKey(now, 'toggle', 0, 10_000)
    desktopKey(now, 'toggle', 0, 10_100)
    expect(now.toggle).toHaveBeenCalledOnce()
    desktopKey(now, 'toggle', 0, 11_000)
    expect(now.toggle).toHaveBeenCalledTimes(2)
  })
  it('skips and seeks', () => {
    const now = { ...playing(false), position: 2 }
    desktopKey(now, 'next', 0, 20_000)
    desktopKey(now, 'previous', 0, 21_000)
    desktopKey(now, 'seek', 95, 22_000)
    expect(now.next).toHaveBeenCalledOnce()
    expect(now.previous).toHaveBeenCalledOnce()
    expect(now.seek).toHaveBeenCalledWith(95)
  })
  it('previous restarts the song once it has played a little, or on the first song', () => {
    const into = playing(false)
    desktopKey(into, 'previous', 0, 30_000)
    expect(into.seek).toHaveBeenCalledWith(0)
    expect(into.previous).not.toHaveBeenCalled()
    // Pressed again right after (the position still shows the old time): the song before.
    desktopKey(into, 'previous', 0, 31_000)
    expect(into.previous).toHaveBeenCalledOnce()
    const first = { ...playing(false), position: 1, previous: undefined }
    desktopKey(first, 'previous', 0, 40_000)
    expect(first.seek).toHaveBeenCalledWith(0)
  })
})
