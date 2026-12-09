import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import {
  afterEnd,
  append,
  currentLine,
  type Entry,
  entryPoster,
  fromHere,
  insertNext,
  isCurrent,
  moveEntry,
  nextIndex,
  previewEntry,
  previousIndex,
  type Queue,
  radioExclude,
  radioLow,
  radioQueue,
  refilled,
  restore,
  shuffleAll,
  sleepGain,
  sleepIn,
  sleepLabel,
  sleepsAfter,
  toEntries,
  unshuffle,
  without,
} from '../src'

const item = (id: number, kind: Schemas['Item']['kind'] = 'track') => ({ id, title: `T${id}`, kind }) as Schemas['Item']
const entries = (...ids: number[]): Entry[] => toEntries('a', ids.map((id) => item(id)))
const ids = (state: Queue | null) => state?.items.map((e) => e.item.id)
const at = (list: Entry[], index: number, extra: Partial<Queue> = {}): Queue => ({ items: list, index, paused: false, repeat: 'off', ...extra })

describe('radios', () => {
  const radio = { server: 'a', source: { mix: 7 }, title: 'House' }
  it('starts without shuffle or repeat, and asks for more at 3 tracks left', () => {
    const state = radioQueue(entries(1, 2, 3, 4, 5), radio)!
    expect(state).toMatchObject({ index: 0, repeat: 'off', radio })
    expect(radioQueue([], radio)).toBeNull()
    expect(radioLow(state)).toBe(false)
    expect(radioLow({ ...state, index: 1 })).toBe(true)
    expect(radioLow(at(entries(1), 0))).toBe(false)
    expect(radioExclude({ ...state, index: 1 })).toEqual([1, 2, 3, 4, 5])
  })
  it('never pauses at its end: the next tracks play once they come', () => {
    const state = radioQueue(entries(1, 2), radio)!
    const ended = afterEnd({ ...state, index: 1 })
    expect(ended).toMatchObject({ index: 1, paused: false, waiting: true })
    const more = refilled(ended, entries(3, 4))
    expect(ids(more)).toEqual([1, 2, 3, 4])
    expect(more).toMatchObject({ index: 2, paused: false, waiting: false })
    // Refilled ahead of time: the current track plays on.
    expect(refilled(state, entries(3))).toMatchObject({ index: 0 })
    // Nothing more to play: it stops there, paused.
    expect(refilled(ended, [])).toMatchObject({ index: 1, paused: true, waiting: false })
  })
  it('comes back from storage still a radio', () => {
    const saved = JSON.stringify({ ...radioQueue(entries(1, 2), radio), index: 1 })
    expect(restore(saved).queue?.radio).toEqual(radio)
  })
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
    const state = moveEntry(at(list, 0), list[0]!.key, 2)
    expect(ids(state)).toEqual([2, 3, 1])
    expect(state.index).toBe(2)
    expect(ids(moveEntry(at(list, 0), list[2]!.key, -5))).toEqual([3, 1, 2])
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

describe('sleep timer', () => {
  const a = { albumId: 1 }
  it('stops after this song, or where the album ends', () => {
    expect(sleepsAfter(null, a, a)).toBe(false)
    expect(sleepsAfter(sleepIn(15), a, a)).toBe(false)
    expect(sleepsAfter({ end: 'song' }, a, a)).toBe(true)
    expect(sleepsAfter({ end: 'album' }, a, { albumId: 1 })).toBe(false)
    expect(sleepsAfter({ end: 'album' }, a, { albumId: 2 })).toBe(true)
    expect(sleepsAfter({ end: 'album' }, a, undefined)).toBe(true)
    expect(sleepsAfter({ end: 'album' }, a, { albumId: null })).toBe(true)
  })

  it('fades over the last ten seconds', () => {
    const sleep = sleepIn(1, 0)
    expect(sleepGain(sleep, 0)).toBe(1)
    expect(sleepGain(sleep, 50_000)).toBe(1)
    expect(sleepGain(sleep, 55_000)).toBe(0.5)
    expect(sleepGain(sleep, 70_000)).toBe(0)
    expect(sleepGain({ end: 'song' })).toBe(1)
  })

  it('says what is left', () => {
    expect(sleepLabel(null)).toBe('Sleep timer')
    expect(sleepLabel(sleepIn(30, 0), 60_000)).toBe('Stops in 29 min')
    expect(sleepLabel(sleepIn(1, 0), 59_000)).toBe('Stops in 1 min')
    expect(sleepLabel({ end: 'album' })).toBe('Stops after this album')
  })
})

describe('lyrics', () => {
  it('follows the line being sung', () => {
    const lines = [{ at_ms: 1000 }, { at_ms: 4000 }, { at_ms: 9000 }]
    expect(currentLine(lines, 0)).toBe(-1)
    expect(currentLine(lines, 1000)).toBe(0)
    expect(currentLine(lines, 8999)).toBe(1)
    expect(currentLine(lines, 60_000)).toBe(2)
    expect(currentLine([], 5000)).toBe(-1)
  })
})
