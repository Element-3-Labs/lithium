import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FLAT } from '@lithium/core'

vi.mock('./servers', () => ({ api: () => ({}) }))
vi.mock('./userSync', () => ({ synced: { subscribe: () => () => {} } }))

/** A Web Audio stand-in that records what connects to what. */
type Node = { kind: string; to: Node[]; connect(n: Node): Node; gain: { value: number; setTargetAtTime(v: number): void }; frequency: { value: number }; Q: { value: number }; type: string; fftSize: number; getFloatTimeDomainData(a: Float32Array): void }
const made: Node[] = []
function node(kind: string): Node {
  const n: Node = {
    kind,
    to: [],
    connect: (other) => (n.to.push(other), other),
    gain: { value: 1, setTargetAtTime: (v) => void (n.gain.value = v) },
    frequency: { value: 0 },
    Q: { value: 0 },
    type: '',
    fftSize: 0,
    getFloatTimeDomainData: (a) => a.fill(0.5),
  }
  made.push(n)
  return n
}
const destination = node('destination')
let context: FakeContext
class FakeContext {
  state = 'running'
  changed = () => {}
  constructor() {
    context = this
  }
  currentTime = 0
  destination = destination
  addEventListener(_: string, listener: () => void) {
    this.changed = listener
  }
  set(state: string) {
    this.state = state
    this.changed()
  }
  resume = async () => this.set('running')
  suspend = async () => this.set('suspended')
  createMediaElementSource = () => node('source')
  createGain = () => node('gain')
  createBiquadFilter = () => node('filter')
  createAnalyser = () => node('analyser')
}
beforeAll(() => void Object.assign(globalThis, { AudioContext: FakeContext }))

const { applyCurve, attached, bassLevel, listenBass, setVolume, volumeOf, wakeAudio } = await import('./equalizer')
const audio = () => Object.assign(document.createElement('audio'), { volume: 0.4 })
/** Every node `from` reaches. */
const reach = (from: Node, seen = new Set<Node>()): Set<Node> => (from.to.forEach((n) => !seen.has(n) && (seen.add(n), reach(n, seen))), seen)

describe('equalizer graph', () => {
  it('a flat curve leaves an element that was never routed alone', () => {
    const element = audio()
    applyCurve(element, FLAT)
    expect(attached(element)).toBe(false)
    expect(bassLevel(element)).toBeNull()
  })

  it('listening to the bass routes flat, keeps the volume, and the analyser is never heard', () => {
    const element = audio()
    const before = made.length
    expect(listenBass(element)).toBe(true)
    expect(attached(element)).toBe(true)
    const mine = made.slice(before)
    const source = mine.find((n) => n.kind === 'source')!
    const analyser = mine.find((n) => n.kind === 'analyser')!
    // The path to the speakers is there, the analyser is on it but leads nowhere.
    expect(reach(source).has(destination)).toBe(true)
    expect(reach(source).has(analyser)).toBe(true)
    expect(analyser.to).toEqual([])
    expect(mine.filter((n) => n.kind === 'filter').every((f) => f.gain.value === 0 || f.type === 'lowpass')).toBe(true)
    // The volume moved to the chain, the element's own at 1.
    expect(volumeOf(element)).toBe(0.4)
    expect(element.volume).toBe(1)
    expect(bassLevel(element)).toBeCloseTo(0.5)
    // A second call builds nothing more.
    const count = made.length
    listenBass(element)
    expect(made.length).toBe(count)
  })

  it('a fade sets a routed element through its chain, an unrouted one directly', () => {
    const routed = audio()
    listenBass(routed)
    setVolume(routed, 0.1)
    expect(volumeOf(routed)).toBe(0.1)
    expect(routed.volume).toBe(1)
    const plain = audio()
    setVolume(plain, 0.2)
    expect(plain.volume).toBeCloseTo(0.2)
    expect(volumeOf(plain)).toBeCloseTo(0.2)
  })
})

describe('the audio context rests while nothing plays', () => {
  let element: HTMLAudioElement
  let paused = true
  beforeEach(() => {
    vi.useFakeTimers()
    element = audio()
    Object.defineProperty(element, 'paused', { get: () => paused })
    document.body.append(element)
    listenBass(element)
    wakeAudio()
  })
  afterEach(() => {
    element.remove()
    paused = true
    vi.useRealTimers()
  })
  const play = () => {
    paused = false
    element.dispatchEvent(new Event('play'))
  }

  it('stays awake while a song plays, sleeps after it, and wakes with the next', () => {
    play()
    vi.advanceTimersByTime(60_000)
    expect(context.state).toBe('running')
    paused = true
    vi.advanceTimersByTime(10_000)
    expect(context.state).toBe('suspended')
    play()
    expect(context.state).toBe('running')
  })

  it('a click that plays nothing lets it sleep again', () => {
    vi.advanceTimersByTime(10_000)
    wakeAudio()
    expect(context.state).toBe('running')
    vi.advanceTimersByTime(10_000)
    expect(context.state).toBe('suspended')
  })

  it('stopped by the system while a song plays, it comes back at once', () => {
    play()
    context.set('interrupted')
    expect(context.state).toBe('running')
  })
})
