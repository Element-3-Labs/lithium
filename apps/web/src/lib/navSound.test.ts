import { expect, it, vi } from 'vitest'

const param = { setValueAtTime() {}, exponentialRampToValueAtTime() {} }
const node = { connect: () => node, disconnect() {}, start() {}, stop() {}, frequency: param, gain: param }
const made: FakeContext[] = []
class FakeContext {
  state = 'running'
  currentTime = 0
  constructor() {
    made.push(this)
  }
  createOscillator = () => node
  createGain = () => node
  resume = async () => void (this.state = 'running')
  suspend = async () => void (this.state = 'suspended')
}

it('the tick’s audio context sleeps 30 s after the last tick, and wakes with the next', () => {
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeContext)
  return import('./navSound').then(({ tick }) => {
    vi.advanceTimersByTime(100)
    tick()
    vi.advanceTimersByTime(20_000)
    tick()
    vi.advanceTimersByTime(20_000)
    expect(made[0]?.state).toBe('running')
    vi.advanceTimersByTime(11_000)
    expect(made[0]?.state).toBe('suspended')
    tick()
    expect(made[0]?.state).toBe('running')
    expect(made).toHaveLength(1)
  })
})
