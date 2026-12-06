import type { Schemas } from '@lithium/api-client'
import { afterEach, describe, expect, it } from 'vitest'
import {
  addToQueue,
  afterEnd,
  append,
  type Entry,
  insertNext,
  isCurrent,
  isMusic,
  moved,
  nextIndex,
  playerToggle,
  playNow,
  previewEntry,
  entryPoster,
  previousIndex,
  type Queue,
  queue,
  restore,
  shuffleAll,
  step,
  stop,
  toEntries,
  unshuffle,
  fromHere,
  without,
} from '../src/lib/queue'

const item = (id: number, kind: Schemas['Item']['kind'] = 'track') => ({ id, title: `T${id}`, kind }) as Schemas['Item']
const entries = (...ids: number[]): Entry[] => toEntries('a', ids.map((id) => item(id)))
const ids = (state: Queue | null) => state?.items.map((e) => e.item.id)
const at = (list: Entry[], index: number, extra: Partial<Queue> = {}): Queue => ({ items: list, index, paused: false, repeat: 'off', ...extra })

afterEach(() => {
  stop()
  playerToggle.current = null
})

describe('queue steps', () => {
  it('plays from an entry, dropping the ones before it', () => {
    const list = entries(1, 2, 3, 4)
    const state = { ...at(list, 1), original: [...list].reverse() }
    const after = fromHere(state, 2)
    expect(after.items.map((e) => e.item.id)).toEqual([3, 4])
    expect(after).toMatchObject({ index: 0, paused: false })
    expect(after.original?.map((e) => e.item.id)).toEqual([4, 3])
  })
  it('plays next right after the current entry, adds at the end', () => {
    const state = at(entries(1, 2, 3), 0)
    expect(ids(insertNext(state, entries(9)))).toEqual([1, 9, 2, 3])
    expect(ids(append(state, entries(9)))).toEqual([1, 2, 3, 9])
    expect(insertNext(null, entries(9))).toMatchObject({ index: 0, paused: false })
  })

  it('keeps the same item twice apart by key', () => {
    const [a] = entries(1)
    const [b] = entries(1)
    expect(a!.key).not.toBe(b!.key)
  })

  it('removes entries, and removing the current one goes on with the next', () => {
    const list = entries(1, 2, 3, 4)
    const state = at(list, 1)
    expect(without(state, [list[0]!.key])).toMatchObject({ index: 0 })
    const after = without(state, [list[1]!.key, list[2]!.key])!
    expect(ids(after)).toEqual([1, 4])
    expect(after.items[after.index]!.item.id).toBe(4)
    expect(without(at(list.slice(0, 1), 0), [list[0]!.key])).toBeNull()
    // The last one gone: the one before stays, paused.
    expect(without(at(list, 3), [list[3]!.key])).toMatchObject({ index: 2, paused: true })
  })

  it('moves an entry and keeps the current one current', () => {
    const list = entries(1, 2, 3)
    const state = moved(at(list, 0), list[0]!.key, 2)
    expect(ids(state)).toEqual([2, 3, 1])
    expect(state.index).toBe(2)
    expect(ids(moved(at(list, 0), list[2]!.key, -5))).toEqual([3, 1, 2])
  })

  it('shuffles the whole queue with the current entry first, and unshuffles back, keeping additions', () => {
    const list = entries(1, 2, 3, 4, 5)
    const mixed = shuffleAll(at(list, 2), () => 0)
    expect(mixed.index).toBe(0)
    expect(ids(mixed)![0]).toBe(3)
    expect(ids(mixed)!.slice(1).sort()).toEqual([1, 2, 4, 5])
    expect(ids(shuffleAll(mixed, () => 0.99))![0]).toBe(3)
    const added = append(mixed, entries(9))!
    const back = unshuffle(added)
    expect(ids(back)).toEqual([1, 2, 3, 4, 5, 9])
    expect(back.index).toBe(2)
    expect(back.original).toBeUndefined()
  })

  it('goes on after the end as Repeat says', () => {
    const list = entries(1, 2)
    expect(afterEnd(at(list, 0))).toMatchObject({ index: 1, paused: false })
    expect(afterEnd(at(list, 1))).toMatchObject({ index: 1, paused: true })
    expect(afterEnd(at(list, 1, { repeat: 'all' }))).toMatchObject({ index: 0, paused: false })
    expect(afterEnd(at(list, 1, { repeat: 'one' }))).toMatchObject({ index: 1, round: 1 })
    expect(nextIndex(at(list, 1))).toBeNull()
    expect(previousIndex(at(list, 0))).toBeNull()
    expect(previousIndex(at(list, 0, { repeat: 'all' }))).toBe(1)
  })

  it('restores a saved queue put away and paused, and ignores junk', () => {
    const saved = JSON.stringify({ items: entries(1, 2), index: 1, repeat: 'all' })
    expect(restore(saved).queue).toMatchObject({ index: 1, repeat: 'all', paused: true, closed: true })
    expect(restore(saved).position).toBeNull()
    expect(restore('{').queue).toBeNull()
    expect(restore(JSON.stringify({ items: [], index: 0 })).queue).toBeNull()
    expect(restore(null).queue).toBeNull()
  })

  it('leaves out a saved queue whose song is on a server this device no longer knows', () => {
    const saved = JSON.stringify({ items: entries(1, 2), index: 0 })
    const server = (JSON.parse(saved).items[0] as { server: string }).server
    expect(restore(saved, (key) => key === server).queue).not.toBeNull()
    expect(restore(saved, () => false).queue).toBeNull()
  })

  it('restores where the song was, only for the song the queue is on', () => {
    const items = entries(1, 2)
    const at = (position: unknown) => restore(JSON.stringify({ items, index: 1, position })).position
    expect(at({ key: items[1]!.key, seconds: 20.5 })).toEqual({ key: items[1]!.key, seconds: 20.5 })
    expect(at({ key: items[0]!.key, seconds: 20 })).toBeNull()
    expect(at({ key: items[1]!.key, seconds: -1 })).toBeNull()
    expect(at({ key: items[1]!.key, seconds: '20' })).toBeNull()
  })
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

describe('previews in the queue', () => {
  const about = { album: 'OK Computer', artist: 'Radiohead', poster: 'https://covers.example/front-250', ref: 'mb-123' }
  const preview = (n: number) => previewEntry({ title: `P${n}`, length: 30, preview: `https://audio.example/${n}.m4a` }, about)

  it('mixes library songs, previews and videos, in order, and goes on after a preview ends', () => {
    const video = toEntries('a', [item(7, 'video')])
    let state: Queue | null = append(append(at(entries(1), 0), [preview(1)]), video)
    expect(state!.items.map((e) => (e.preview ? 'preview' : e.item.kind))).toEqual(['track', 'preview', 'video'])
    state = afterEnd({ ...state!, index: 1 })
    expect(state.index).toBe(2)
  })

  it('gives the same preview the same stand-in id, so its row knows it plays', () => {
    expect(preview(1).item.id).toBe(preview(1).item.id)
    expect(preview(1).item.id).not.toBe(preview(2).item.id)
    expect(preview(1).item.id).toBeLessThan(0)
    expect(isCurrent(at([preview(1)], 0), preview(1))).toBe(true)
  })

  it('uses a provider cover as is, and sizes server artwork', () => {
    expect(entryPoster(preview(1))).toBe(about.poster)
    expect(entryPoster({ ...entries(1)[0]!, poster: '/api/v1/items/3/images/poster?v=1' })).toBe('/api/v1/items/3/images/poster?v=1')
  })

  it('restores saved previews', () => {
    const restored = restore(JSON.stringify({ items: [preview(1), ...entries(2)], index: 0 })).queue
    expect(restored?.items[0]?.preview).toEqual({ url: 'https://audio.example/1.m4a', ref: 'mb-123' })
  })
})
