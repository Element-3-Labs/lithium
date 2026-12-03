import { describe, expect, it } from 'vitest'
import { parseNotifications, shouldNotify } from '@/lib/notifications'

const on = { ...parseNotifications(null), on: true }

describe('shouldNotify', () => {
  it('stays quiet until turned on', () => {
    expect(shouldNotify(parseNotifications(null), 'playback', false)).toBe(false)
  })
  it('shows only when the app is not in front, by default', () => {
    expect(shouldNotify(on, 'playback', false)).toBe(true)
    expect(shouldNotify(on, 'playback', true)).toBe(false)
  })
  it('shows in front too when set to always', () => {
    expect(shouldNotify({ ...on, when: 'always' }, 'downloads', true)).toBe(true)
  })
  it('respects each group', () => {
    expect(shouldNotify({ ...on, library: false }, 'library', false)).toBe(false)
    expect(shouldNotify({ ...on, library: false }, 'requests', false)).toBe(true)
  })
})

describe('parseNotifications', () => {
  it('falls back to the defaults on bad input', () => {
    expect(parseNotifications('{oops')).toEqual(parseNotifications(null))
    expect(parseNotifications(JSON.stringify({ on: 'yes', when: 'sometimes', playback: false }))).toEqual({ ...parseNotifications(null), playback: false })
  })
})
