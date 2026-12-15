import { describe, expect, it } from 'vitest'
import { libraryCount, merge, type Profile } from './profiles'

const p = (uid: string, holder = false, library_ids: number[] = []): Profile => ({ id: 1, uid, display_name: uid, avatar_url: null, has_pin: false, max_age: null, library_ids, requests: true, holder, blocked_tags: [] })

describe('merge', () => {
  it('joins profiles by uid and the holder as one, the holder first', () => {
    const members = merge({ a: [p('kid', false, [1]), p('me-a', true)], b: [p('me-b', true), p('kid', false, [2, 3])] })
    expect(members.map((m) => m.uid)).toEqual(['me-a', 'kid'])
    expect(Object.keys(members[0]!.on)).toEqual(['a', 'b'])
    expect(libraryCount(members[1]!)).toBe(3)
  })
})
