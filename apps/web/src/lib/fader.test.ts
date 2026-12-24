import { afterEach, describe, expect, it, vi } from 'vitest'

const volumes = new Map<HTMLMediaElement, number>()
// A routed element: its volume lives in its chain, its own stays at 1 (WebKit ignores it).
vi.mock('./equalizer', () => ({
  volumeOf: (e: HTMLMediaElement) => volumes.get(e) ?? e.volume,
  setVolume: (e: HTMLMediaElement, v: number) => (volumes.has(e) ? (volumes.set(e, v), (e.volume = 1)) : (e.volume = v)),
}))
vi.mock('./audioPool', () => ({ giveAudio: () => {} }))
const { fadeIn, fadeOut } = await import('./fader')

afterEach(() => vi.useRealTimers())

describe('fader', () => {
  it('fades a routed song through its chain, and an unrouted one directly', () => {
    vi.useFakeTimers()
    const routed = document.createElement('audio')
    volumes.set(routed, 0.8)
    Object.defineProperty(routed, 'paused', { value: false })
    const plain = document.createElement('audio')
    plain.volume = 0.8
    Object.defineProperty(plain, 'paused', { value: false })
    fadeOut(routed, 2, () => {})
    fadeOut(plain, 2, () => {})
    vi.advanceTimersByTime(1000)
    expect(volumes.get(routed)).toBeLessThan(0.8)
    expect(volumes.get(routed)).toBeGreaterThan(0)
    expect(routed.volume).toBe(1)
    expect(plain.volume).toBeLessThan(0.8)
  })

  it('raises a routed song from silence through its chain', () => {
    vi.useFakeTimers()
    const routed = document.createElement('audio')
    volumes.set(routed, 1)
    fadeIn(routed, 1, () => 0.5)
    expect(volumes.get(routed)).toBe(0)
    vi.advanceTimersByTime(1100)
    expect(volumes.get(routed)).toBeCloseTo(0.5)
  })
})
