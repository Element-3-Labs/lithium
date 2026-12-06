import { describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }))
import { controlling, merge, type OpenApp, positionNow, releaseControl, takeControl } from '@/lib/remote'
import type { Playing } from '@/lib/agentControl'

const playing = (over: Partial<Playing> = {}): Playing => ({
  ref: 's-key-7',
  title: 'Out of It',
  subtitle: 'Brad Sucks',
  poster: null,
  kind: 'music',
  position: 40,
  at: 1_000,
  duration: 200,
  paused: false,
  volume: 1,
  can: { next: true, previous: true, seek: true },
  queue: ['s-key-5', 's-key-7'],
  index: 1,
  ...over,
})
const app = (id: number, report: unknown = { page: '/', actions: [], playing: playing() }): OpenApp =>
  ({ id, device: `Mac ${id}`, person: 'Alex', user_id: 1, mine: true, this_app: false, report }) as OpenApp

describe('the list of other apps', () => {
  const apps = [app(1), app(2)]

  it('takes a report, drops an app gone, and asks for the list on a new one', () => {
    const paused = merge(apps, { id: 2, report: { page: '/', actions: [], playing: playing({ paused: true }) } })
    expect(paused.unknown).toBe(false)
    expect((paused.apps[1]!.report as { playing: Playing }).playing.paused).toBe(true)
    expect(merge(apps, { id: 1, report: null }).apps.map((a) => a.id)).toEqual([2])
    expect(merge(apps, { id: 3, report: {} }).unknown).toBe(true)
  })

  it('moves the position on while playing, from when it was read', () => {
    expect(positionNow(playing(), 11_000)).toBe(50)
    expect(positionNow(playing({ paused: true }), 11_000)).toBe(40)
  })
})

describe('controlling another app', () => {
  it('holds the app until released', () => {
    takeControl(app(3))
    expect(controlling.get()).toEqual({ id: 3, device: 'Mac 3' })
    releaseControl()
    expect(controlling.get()).toBeNull()
  })
})
