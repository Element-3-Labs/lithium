import { describe, expect, it } from 'vitest'
import { merge, type Profile } from './profiles'

const profile = (uid: string, holder = false, library_ids: number[] = []): Profile => ({
  id: 1,
  uid,
  display_name: uid,
  avatar_url: null,
  has_pin: false,
  max_age: null,
  library_ids,
  requests: true,
  holder,
  blocked_tags: [],
})

describe('merge', () => {
  it('joins each server’s family by uid, and the holder (a uid per server) as one, first', () => {
    const family = merge({
      a: [profile('sam', false, [1]), profile('me-on-a', true)],
      b: [profile('me-on-b', true), profile('sam', false, [7]), profile('zoe')],
    })
    expect(family.map((m) => m.uid)).toEqual(['me-on-a', 'sam', 'zoe'])
    expect(family[0]!.on.b!.uid).toBe('me-on-b')
    const sam = family.find((m) => m.uid === 'sam')!
    expect(Object.keys(sam.on)).toEqual(['a', 'b'])
    expect(sam.on.b!.library_ids).toEqual([7])
  })
})
