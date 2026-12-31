// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioEvent, AudioPort } from './nativeAudio'

const tick = () => new Promise((resolve) => setTimeout(resolve))

describe('a song played by the app', () => {
  let sent: string[]
  let say: (event: Partial<AudioEvent>) => void
  let bass: (event: { id: number; level: number }) => void
  let sound: (event: { id: number; levels: number[] }) => void
  let nativeBass: typeof import('./nativeAudio').nativeBass
  let nativeSound: typeof import('./nativeAudio').nativeSound
  let element: HTMLAudioElement
  let events: string[]
  beforeEach(async () => {
    sent = []
    vi.resetModules()
    const port = new Proxy({} as AudioPort, {
      get: (_, name: string) => async (options: unknown, listener?: (event: AudioEvent) => void) => {
        if (name === 'addListener' && options === 'bass') bass = listener as never
        else if (name === 'addListener' && options === 'spectrum') sound = listener as never
        else if (name === 'addListener') say = (event) => listener!({ id: 1, load: 1, turn: 0, type: 'time', ...event })
        else sent.push(`${name} ${JSON.stringify(options) ?? ''}`)
      },
    })
    window.lithiumShell = { platform: 'ios', tv: false, audio: port }
    const module = await import('./nativeAudio')
    const { playInApp } = module
    nativeBass = module.nativeBass
    nativeSound = module.nativeSound
    element = playInApp(new Audio())
    sent = []
    events = []
    for (const type of ['play', 'playing', 'pause', 'ended', 'timeupdate', 'loadedmetadata']) element.addEventListener(type, () => events.push(type))
  })

  it('is loaded once, and the web view never gets it', async () => {
    element.src = '/a.mp3'
    element.load()
    await tick()
    expect(sent).toEqual([expect.stringMatching(/^load .*"load":1.*a\.mp3/)])
    expect(element.getAttribute('src')).toBeNull()
    expect(element.hasAttribute('src')).toBe(true)
  })

  it('pauses slowly on the record: at once for the page', async () => {
    const { nativeRecord, pauseSlowly } = await import('./nativeAudio')
    element.src = '/a.mp3'
    void element.play()
    await tick()
    sent = []
    const off = nativeRecord(element)
    pauseSlowly(element)
    expect(element.paused).toBe(true)
    // Said by the app while the song slows down.
    say({ type: 'time', turn: 1, time: 5 })
    element.pause()
    off()
    await tick()
    expect(events.filter((e) => e === 'pause')).toHaveLength(1)
    expect(element.currentTime).toBe(0)
    expect(sent).toEqual(['startRecord {"id":1}', 'pause {"id":1,"turn":2,"slowly":true}', 'stopRecord {"id":1}'])
  })

  it('ignores what the app said before the last command or song', async () => {
    element.src = '/a.mp3'
    void element.play()
    await tick()
    say({ type: 'playing', turn: 1, time: 1 })
    element.pause()
    say({ type: 'playing', turn: 1 })
    expect(element.paused).toBe(true)
    element.currentTime = 30
    say({ type: 'time', turn: 2, time: 2 })
    expect(element.currentTime).toBe(30)
    element.src = '/b.mp3'
    await tick()
    say({ type: 'ready', load: 1, duration: 9 })
    expect(element.duration).toBeNaN()
  })

  it('follows a pause and a start that come from the phone', async () => {
    element.src = '/a.mp3'
    void element.play()
    await tick()
    say({ type: 'playing', turn: 1 })
    say({ type: 'paused', turn: 1, time: 5 })
    expect([element.paused, element.currentTime]).toEqual([true, 5])
    say({ type: 'playing', turn: 1 })
    expect(element.paused).toBe(false)
    say({ type: 'ended', turn: 1 })
    expect([element.paused, element.ended]).toEqual([true, true])
    expect(events).toEqual(['play', 'playing', 'pause', 'play', 'playing', 'pause', 'ended'])
  })

  it('has no length for a live station, and is let go with its src', async () => {
    element.src = '/live'
    await tick()
    say({ type: 'ready' })
    expect(element.duration).toBe(Infinity)
    element.removeAttribute('src')
    element.load()
    expect(sent.at(-1)).toBe('release {"id":1}')
  })

  it('listens to all of a song’s sound while asked, not an HLS one', async () => {
    element.src = '/a.mp3'
    await tick()
    const hearing = nativeSound(element)!
    expect(sent).toContain('startSpectrum {"id":1}')
    expect(hearing.bands()).toBeNull()
    sound({ id: 1, levels: [0.1, 0.2] })
    expect(hearing.bands()).toEqual([0.1, 0.2])
    // Another song's isn't this one's.
    sound({ id: 2, levels: [0.9, 0.9] })
    expect(hearing.bands()).toBeNull()
    hearing.stop()
    await tick()
    expect(sent.at(-1)).toBe('stopSpectrum ')
    element.src = '/a.m3u8'
    expect(nativeSound(element)).toBeNull()
  })

  it('listens to a song’s bass while asked, not an HLS one', async () => {
    element.src = '/a.mp3'
    const hearing = nativeBass(element)!
    await tick()
    expect(sent).toContain('startBass {"id":1}')
    expect(hearing.level()).toBeNull()
    bass({ id: 1, level: 0.3 })
    expect(hearing.level()).toBe(0.3)
    // Another song's bass isn't this one's.
    bass({ id: 2, level: 0.9 })
    expect(hearing.level()).toBeNull()
    hearing.stop()
    await tick()
    expect(sent.at(-1)).toBe('stopBass ')
    element.src = '/b.m3u8'
    expect(nativeBass(element)).toBeNull()
    expect(nativeBass(new Audio())).toBeNull()
  })
})
