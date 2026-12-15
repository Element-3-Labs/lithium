import type { Entry, Queue } from '@lithium/core'
import { describe, expect, it, vi } from 'vitest'
import { editQueue, holdArrow, idsOn, sortByRefs, type Now, listensOnHold, playerControl, playingKey, type QueueOps, reportDue } from './control'

const now = (over: Partial<Now> = {}): Now => ({ kind: 'video', ref: 's-key-7', title: 'Sintel', paused: false, position: 30, duration: 900, toggle: vi.fn(), seek: vi.fn(), ...over })
const song = (id: number, server = 'key'): Entry => ({ key: `k${id}`, server, item: { id, title: `Song ${id}` } }) as unknown as Entry
const queueOf = (items: Entry[], index: number): Queue => ({ items, index, paused: false, repeat: 'off' })

function ops(found: Entry[] = []): QueueOps & { calls: string[] } {
  const calls: string[] = []
  const note = (name: string) => (...args: unknown[]) => void calls.push(`${name} ${JSON.stringify(args)}`)
  return {
    calls,
    find: async () => found,
    playNext: note('playNext'),
    addToQueue: note('addToQueue'),
    move: note('move'),
    remove: note('remove'),
    clearUpcoming: note('clear'),
    shuffle: note('shuffle'),
    unshuffle: note('unshuffle'),
    setRepeat: note('repeat'),
  }
}

describe('player commands from other apps', () => {
  const jump = vi.fn()

  it('plays, pauses and toggles what plays', () => {
    const playing = now()
    expect(playerControl({ type: 'player', command: 'toggle' }, playing, null, jump)).toEqual({ ok: true, message: 'Paused' })
    expect(playing.toggle).toHaveBeenCalledTimes(1)
    expect(playerControl({ type: 'player', command: 'pause' }, now({ paused: true }), null, jump)).toEqual({ ok: true, message: 'Paused' })
    const paused = now({ paused: true })
    expect(playerControl({ type: 'player', command: 'play' }, paused, null, jump)).toEqual({ ok: true, message: 'Playing' })
    expect(paused.toggle).toHaveBeenCalled()
  })

  it('says when nothing plays, and that the TV sets no volume', () => {
    expect(playerControl({ type: 'player', command: 'pause' }, null, null, jump)).toEqual({ ok: false, message: 'Nothing is playing' })
    expect(playerControl({ type: 'player', command: 'louder' }, now(), null, jump).ok).toBe(false)
    expect(playerControl({ type: 'player', command: 'volume', level: 0.5 }, now(), null, jump).ok).toBe(false)
  })

  it('seeks within the length, never a live stream', () => {
    const playing = now()
    expect(playerControl({ type: 'player', command: 'seek', position: 5000 }, playing, null, jump)).toEqual({ ok: true, message: 'Moved to 15:00' })
    expect(playing.seek).toHaveBeenCalledWith(900)
    expect(playerControl({ type: 'player', command: 'seek', position: 10 }, now({ seek: undefined }), null, jump).ok).toBe(false)
    expect(playerControl({ type: 'player', command: 'seek', position: 10 }, now({ duration: 0 }), null, jump).ok).toBe(false)
  })

  it('goes next, or back: the one before early on, else this one from the start', () => {
    expect(playerControl({ type: 'player', command: 'next' }, now(), null, jump)).toEqual({ ok: false, message: 'Nothing after this' })
    const previous = vi.fn()
    const early = now({ position: 2, previous })
    playerControl({ type: 'player', command: 'previous' }, early, null, jump)
    expect(previous).toHaveBeenCalled()
    const late = now({ position: 60, previous: vi.fn() })
    playerControl({ type: 'player', command: 'previous' }, late, null, jump)
    expect(late.seek).toHaveBeenCalledWith(0)
  })

  it('jumps to a song of the reported queue', () => {
    const music = queueOf([song(1), song(2, 'other'), song(3)], 0)
    const jumpTo = vi.fn()
    // Index 1 of the report is the third song: the other server's is left out.
    expect(playerControl({ type: 'player', command: 'jump', index: 1 }, now({ kind: 'music' }), music, jumpTo)).toEqual({ ok: true, message: 'Playing Song 3' })
    expect(jumpTo).toHaveBeenCalledWith(2)
    expect(playerControl({ type: 'player', command: 'jump', index: 1 }, now(), music, jumpTo).ok).toBe(false)
  })
})

describe('queue edits from other apps', () => {
  it('adds what this server has, saying how many of them', async () => {
    const o = ops([song(4)])
    expect(await editQueue({ type: 'queue', action: 'next', refs: ['s-key-4', 's-far-5'] }, null, o)).toEqual({ ok: true, message: 'Playing next: Song 4 (1 of 2)' })
    expect(o.calls[0]).toMatch(/^playNext/)
    expect((await editQueue({ type: 'queue', action: 'append', refs: ['s-far-5'] }, null, ops())).message).toBe('None of these can play here')
  })

  it('moves and removes only the songs the report showed', async () => {
    const music = queueOf([song(1), song(2), song(3)], 0)
    const o = ops()
    expect(await editQueue({ type: 'queue', action: 'move', index: 2, to: 1, refs: ['s-key-3'] }, music, o)).toEqual({ ok: true, message: 'Moved Song 3' })
    expect(await editQueue({ type: 'queue', action: 'move', index: 2, to: 1, refs: ['s-key-9'] }, music, o)).toEqual({ ok: false, message: 'The queue changed; try again' })
    expect(await editQueue({ type: 'queue', action: 'remove', refs: ['s-key-2', 's-key-3'] }, music, o)).toEqual({ ok: true, message: 'Removed 2 songs' })
    expect(await editQueue({ type: 'queue', action: 'repeat', mode: 'sometimes' }, music, o)).toEqual({ ok: false, message: 'Repeat is off, all or one' })
    expect(await editQueue({ type: 'queue', action: 'clear' }, null, o)).toEqual({ ok: false, message: 'Nothing is queued' })
  })

  it('groups the references by the servers this TV uses', () => {
    expect([...idsOn(['s-key-1', 's-far-2', 'nonsense', 's-key-3', 's-other-4'], ['key', 'other'])]).toEqual([
      ['key', [1, 3]],
      ['other', [4]],
    ])
  })

  it('puts entries found on several servers back in the order asked', () => {
    const e = (server: string, id: number) => ({ key: `${server}${id}`, server, item: { id, title: '', kind: 'track' } }) as Entry
    expect(sortByRefs([e('a', 1), e('a', 3), e('b', 2)], ['s-a-1', 's-b-2', 's-a-3']).map((x) => x.key)).toEqual(['a1', 'b2', 'a3'])
  })
})

describe('reports', () => {
  it('go when what shows changes, or after a seek', () => {
    const at = 1_000_000
    const last = { key: 'a', position: 10, at, paused: false }
    expect(reportDue(null, 'a', 10, at)).toBe(true)
    expect(reportDue(last, 'b', 10, at)).toBe(true)
    expect(reportDue(last, 'a', 20, at + 10_000)).toBe(false)
    expect(reportDue(last, 'a', 200, at + 10_000)).toBe(true)
    expect(reportDue({ ...last, paused: true }, 'a', 10, at + 60_000)).toBe(false)
  })

  it('leave the position out of what a remote shows', () => {
    expect(playingKey(now({ position: 1 }))).toBe(playingKey(now({ position: 500 })))
    expect(playingKey(now())).not.toBe(playingKey(now({ paused: true })))
    expect(playingKey(null)).toBe('')
  })
})

describe('holding Play/Pause', () => {
  it('speaks a command in the shell only, signed in', () => {
    expect(listensOnHold(true, '/')).toBe(true)
    expect(listensOnHold(true, '/title/s-key-1')).toBe(true)
    expect(listensOnHold(false, '/')).toBe(false)
    expect(listensOnHold(true, '/search')).toBe(true)
    expect(listensOnHold(true, '/play/12')).toBe(false)
    expect(listensOnHold(true, '/playlists')).toBe(true)
    expect(listensOnHold(true, '/playlists/s-key-3')).toBe(true)
    expect(listensOnHold(true, '/profiles')).toBe(false)
  })
})

describe('holding an arrow', () => {
  const focus = () => 'focus' as const
  it('acts once per hold, and focuses again at its end', () => {
    const start = holdArrow(null, 0, focus, 1000)
    expect(start.act).toBe('focus')
    // The same hold reported again (both recognizers): nothing more.
    const twice = holdArrow(start.hold, 0, focus, 1010)
    expect(twice.act).toBeUndefined()
    expect(holdArrow(twice.hold, undefined, focus, 1020).hold).toBe(twice.hold)
    const end = holdArrow(twice.hold, 1, focus, 2000)
    expect(end).toEqual({ hold: null, act: 'focus' })
    expect(holdArrow(end.hold, 1, focus, 2010).act).toBeUndefined()
  })
  it('the sidebar is focused again at the end; the full player and the queue are not opened twice', () => {
    expect(holdArrow(holdArrow(null, 0, () => 'sidebar', 1000).hold, 1, focus, 2000).act).toBe('sidebar')
    for (const act of ['close', 'queue'] as const) {
      const start = holdArrow(null, 0, () => act, 1000)
      expect(start.act).toBe(act)
      expect(holdArrow(start.hold, 0, () => act, 1010).act).toBeUndefined()
      expect(holdArrow(start.hold, 1, () => act, 2000).act).toBeUndefined()
    }
  })
  it('does nothing where it has nothing to do', () => {
    const start = holdArrow(null, 0, () => null, 1000)
    expect(start.act).toBeUndefined()
    expect(holdArrow(start.hold, 1, focus, 2000).act).toBeUndefined()
  })
  it('forgets a hold whose end never came', () => {
    const start = holdArrow(null, 0, focus, 1000)
    expect(holdArrow(start.hold, 0, focus, 7000).act).toBe('focus')
  })
})
