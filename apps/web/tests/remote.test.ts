import { beforeEach, describe, expect, it, vi } from 'vitest'
import { merge, type Movers, type OpenApp, sendHere, sendTo, positionNow } from '@/lib/remote'
import type { NowPlaying } from '@/lib/mediaSession'
import type { Entry, Queue } from '@/lib/queue'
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

function movers(over: Partial<Movers> = {}): Movers & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    command: vi.fn(async (id, body) => (calls.push(`command ${id} ${body.type === 'player' ? body.command : body.type}`), { ok: true, message: '' })),
    playHere: vi.fn(async (items, index, position) => (calls.push(`here ${items.join(',')} ${index} ${Math.round(position ?? 0)}`), { ok: true, message: 'Playing' })),
    openTitle: (ref) => void calls.push(`open ${ref}`),
    castTo: vi.fn(async () => void calls.push('cast')),
    pauseHere: () => void calls.push('pause here'),
    now: () => 11_000,
    here: () => null,
    music: () => null,
    server: () => 'key',
    ...over,
  }
}

describe('the list of other apps', () => {
  let apps: OpenApp[]
  beforeEach(() => (apps = [app(1), app(2)]))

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

describe('moving playback here', () => {
  it('starts the queue here at its position, then pauses it there', async () => {
    const m = movers()
    expect((await sendHere(app(4), m)).ok).toBe(true)
    expect(m.calls).toEqual(['here s-key-5,s-key-7 1 50', 'command 4 pause'])
  })

  it('leaves the other app playing when nothing could start here', async () => {
    const m = movers({ playHere: vi.fn(async () => ({ ok: false, message: 'None of these can play here' })) })
    expect(await sendHere(app(4), m)).toEqual({ ok: false, message: 'None of these can play here' })
    expect(m.command).not.toHaveBeenCalled()
  })

  it('pauses a video there before resuming it here', async () => {
    const m = movers()
    await sendHere(app(4, { page: '/', actions: [], playing: playing({ kind: 'video', queue: [], index: null }) }), m)
    expect(m.calls).toEqual(['command 4 pause', 'open s-key-7'])
  })

  it('says when there is nothing to take', async () => {
    expect((await sendHere(app(4, { page: '/', actions: [], playing: null }), movers())).ok).toBe(false)
    expect((await sendHere(app(4, { page: '/', actions: [], playing: playing({ queue: [] }) }), movers())).ok).toBe(false)
  })
})

const song = (id: number, server = 'key', preview = false): Entry =>
  ({ key: `k${id}`, server, item: { id, title: `Song ${id}` }, ...(preview ? { preview: { url: '', ref: '' } } : {}) }) as unknown as Entry
const here = (over: Partial<NowPlaying> = {}): NowPlaying => ({ title: 'Here', paused: false, position: 30, duration: 200, toggle: vi.fn(), seek: vi.fn(), kind: 'music', ref: 's-key-2', ...over })

describe('moving playback to another app', () => {
  it('sends the queue of this server’s library songs, then pauses here', async () => {
    const music: Queue = { items: [song(1, 'other'), song(2), song(3, 'key', true), song(4)], index: 1, paused: false, repeat: 'off' }
    const m = movers({ here: () => here(), music: () => music })
    expect((await sendTo(app(4), m)).ok).toBe(true)
    expect(m.command).toHaveBeenCalledWith(4, { type: 'play', items: ['s-key-2', 's-key-4'], index: 0, position: 30 })
    expect(m.calls).toEqual(['command 4 play', 'pause here'])
  })

  it('keeps playing here when the other app refuses', async () => {
    const music: Queue = { items: [song(2)], index: 0, paused: false, repeat: 'off' }
    const m = movers({ here: () => here(), music: () => music, command: vi.fn(async () => ({ ok: false, message: 'None of these can play here' })) })
    expect((await sendTo(app(4), m)).ok).toBe(false)
    expect(m.calls).toEqual([])
  })

  it('casts a video there at its position, on the server both apps use', async () => {
    const m = movers({ here: () => here({ kind: 'video', ref: 's-key-9', title: 'Sintel' }) })
    expect(await sendTo(app(4), m)).toEqual({ ok: true, message: 'Playing on Mac 4' })
    expect(m.castTo).toHaveBeenCalledWith('key', 4, 'Mac 4', { id: 9, kind: 'video', title: 'Sintel', poster_url: undefined }, 30)
    expect(m.calls).toEqual(['cast', 'pause here'])
    expect((await sendTo(app(4), movers({ here: () => here({ kind: 'video', ref: 's-elsewhere-9' }) }))).ok).toBe(false)
  })

  it('says when nothing plays here', async () => {
    expect(await sendTo(app(4), movers())).toEqual({ ok: false, message: 'Nothing is playing here' })
  })
})
