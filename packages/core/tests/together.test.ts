import { describe, expect, it } from 'vitest'
import { followGroup, type TogetherGroup, togetherCode, togetherMembers } from '../src/together'

const group = (over: Partial<TogetherGroup> = {}): TogetherGroup => ({
  code: 'ABC234',
  item_id: 1,
  title: 'Arrival',
  host: 's1',
  members: [
    { key: 's1', name: 'Owner', buffering: false },
    { key: 's2', name: 'Sam', buffering: false },
  ],
  playing: true,
  waiting: false,
  position: 100,
  version: 3,
  ...over,
})

describe('together', () => {
  it('follows the group, jumping only when too far off', () => {
    expect(followGroup(group(), 's1', { position: 101 })).toEqual({ play: true, seek: null })
    expect(followGroup(group(), 's1', { position: 90 })).toEqual({ play: true, seek: 100 })
    expect(followGroup(group({ playing: false }), 's1', { position: 100 })).toEqual({ play: false, seek: null })
    // Sam buffering: the others wait, Sam's own player goes on loading.
    const buffering = group({ waiting: true, members: [group().members[0]!, { key: 's2', name: 'Sam', buffering: true }] })
    expect(followGroup(buffering, 's1', { position: 100 }).play).toBe(false)
    expect(followGroup(buffering, 's2', { position: 100 }).play).toBe(true)
  })

  it('names the members, the caller last', () => {
    expect(togetherMembers(group(), 's1')).toBe('Sam and you')
    expect(togetherMembers(group({ members: [{ key: 's1', name: 'Owner', buffering: false }] }), 's1')).toBe('you')
    const three = group({ members: [...group().members, { key: 's3', name: 'Kim', buffering: false }] })
    expect(togetherMembers(three, 's2')).toBe('Owner, Kim and you')
  })

  it('reads a typed code', () => {
    expect(togetherCode(' abc-234 ')).toBe('ABC234')
  })
})
