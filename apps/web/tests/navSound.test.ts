import { afterEach, describe, expect, it, vi } from 'vitest'
import { setNavSound, tick } from '../src/lib/navSound'

describe('navigation sound', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('ticks when on, at most once every 30 ms, and not when off', () => {
    const started: number[] = []
    const node = () => ({ connect: (next: unknown) => next, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start: (at: number) => started.push(at), stop() {}, type: '' })
    vi.stubGlobal('AudioContext', class { currentTime = 0; state = 'running'; destination = {}; createOscillator = node; createGain = node; resume() {} })
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    setNavSound(false)
    tick()
    expect(started).toHaveLength(0)
    setNavSound(true) // ticks once to let the person hear it
    now += 100
    tick()
    now += 10
    tick() // a held arrow key: not stacked
    expect(started).toHaveLength(2)
  })

  it('waits for a sleeping context, and drops the tick when it wakes too late', async () => {
    vi.resetModules()
    const { setNavSound: set, tick: play } = await import('../src/lib/navSound')
    const started: number[] = []
    let wake = () => {}
    const node = () => ({ connect: (next: unknown) => next, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start: (at: number) => started.push(at), stop() {}, type: '' })
    vi.stubGlobal('AudioContext', class {
      currentTime = 0
      state = 'suspended'
      destination = {}
      createOscillator = node
      createGain = node
      resume = () => new Promise<void>((resolve) => (wake = resolve))
    })
    let now = 1_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    set(true) // asks to wake; the context is still asleep
    expect(started).toHaveLength(0)
    now += 50
    wake()
    await Promise.resolve()
    await Promise.resolve()
    expect(started).toHaveLength(1) // woke within 120 ms: it plays
    now += 100
    play()
    now += 500
    wake()
    await Promise.resolve()
    await Promise.resolve()
    expect(started).toHaveLength(1) // woke 500 ms later: dropped
  })
})
