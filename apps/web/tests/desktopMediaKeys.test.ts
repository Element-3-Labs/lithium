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
    const now = playing(false)
    desktopKey(now, 'next')
    desktopKey(now, 'previous')
    desktopKey(now, 'seek', 95)
    expect(now.next).toHaveBeenCalledOnce()
    expect(now.previous).toHaveBeenCalledOnce()
    expect(now.seek).toHaveBeenCalledWith(95)
  })
})
