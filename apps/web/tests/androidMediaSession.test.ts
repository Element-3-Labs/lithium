import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type AndroidSessionPlugin, createAndroidMirror, type NowPlaying } from '@/lib/mediaSession'

const song = (over: Partial<NowPlaying> = {}): NowPlaying => ({
  title: 'One More Time',
  artist: 'Daft Punk',
  album: 'Discovery',
  paused: false,
  position: 40,
  duration: 300,
  toggle: vi.fn(),
  seek: vi.fn(),
  previous: vi.fn(),
  ...over,
})

/** A stand-in for the Android app's MediaSessionPlugin: records calls, and presses its buttons. */
function fakePlugin() {
  let press: (event: { action: MediaSessionAction; seekTime?: number }) => void = () => {}
  const plugin = {
    update: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    requestPermissions: vi.fn(async () => ({})),
    addListener: vi.fn(async (_event: 'action', listener: typeof press) => {
      press = listener
      return { remove: async () => {} }
    }),
  }
  return { plugin: plugin as unknown as AndroidSessionPlugin & typeof plugin, press: (action: MediaSessionAction, seekTime?: number) => press({ action, seekTime }) }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

describe('the Android media notification', () => {
  it('shows a song with its controls, and asks for notifications once', () => {
    const { plugin } = fakePlugin()
    const mirror = createAndroidMirror(plugin)
    mirror.show(song({ next: vi.fn() }), 'data:image/jpeg;base64,AA', 1000)
    expect(plugin.update).toHaveBeenCalledWith({
      title: 'One More Time',
      artist: 'Daft Punk',
      album: 'Discovery',
      artwork: 'data:image/jpeg;base64,AA',
      playing: true,
      position: 40,
      duration: 300,
      actions: ['seekto', 'nexttrack', 'previoustrack'],
    })
    expect(plugin.requestPermissions).toHaveBeenCalledOnce()
    createAndroidMirror(plugin).show(song(), null, 1000)
    expect(plugin.requestPermissions).toHaveBeenCalledOnce()
  })

  it('updates on pause and on a seek, not as the position moves on', () => {
    const { plugin } = fakePlugin()
    const mirror = createAndroidMirror(plugin)
    mirror.show(song(), null, 0)
    mirror.show(song({ position: 41 }), null, 1000)
    mirror.show(song({ position: 45 }), null, 5000)
    expect(plugin.update).toHaveBeenCalledTimes(1)
    mirror.show(song({ position: 45, paused: true }), null, 5100)
    expect(plugin.update).toHaveBeenLastCalledWith(expect.objectContaining({ playing: false, position: 45 }))
    mirror.show(song({ position: 200, paused: true }), null, 6000)
    expect(plugin.update).toHaveBeenCalledTimes(3)
    expect(plugin.update).toHaveBeenLastCalledWith(expect.objectContaining({ position: 200 }))
  })

  it('its buttons play, pause, skip and seek the player', () => {
    const { plugin, press } = fakePlugin()
    const mirror = createAndroidMirror(plugin)
    const playing = song({ next: vi.fn() })
    mirror.show(playing, null)
    press('pause')
    expect(playing.toggle).toHaveBeenCalledOnce()
    press('nexttrack')
    expect(playing.next).toHaveBeenCalledOnce()
    press('seekto', 120)
    expect(playing.seek).toHaveBeenCalledWith(120)
    const paused = song({ paused: true })
    mirror.show(paused, null)
    press('play')
    expect(paused.toggle).toHaveBeenCalledOnce()
  })

  it('a live station offers no seeking', () => {
    const { plugin } = fakePlugin()
    createAndroidMirror(plugin).show(song({ seek: undefined, previous: undefined, duration: Infinity, position: 1234 }), null)
    expect(plugin.update).toHaveBeenCalledWith(expect.objectContaining({ position: 0, duration: 0, actions: [] }))
  })

  it('stops once nothing plays for a while, not between two songs', () => {
    const { plugin, press } = fakePlugin()
    const mirror = createAndroidMirror(plugin, 10_000)
    const first = song()
    mirror.show(first, null)
    mirror.leave()
    press('pause')
    expect(first.toggle).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5000)
    mirror.show(song({ title: 'Aerodynamic' }), null)
    vi.advanceTimersByTime(20_000)
    expect(plugin.stop).not.toHaveBeenCalled()
    mirror.leave()
    vi.advanceTimersByTime(10_000)
    expect(plugin.stop).toHaveBeenCalledOnce()
  })
})
