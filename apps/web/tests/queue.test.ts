import type { Schemas } from '@lithium/api-client'
import { afterEach, describe, expect, it } from 'vitest'
import { addToQueue, type Entry, isCurrent, isMusic, notePosition, persistQueue, playerToggle, playNow, queue, step, stop, toEntries } from '../src/lib/queue'

const item = (id: number, kind: Schemas['Item']['kind'] = 'track') => ({ id, title: `T${id}`, kind }) as Schemas['Item']
const entries = (...ids: number[]): Entry[] => toEntries('a', ids.map((id) => item(id)))

afterEach(() => {
  stop()
  playerToggle.current = null
})

describe('queue store', () => {
  it('plays from an entry; the current one toggles pause instead', () => {
    const list = entries(1, 2, 3)
    playNow(list, 1)
    expect(queue.get()).toMatchObject({ index: 1, paused: false })
    let toggled = 0
    playerToggle.current = () => toggled++
    playNow(entries(2), 0)
    expect(toggled).toBe(1)
    expect(isCurrent(queue.get(), list[1]!)).toBe(true)
  })

  it('steps through and stops at the ends', () => {
    playNow(entries(1, 2), 0)
    expect(step(1)).toBe(true)
    expect(step(1)).toBe(false)
    expect(queue.get()!.index).toBe(1)
    addToQueue(entries(3))
    expect(step(1)).toBe(true)
  })

  it('knows music from the rest', () => {
    expect(isMusic('album')).toBe(true)
    expect(isMusic('video')).toBe(false)
  })
})

describe('persistQueue', () => {
  it('saves where the song is when the app is put away, without a pagehide (iOS)', () => {
    const unpersist = persistQueue()
    const list = entries(1, 2)
    playNow(list, 0)
    const saved = () => JSON.parse(localStorage.getItem('lithium-queue') ?? 'null')?.position?.seconds
    notePosition(list[0]!.key, 5)
    // Saved at most every 2 s while it plays.
    notePosition(list[0]!.key, 6.5)
    expect(saved()).toBe(5)
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(saved()).toBe(6.5)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    unpersist()
  })
})
