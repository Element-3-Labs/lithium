import { describe, expect, it } from 'vitest'
import { nextPending } from '../src/lib/offline/progress'

describe('progress made offline', () => {
  it('counts the time watched, not seeks', () => {
    const t = Date.parse('2026-01-02T10:00:00Z')
    let p = nextPending(undefined, 's', 1, 0, 3600, t)
    p = nextPending(p, 's', 1, 10, 3600, t + 10_000)
    expect(p.seconds).toBe(10)
    // A seek 20 minutes ahead in 10 s: only the 10 s (and some slack) count.
    p = nextPending(p, 's', 1, 1210, 3600, t + 20_000)
    expect(p.seconds).toBe(25)
    // A seek back: nothing.
    p = nextPending(p, 's', 1, 100, 3600, t + 30_000)
    expect(p).toMatchObject({ seconds: 25, position: 100, playedAt: '2026-01-02T10:00:30.000Z' })
  })
})
