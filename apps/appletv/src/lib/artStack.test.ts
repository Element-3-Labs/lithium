import { describe, expect, it } from 'vitest'
import { claimed, released } from './artStack'

describe('artwork stack', () => {
  const page = {}
  const player = {}
  it('shows what was under the player once it closes', () => {
    let held = claimed([], page, 'album')
    held = claimed(held, player, 'song')
    expect(held.at(-1)?.art).toBe('song')
    held = released(held, player)
    expect(held.at(-1)?.art).toBe('album')
  })
  it('keeps the newest when an older one closes first, and moves a re-claim on top', () => {
    let held = claimed(claimed([], page, 'album'), player, 'song')
    held = claimed(held, page, 'other')
    expect(held.at(-1)?.art).toBe('other')
    held = released(held, page)
    expect(held.at(-1)?.art).toBe('song')
    expect(released(held, {})).toBe(held)
  })
})
