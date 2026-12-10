import { describe, expect, it, vi } from 'vitest'

vi.mock('./storage', () => ({ storage: { get: async () => null, set: async () => {}, remove: async () => {} } }))

const { plan } = await import('./settingSync')

const entry = (key: string, changed_at: number, value: unknown = null) => ({ key, value, changed_at, deleted: false, seq: 1 })

describe('plan', () => {
  it('takes the newest setting from any server, newer than this TV’s', () => {
    const { apply, stamps } = plan({ a: [entry('setting:ratings', 5, 'a')], b: [entry('setting:ratings', 9, 'b'), entry('state:m-1', 50)] }, {}, { 'setting:ratings': 7 })
    expect(apply.map((e) => e.value)).toEqual(['b'])
    expect(stamps['setting:ratings']).toBe(9)
  })

  it('keeps this TV’s when it is newer, and gives it to the servers that lack it', () => {
    const { apply, send } = plan({ a: [entry('setting:crossfade', 3)], b: [] }, { b: { 'setting:crossfade': 8 } }, { 'setting:crossfade': 8, 'setting:home': 2 })
    expect(apply).toEqual([])
    expect(send).toEqual({ a: ['setting:crossfade', 'setting:home'], b: ['setting:home'] })
  })

  it('remembers what each server was seen with, so it isn’t sent back', () => {
    const { seen, send } = plan({ a: [entry('setting:home', 4)] }, {}, {})
    expect(seen.a).toEqual({ 'setting:home': 4 })
    expect(send.a).toEqual([])
  })

  it('ignores settings this TV doesn’t keep, and deletions', () => {
    const { apply } = plan({ a: [entry('setting:equalizer', 9), { ...entry('setting:home', 9), deleted: true }] }, {}, {})
    expect(apply).toEqual([])
  })
})
