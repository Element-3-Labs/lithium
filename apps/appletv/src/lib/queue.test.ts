import type { ApiClient } from '@lithium/api-client'
import { type Entry, radioQueue } from '@lithium/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./storage', () => ({ storage: { get: async () => null, set: async () => {}, remove: async () => {} } }))
const { notice, playRadio, queue, refillRadio } = await import('./queue')

const track = (id: number) => ({ id, title: `Track ${id}`, kind: 'track', length: 200, poster_url: null })
const entry = (id: number): Entry => ({ key: `k${id}`, server: 's', item: track(id) as Entry['item'] })
/** An API whose `POST /radio/next` answers `found` (or fails), recording what it was asked. */
function fakeApi(found: () => Promise<object[]>) {
  const asked: unknown[] = []
  const api = {
    POST: async (_path: string, init: { body: unknown }) => {
      asked.push(init.body)
      return found().then(
        (data) => ({ data, response: { ok: true } }),
        (e: Error) => ({ error: { message: e.message }, response: { ok: false, status: 500 } }),
      )
    },
  } as unknown as ApiClient
  return { api, asked }
}
const radio = { server: 's', source: { mix: 7 }, title: 'Jazz' }

beforeEach(() => {
  queue.set(null)
  notice.set(null)
})

describe('playRadio', () => {
  it('plays the radio’s first tracks, marked as the radio', async () => {
    const { api } = fakeApi(async () => [track(1), track(2)])
    expect(await playRadio(api, 's', { mix: 7 }, 'Jazz')).toBe(true)
    expect(queue.get()?.items.map((e) => e.item.id)).toEqual([1, 2])
    expect(queue.get()?.radio).toEqual(radio)
  })

  it('says so when the radio has nothing to play, and leaves the queue', async () => {
    queue.set(radioQueue([entry(9)], radio))
    const before = queue.get()
    const { api } = fakeApi(async () => [])
    expect(await playRadio(api, 's', { seed: 3 }, 'Miles')).toBe(false)
    expect(notice.get()).toBe('Nothing to play on this radio yet.')
    expect(queue.get()).toBe(before)
  })
})

describe('refillRadio', () => {
  it('does nothing while enough tracks are left, or without a radio', async () => {
    const { api, asked } = fakeApi(async () => [track(9)])
    queue.set(radioQueue([1, 2, 3, 4, 5].map(entry), radio))
    await refillRadio(() => api)
    queue.set({ items: [entry(1)], index: 0, paused: false, repeat: 'off' })
    await refillRadio(() => api)
    expect(asked).toEqual([])
  })

  it('appends the next tracks once low, avoiding the ones played, and asks once at a time', async () => {
    const { api, asked } = fakeApi(async () => [track(10), track(11)])
    queue.set(radioQueue([1, 2, 3].map(entry), radio))
    const first = refillRadio(() => api)
    expect(refillRadio(() => api)).toBeUndefined()
    await first
    expect(asked).toEqual([{ source: { mix: 7 }, exclude: [1, 2, 3] }])
    expect(queue.get()?.items.map((e) => e.item.id)).toEqual([1, 2, 3, 10, 11])
  })

  it('moves a radio that was waiting at its end on to the first new track', async () => {
    const { api } = fakeApi(async () => [track(5)])
    queue.set({ ...radioQueue([entry(1)], radio)!, waiting: true })
    await refillRadio(() => api)
    expect(queue.get()).toMatchObject({ index: 1, paused: false, waiting: false })
  })

  it('pauses a waiting radio when the server can’t be reached', async () => {
    const { api } = fakeApi(async () => Promise.reject(new Error('down')))
    queue.set({ ...radioQueue([entry(1)], radio)!, waiting: true })
    await refillRadio(() => api)
    expect(queue.get()).toMatchObject({ index: 0, paused: true, waiting: false })
  })

  it('drops tracks of a radio that was replaced meanwhile', async () => {
    const { api } = fakeApi(async () => [track(5)])
    queue.set(radioQueue([entry(1)], radio))
    const asking = refillRadio(() => api)
    queue.set({ items: [entry(8)], index: 0, paused: false, repeat: 'off' })
    await asking
    expect(queue.get()?.items.map((e) => e.item.id)).toEqual([8])
  })
})
