import { describe, expect, it } from 'vitest'
import { hadServerGroups, parseNotifications, shouldNotify } from '@/lib/notifications'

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
    expect(shouldNotify({ ...on, when: 'always' }, 'casting', true)).toBe(true)
  })
  it('respects each group', () => {
    expect(shouldNotify({ ...on, playback: false }, 'playback', false)).toBe(false)
    expect(shouldNotify({ ...on, playback: false }, 'casting', false)).toBe(true)
  })
  it('shows the person’s own whenever this device is their channel, as to when', () => {
    expect(shouldNotify(parseNotifications(null), 'server', false)).toBe(true)
    expect(shouldNotify(parseNotifications(null), 'server', true)).toBe(false)
  })
})

describe('parseNotifications', () => {
  it('falls back to the defaults on bad input', () => {
    expect(parseNotifications('{oops')).toEqual(parseNotifications(null))
    expect(parseNotifications(JSON.stringify({ on: 'yes', when: 'sometimes', playback: false }))).toEqual({ ...parseNotifications(null), playback: false })
  })
})

describe('the old device groups', () => {
  it('keep casting from "Requests and casting"', () => {
    expect(parseNotifications(JSON.stringify({ on: true, requests: false })).casting).toBe(false)
    expect(parseNotifications(JSON.stringify({ on: true, requests: false, casting: true })).casting).toBe(true)
  })
  it('become a This device channel only when they showed', () => {
    expect(hadServerGroups(JSON.stringify({ on: true, playback: true }))).toBe(true)
    expect(hadServerGroups(JSON.stringify({ on: true, downloads: false, library: false, requests: false }))).toBe(false)
    expect(hadServerGroups(JSON.stringify({ on: false, downloads: true }))).toBe(false)
    expect(hadServerGroups('{oops')).toBe(false)
  })
})
