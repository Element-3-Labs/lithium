import { describe, expect, it, vi } from 'vitest'
import { desktopKey, type NowPlaying } from '../src/lib/mediaSession'

const playing = (paused: boolean): NowPlaying => ({ title: 'Song', paused, position: 30, duration: 200, toggle: vi.fn(), seek: vi.fn(), next: vi.fn(), previous: vi.fn() })

describe('the Mac’s media keys in the desktop app', () => {
  it('play and pause only toggle when they change something', () => {
    const paused = playing(true)
    desktopKey(paused, 'pause')
    expect(paused.toggle).not.toHaveBeenCalled()
    desktopKey(paused, 'play')
    expect(paused.toggle).toHaveBeenCalledOnce()
    const on = playing(false)
    desktopKey(on, 'play')
    desktopKey(on, 'toggle')
    expect(on.toggle).toHaveBeenCalledOnce()
  })
  it('skips and seeks', () => {
    const now = { ...playing(false), position: 2 }
    desktopKey(now, 'next')
    desktopKey(now, 'previous')
    desktopKey(now, 'seek', 95)
    expect(now.next).toHaveBeenCalledOnce()
    expect(now.previous).toHaveBeenCalledOnce()
    expect(now.seek).toHaveBeenCalledWith(95)
  })
  it('previous restarts the song once it has played a little, or on the first song', () => {
    const into = playing(false)
    desktopKey(into, 'previous')
    expect(into.seek).toHaveBeenCalledWith(0)
    expect(into.previous).not.toHaveBeenCalled()
    // Pressed again right after (the position still shows the old time): the song before.
    desktopKey(into, 'previous')
    expect(into.previous).toHaveBeenCalledOnce()
    const first = { ...playing(false), position: 1, previous: undefined }
    desktopKey(first, 'previous')
    expect(first.seek).toHaveBeenCalledWith(0)
  })
})
