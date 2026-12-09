import { describe, expect, it } from 'vitest'
import { allowedByDefault, casting, control, deviceState, livePosition, progressSaver, REPORT_EVERY, reportDue, speakerQueue, stopCasting } from '../src/lib/cast'

describe('drivers', () => {
  it('sends the remote’s commands to the active driver, and stop closes the cast', async () => {
    const sent: unknown[] = []
    const driver = { send: async (c: unknown) => void sent.push(c), stop: async () => void sent.push('stop'), reports: false }
    casting.set({ kind: 'airplay', server: 's', receiver: { id: null, name: 'AirPlay' }, item: { id: 1, kind: 'movie', title: 'M' }, state: null, heard: 0, driver })
    await control({ action: 'pause' })
    deviceState(driver, { position: 5, duration: 60, paused: true, volume: 1 })
    expect(casting.get()?.state?.position).toBe(5)
    await stopCasting()
    expect(sent).toEqual([{ action: 'pause' }, 'stop'])
    expect(casting.get()).toBeNull()
  })

  it('saves progress every 10 seconds, on pause and play, and at the end', () => {
    let now = 0
    const saved: number[] = []
    const save = progressSaver((position) => saved.push(position), () => now)
    save({ position: 1, duration: 60, paused: false })
    now = 5000
    save({ position: 6, duration: 60, paused: false })
    now = 10_000
    save({ position: 11, duration: 60, paused: false })
    now = 11_000
    save({ position: 12, duration: 60, paused: true })
    save({ position: 12, duration: 60, paused: true }, true)
    save({ position: 0, duration: 0, paused: true }, true)
    expect(saved).toEqual([1, 11, 12, 12])
  })
})

describe('casting', () => {
  it('lets TV and desktop apps receive by default, browsers only when the person allows it', () => {
    expect(allowedByDefault(null, true)).toBe(true)
    expect(allowedByDefault(null, false)).toBe(false)
    expect(allowedByDefault('true', false)).toBe(true)
    expect(allowedByDefault('false', true)).toBe(false)
  })
  it('reports state every 2 seconds, and at once on a change', () => {
    expect(reportDue(0, REPORT_EVERY - 1, false)).toBe(false)
    expect(reportDue(0, REPORT_EVERY, false)).toBe(true)
    expect(reportDue(0, 1, true)).toBe(true)
  })
})

describe('the remote', () => {
  it('moves the reported position on while playing, not while paused, and not past the end', () => {
    const state = { position: 10, duration: 60, paused: false }
    expect(livePosition(state, 1000, 3000)).toBe(12)
    expect(livePosition({ ...state, paused: true }, 1000, 3000)).toBe(10)
    expect(livePosition(state, 0, 100_000)).toBe(60)
  })
})

describe('a queue for a speaker', () => {
  const entry = (id: number, kind = 'track', server = 's') => ({ key: `k${id}`, server, item: { id, kind, title: `T${id}` } }) as unknown as Parameters<typeof speakerQueue>[1]['entries'][number]
  it('keeps this server’s tracks, and where the playing one is', () => {
    const entries = [entry(1), entry(2, 'video'), entry(3, 'track', 'other'), entry(4), entry(5)]
    const queue = speakerQueue('s', { entries, index: 3 }, { id: 4, kind: 'track', title: 'T4' })
    expect(queue?.entries.map((e) => e.item.id)).toEqual([1, 4, 5])
    expect(queue?.index).toBe(1)
    // Not the playing track: nothing to hand over.
    expect(speakerQueue('s', { entries, index: 3 }, { id: 5, kind: 'track', title: 'T5' })).toBeUndefined()
  })

  it('sends at most 500 tracks, from the playing one on', () => {
    const entries = Array.from({ length: 800 }, (_, n) => entry(n + 1))
    const queue = speakerQueue('s', { entries, index: 600 }, { id: 601, kind: 'track', title: 'T601' })
    expect(queue?.entries.length).toBe(500)
    expect(queue?.entries[queue!.index]?.item.id).toBe(601)
  })
})
