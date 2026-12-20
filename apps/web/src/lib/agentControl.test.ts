import { describe, expect, it, vi } from 'vitest'
import { editQueue, type Levers, mayRun, parseRef, playHere, remoteNotice, playerControl, playingReport, runCommand, sameServerSongs } from './agentControl'
import type { NowPlaying } from './mediaSession'
import { type Entry, type Queue, queue } from './queue'
import { servers } from './servers'

function levers(): Levers & { opened: string[] } {
  const opened: string[] = []
  return {
    opened,
    navigate: (path) => void opened.push(path),
    say: vi.fn(async (text: string) => `Did: ${text}`),
    player: vi.fn((command) => ({ ok: true, message: `Player: ${command.command}` })),
    play: vi.fn(async (items: string[], index: number) => ({ ok: true, message: `Queue of ${items.length} from ${index}` })),
    queue: vi.fn(async (command) => ({ ok: true, message: `Queue: ${command.action}` })),
    actions: () => [{ id: 'title:play', label: 'Play', run: vi.fn() }],
  }
}

function playing(over: Partial<NowPlaying> = {}): NowPlaying {
  return {
    title: 'Sintel',
    paused: false,
    position: 30,
    duration: 900,
    toggle: vi.fn(),
    seek: vi.fn(),
    setVolume: vi.fn(),
    kind: 'video',
    ref: 's-key-7',
    ...over,
  }
}

const song = (id: number, server = 'key', preview = false): Entry =>
  ({ key: `k${id}`, server, item: { id, title: `Song ${id}` }, ...(preview ? { preview: { url: '', ref: '' } } : {}) }) as unknown as Entry
const queueOf = (items: Entry[], index: number): Queue => ({ items, index, paused: false, repeat: 'off' })

describe('agent commands', () => {
  it('opens app pages, never sign-in or setup ones', async () => {
    const l = levers()
    expect(await runCommand({ type: 'navigate', path: '/search?q=sintel' }, l)).toEqual({ ok: true, message: 'Opened /search?q=sintel' })
    for (const path of ['/login', '/setup?x=1', '/connect/abc', '//evil.example', 'https://evil.example']) {
      expect((await runCommand({ type: 'navigate', path }, l)).ok).toBe(false)
    }
    expect(l.opened).toEqual(['/search?q=sintel'])
  })

  it('runs words, player controls, queues and the actions of what is open', async () => {
    const l = levers()
    expect(await runCommand({ type: 'say', text: 'play Sintel' }, l)).toEqual({ ok: true, message: 'Did: play Sintel' })
    expect(await runCommand({ type: 'player', command: 'pause' }, l)).toEqual({ ok: true, message: 'Player: pause' })
    expect(await runCommand({ type: 'player', command: 'seek', position: 600 }, l)).toEqual({ ok: true, message: 'Player: seek' })
    expect((await runCommand({ type: 'player', command: 'explode' }, l)).ok).toBe(false)
    expect(await runCommand({ type: 'play', items: ['s-key-1', 's-key-2'], index: 1 }, l)).toEqual({ ok: true, message: 'Queue of 2 from 1' })
    expect(await runCommand({ type: 'queue', action: 'clear' }, l)).toEqual({ ok: true, message: 'Queue: clear' })
    expect(await runCommand({ type: 'action', id: 'title:play' }, l)).toEqual({ ok: true, message: 'Play' })
    expect(await runCommand({ type: 'action', id: 'title:delete' }, l)).toEqual({ ok: false, message: 'No action title:delete here' })
    // A newer server's command.
    expect((await runCommand({ type: 'teleport' } as never, l)).ok).toBe(false)
  })

  it('keeps agents out when turned off, never the person’s own apps', () => {
    expect(mayRun('agent', false)).toBe(false)
    expect(mayRun(undefined, false)).toBe(false)
    expect(mayRun('agent', true)).toBe(true)
    expect(mayRun('app', false)).toBe(true)
  })

  it('names the app a command came from', () => {
    expect(remoteNotice('Office Mac', 'Paused')).toBe('Paused from Office Mac')
  })
})

describe('player controls from another app', () => {
  it('acts on a video as on music', () => {
    const now = playing()
    expect(playerControl({ type: 'player', command: 'seek', position: 600 }, now, null)).toEqual({ ok: true, message: 'Moved to 10:00' })
    expect(now.seek).toHaveBeenCalledWith(600)
    expect(playerControl({ type: 'player', command: 'volume', level: 0.5 }, now, null)).toEqual({ ok: true, message: 'Volume 50%' })
    expect(now.setVolume).toHaveBeenCalledWith(0.5)
    expect(playerControl({ type: 'player', command: 'toggle' }, now, null).message).toBe('Paused')
    // Already playing: play changes nothing.
    playerControl({ type: 'player', command: 'play' }, now, null)
    expect(now.toggle).toHaveBeenCalledTimes(1)
  })

  it('says why it can’t', () => {
    expect(playerControl({ type: 'player', command: 'toggle' }, null, null)).toEqual({ ok: false, message: 'Nothing is playing' })
    expect(playerControl({ type: 'player', command: 'next' }, playing(), null)).toEqual({ ok: false, message: 'Nothing after this' })
    expect(playerControl({ type: 'player', command: 'jump', index: 0 }, playing(), null).ok).toBe(false)
    expect(playerControl({ type: 'player', command: 'seek', position: 5 }, playing({ duration: 0 }), null).ok).toBe(false)
  })

  it('won’t play in a browser whose page wasn’t clicked yet, and says so', () => {
    vi.stubGlobal('navigator', { ...navigator, userActivation: { hasBeenActive: false } })
    const now = playing({ paused: true })
    expect(playerControl({ type: 'player', command: 'play' }, now, null).ok).toBe(false)
    expect(playerControl({ type: 'player', command: 'toggle' }, now, null).ok).toBe(false)
    expect(now.toggle).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
    expect(playerControl({ type: 'player', command: 'play' }, now, null).ok).toBe(true)
  })

  it('seeks no further than the end, and jumps within the queue', () => {
    const now = playing()
    playerControl({ type: 'player', command: 'seek', position: 5000 }, now, null)
    expect(now.seek).toHaveBeenCalledWith(900)
    const music = queueOf([song(1), song(2)], 0)
    expect(playerControl({ type: 'player', command: 'jump', index: 1 }, playing({ kind: 'music' }), music)).toEqual({ ok: true, message: 'Playing Song 2' })
    expect(playerControl({ type: 'player', command: 'jump', index: 2 }, playing({ kind: 'music' }), music).ok).toBe(false)
  })

  it('jumps by the place in the report’s queue, past previews and other servers’ songs', () => {
    queue.set(queueOf([song(1, 'other'), song(2), song(3, 'key', true), song(4)], 1))
    // The report lists Song 2 and Song 4: index 1 is Song 4, at 3 in the whole queue.
    expect(playerControl({ type: 'player', command: 'jump', index: 1 }, playing({ kind: 'music' }), queue.get())).toEqual({ ok: true, message: 'Playing Song 4' })
    expect(queue.get()!.index).toBe(3)
  })
})

describe('what plays, for remotes', () => {
  it('carries the queue’s library songs of the current server, with the index among them', () => {
    const music = queueOf([song(1, 'other'), song(2), song(3, 'key', true), song(4)], 3)
    const report = playingReport(playing({ kind: 'music', next: vi.fn() }), music, 1000)!
    expect(report.queue).toEqual(['s-key-2', 's-key-4'])
    expect(report.index).toBe(1)
    expect(report.can).toEqual({ next: true, previous: false, seek: true })
    expect(report.at).toBe(1000)
  })

  it('carries no queue for a video, and nothing when nothing plays', () => {
    expect(playingReport(playing(), queueOf([song(1)], 0))!.queue).toEqual([])
    expect(playingReport(null, null)).toBeNull()
  })

  it('reads refs back', () => {
    expect(parseRef('s-abc-def-42')).toEqual({ server: 'abc-def', id: 42 })
    expect(parseRef('nonsense')).toBeNull()
  })
})

describe('queue edits from another app', () => {
  const start = () => queue.set(queueOf([song(1, 'other'), song(2), song(3), song(4, 'key', true), song(5)], 1))
  describe('a station sent alone', () => {
  it('plays live, and something that is neither a song nor a radio is refused', async () => {
    servers.set([{ key: 'key', url: 'http://den.test', name: 'Den', token: 't', user: { id: 1 } as never }])
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    const fetch = vi.fn(async (input: Request) => {
      if (input.method === 'POST') return json([])
      const id = Number(new URL(input.url).pathname.split('/').pop())
      return json({ id, title: id === 5 ? 'FIP' : 'Sintel', kind: id === 5 ? 'station' : 'movie' })
    })
    vi.stubGlobal('fetch', fetch)
    expect(await playHere(['s-key-5'], 0)).toEqual({ ok: true, message: 'Playing FIP' })
    expect(current()).toBe('FIP')
    expect(await playHere(['s-key-6'], 0)).toEqual({ ok: false, message: 'None of these can play here' })
    vi.unstubAllGlobals()
  })
})

const titles = () => queue.get()!.items.map((e) => e.item.title)

  it('lists the songs another app sees', () => {
    start()
    expect(sameServerSongs(queue.get()).map(({ entry, i }) => [entry.item.id, i])).toEqual([[2, 1], [3, 2], [5, 4]])
  })

  it('moves a song, and refuses when the queue changed', async () => {
    start()
    expect(await editQueue({ type: 'queue', action: 'move', index: 2, to: 1, refs: ['s-key-5'] }, queue.get())).toEqual({ ok: true, message: 'Moved Song 5' })
    expect(titles()).toEqual(['Song 1', 'Song 2', 'Song 5', 'Song 3', 'Song 4'])
    expect(current()).toBe('Song 2')
    // Song 3 is no longer at 2.
    expect(await editQueue({ type: 'queue', action: 'move', index: 2, to: 0, refs: ['s-key-5'] }, queue.get())).toEqual({ ok: false, message: 'The queue changed; try again' })
  })

  it('removes songs by reference, and clears what comes next', async () => {
    start()
    expect((await editQueue({ type: 'queue', action: 'remove', refs: ['s-key-3', 's-key-9'] }, queue.get())).message).toBe('Removed 1 song')
    expect(titles()).toEqual(['Song 1', 'Song 2', 'Song 4', 'Song 5'])
    expect((await editQueue({ type: 'queue', action: 'remove', refs: ['s-key-9'] }, queue.get())).ok).toBe(false)
    await editQueue({ type: 'queue', action: 'clear' }, queue.get())
    expect(titles()).toEqual(['Song 1', 'Song 2'])
  })

  it('shuffles and sets repeat, as the report then says', async () => {
    start()
    await editQueue({ type: 'queue', action: 'shuffle' }, queue.get())
    await editQueue({ type: 'queue', action: 'repeat', mode: 'one' }, queue.get())
    const report = playingReport(playing({ kind: 'music' }), queue.get())!
    expect([report.shuffled, report.repeat]).toEqual([true, 'one'])
    expect((await editQueue({ type: 'queue', action: 'repeat', mode: 'forever' }, queue.get())).ok).toBe(false)
    await editQueue({ type: 'queue', action: 'unshuffle' }, queue.get())
    expect(titles()).toEqual(['Song 1', 'Song 2', 'Song 3', 'Song 4', 'Song 5'])
  })
})

describe('titles added to the queue from another app', () => {
  it('play next, or add after the other additions, without replacing what plays', async () => {
    servers.set([{ key: 'key', url: 'http://den.test', name: 'Den', token: 't', user: { id: 1 } as never }])
    const fetch = vi.fn(async (input: Request) => {
      const { ids } = (await input.json()) as { ids: number[] }
      return new Response(JSON.stringify(ids.map((id) => ({ id, title: `Song ${id}`, kind: 'track' }))), { headers: { 'content-type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetch)
    queue.set(queueOf([song(1), song(2)], 0))
    expect(await editQueue({ type: 'queue', action: 'next', refs: ['s-key-8'] }, queue.get())).toEqual({ ok: true, message: 'Playing next: Song 8' })
    expect((await editQueue({ type: 'queue', action: 'append', refs: ['s-key-9', 's-key-10'] }, queue.get())).message).toBe('Added to the queue: 2 songs')
    expect(titles()).toEqual(['Song 1', 'Song 8', 'Song 9', 'Song 10', 'Song 2'])
    expect(current()).toBe('Song 1')
    expect((await editQueue({ type: 'queue', action: 'append', refs: ['s-elsewhere-3'] }, queue.get())).ok).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe('a station sent alone', () => {
  it('plays live, and something that is neither a song nor a radio is refused', async () => {
    servers.set([{ key: 'key', url: 'http://den.test', name: 'Den', token: 't', user: { id: 1 } as never }])
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
    const fetch = vi.fn(async (input: Request) => {
      if (input.method === 'POST') return json([])
      const id = Number(new URL(input.url).pathname.split('/').pop())
      return json({ id, title: id === 5 ? 'FIP' : 'Sintel', kind: id === 5 ? 'station' : 'movie' })
    })
    vi.stubGlobal('fetch', fetch)
    expect(await playHere(['s-key-5'], 0)).toEqual({ ok: true, message: 'Playing FIP' })
    expect(current()).toBe('FIP')
    expect(await playHere(['s-key-6'], 0)).toEqual({ ok: false, message: 'None of these can play here' })
    vi.unstubAllGlobals()
  })
})

const titles = () => queue.get()!.items.map((e) => e.item.title)
const current = () => queue.get()!.items[queue.get()!.index]!.item.title
