import type { Entry } from '@lithium/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-router', () => ({ router: { push: () => {} } }))
vi.mock('./storage', () => ({ storage: { get: async () => null, set: async () => {}, remove: async () => {} } }))
const { casting, castReport, livePosition, playsQueue, speakerQueue } = await import('./cast')

const entry = (id: number, more: Partial<Entry> = {}, kind = 'track'): Entry => ({ key: `k${id}`, server: 's', item: { id, title: `T${id}`, kind } as Entry['item'], ...more })

describe('speakerQueue', () => {
  it('keeps this server’s tracks, without previews or videos, at the current one', () => {
    const entries = [entry(1), entry(2, { server: 'other' }), entry(3, { preview: { url: 'u', ref: 'r' } }), entry(4, {}, 'video'), entry(5), entry(6)]
    const tracks = speakerQueue('s', { entries, index: 4 })
    expect(tracks?.entries.map((e) => e.item.id)).toEqual([1, 5, 6])
    expect(tracks?.index).toBe(1)
  })
  it('has nothing when the current entry can’t go', () => {
    expect(speakerQueue('s', { entries: [entry(1), entry(2, { preview: { url: 'u', ref: 'r' } })], index: 1 })).toBeUndefined()
  })
  it('sends at most 500 tracks, from the current one on (near the end, some before it)', () => {
    const entries = Array.from({ length: 700 }, (_, n) => entry(n))
    const tracks = speakerQueue('s', { entries, index: 650 })!
    expect(tracks.entries).toHaveLength(500)
    expect(tracks.entries[tracks.index]!.item.id).toBe(650)
    expect(speakerQueue('s', { entries, index: 10 })!.index).toBe(0)
  })
})

describe('livePosition', () => {
  it('moves on while playing, up to the end, and stays while paused', () => {
    expect(livePosition({ position: 10, duration: 100, paused: false }, 1000, 4000)).toBe(13)
    expect(livePosition({ position: 99, duration: 100, paused: false }, 0, 5000)).toBe(100)
    expect(livePosition({ position: 10, duration: 100, paused: true }, 0, 5000)).toBe(10)
  })
})

describe('playsQueue', () => {
  it('offers speakers and DLNA TVs other than this one', () => {
    const r = (kind: 'tv' | 'speaker' | 'dlna', this_device = false) => ({ id: 1, name: 'x', kind, this_device })
    expect([r('speaker'), r('dlna'), r('tv'), r('speaker', true)].map(playsQueue)).toEqual([true, true, false, false])
  })
})

describe('castReport', () => {
  const state = { grant: 'g', paused: false, position: 5, duration: 200, volume: 1 }
  beforeEach(() => casting.set({ api: {} as never, receiver: { id: 4, name: 'Kitchen' }, item: entry(1).item, queue: { entries: [entry(1), entry(2)], index: 0 }, state: null, heard: 0 }))

  it('follows the speaker’s state and its place in the queue', () => {
    castReport({ receiver: 4, index: 1, state }, 50)
    expect(casting.get()).toMatchObject({ item: { id: 2 }, queue: { index: 1 }, state, heard: 50 })
  })
  it('ignores another receiver’s report', () => {
    castReport({ receiver: 9, state }, 50)
    expect(casting.get()?.state).toBeNull()
  })
  it('ends the cast when the speaker stopped', () => {
    castReport({ receiver: 4, state: { ...state, stopped: true } })
    expect(casting.get()).toBeNull()
  })
})
