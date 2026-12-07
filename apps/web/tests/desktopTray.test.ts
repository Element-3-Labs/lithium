import { describe, expect, it, vi } from 'vitest'
import { albumPalette, inTurns, trayFind, trayFindAll, trayState } from '../src/lib/desktopTray'

const searched = vi.hoisted(() => ({ items: [] as unknown[] }))
vi.mock('../src/lib/servers', async (real) => ({
  ...(await real<object>()),
  api: (key: string) => ({
    GET: async () => {
      if (key === 'down') throw new Error('unreachable')
      return { data: { items: searched.items, people: [] }, response: new Response() }
    },
  }),
}))
import type { NowPlaying } from '../src/lib/mediaSession'
import type { OpenApp } from '../src/lib/remote'

const now: NowPlaying = { title: 'Song', subtitle: 'Artist · Album', poster: '/art.jpg', server: 'home', paused: false, position: 30, duration: 200, kind: 'video', volume: 0.5, toggle: vi.fn(), seek: vi.fn(), next: vi.fn() }
const app = (id: number, report: unknown): OpenApp => ({ id, device: `App ${id}`, person: 'Alex', user_id: 1, mine: true, this_app: false, report: report as OpenApp['report'] })

describe('what the tray’s mini player shows', () => {
  it('nothing playing and no other app', () => {
    expect(trayState(null, null, null, null)).toEqual({ here: null, hereServer: null, queue: [], apps: [], appsServer: null, colors: null })
  })

  it('what plays here, as a remote sees it, from the last published reading', () => {
    const state = trayState({ now, at: 1_000 }, null, [], 'home')
    expect(state.hereServer).toBe('home')
    expect(state.here).toMatchObject({ title: 'Song', subtitle: 'Artist · Album', poster: '/art.jpg', paused: false, position: 30, at: 1_000, duration: 200, volume: 0.5 })
    expect(state.here?.can).toEqual({ next: true, previous: false, seek: true })
    // Plain data only: it crosses to another window.
    expect(JSON.parse(JSON.stringify(state))).toEqual(state)
  })

  it('what comes after the playing song, each with its place in the whole queue and its length', () => {
    const song = (id: number, title: string, length?: number) => ({ key: `k${id}`, server: 'home', item: { id, title, poster_url: null, length } as never, artist: 'Artist', album: 'Album' })
    const music = { items: [song(1, 'One'), song(2, 'Two'), song(3, 'Three', 185), song(4, 'Four')], index: 1, paused: false, repeat: 'off' as const }
    const state = trayState({ now: { ...now, kind: 'music' }, at: 0 }, music, [], 'home')
    expect(state.queue.map((s) => [s.index, s.title, s.length, s.line])).toEqual([
      [2, 'Three', 185, 'Artist · Album'],
      [3, 'Four', 0, 'Artist · Album'],
    ])
    // The playing song's artwork palette; none without one.
    const palette = { background: '#101820', accent: '#f0a020', text: '#000000' }
    const coloured = { ...music, items: music.items.map((s, i) => (i === 1 ? { ...s, item: { ...(s.item as object), colors: palette } as never } : s)) }
    expect(trayState({ now: { ...now, kind: 'music' }, at: 0 }, coloured, [], 'home').colors).toEqual(palette)
    expect(state.colors).toBeNull()
    // A queue restored at start (marked closed) whose music plays: listed too.
    expect(trayState({ now: { ...now, kind: 'music' }, at: 0 }, { ...music, closed: true }, [], 'home').queue).toHaveLength(2)
    // A video plays: no queue.
    expect(trayState({ now, at: 0 }, music, [], 'home').queue).toEqual([])
  })

  it('a song without a palette takes its album’s, read once', async () => {
    const palette = { background: '#101820', accent: '#f0a020', text: '#000000' }
    const music = { items: [{ key: 'k1', server: 'home', albumId: 7, item: { id: 1, title: 'Song', poster_url: null } as never }], index: 0, paused: false, repeat: 'off' as const }
    const read = vi.fn(async () => palette)
    const then = vi.fn()
    expect(albumPalette(music, then, read)).toBeNull()
    await vi.waitFor(() => expect(then).toHaveBeenCalledOnce())
    expect(albumPalette(music, then, read)).toEqual(palette)
    expect(read).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalledWith('home', 7)
  })

  it('the other apps: what each plays, or that it is too old to control', () => {
    const playing = { ref: 's-home-1', title: 'Film', kind: 'video', position: 10, at: 0, duration: 100, paused: true, volume: 1 }
    const state = trayState(null, null, [app(2, { playing }), app(3, { now_playing: 'Old song' }), app(4, null)], 'home')
    expect(state.apps).toEqual([
      { id: 2, device: 'App 2', playing, tooOld: false },
      { id: 3, device: 'App 3', playing: null, tooOld: true },
      { id: 4, device: 'App 4', playing: null, tooOld: false },
    ])
    expect(state.appsServer).toBe('home')
  })

  it('music found to add: songs, albums and artists only, with what places them', async () => {
    const hit = (id: number, kind: string, context?: string) => ({ item: { id, kind, title: `T${id}`, poster_url: null }, context })
    searched.items = [hit(1, 'movie'), hit(2, 'artist'), hit(3, 'track', 'Muse · Origin'), hit(4, 'show'), hit(5, 'album', 'Muse')]
    expect(await trayFind('home', ' mu ')).toEqual([
      { id: 2, kind: 'artist', title: 'T2', line: null, poster: null, server: 'home' },
      { id: 3, kind: 'track', title: 'T3', line: 'Muse · Origin', poster: null, server: 'home' },
      { id: 5, kind: 'album', title: 'T5', line: 'Muse', poster: null, server: 'home' },
    ])
    expect(await trayFind('home', '  ')).toEqual([])
  })

  it('found on every server: in turns, and null only when none answered', async () => {
    const f = (server: string, id: number) => ({ id, kind: 'track', title: `T${id}`, line: null, poster: null, server })
    expect(inTurns([[f('a', 1), f('a', 2), f('a', 3)], [f('b', 9)], []]).map((x) => `${x.server}${x.id}`)).toEqual(['a1', 'b9', 'a2', 'a3'])
    expect(inTurns([Array.from({ length: 40 }, (_, i) => f('a', i))])).toHaveLength(30)
    searched.items = [{ item: { id: 7, kind: 'album', title: 'T7', poster_url: null } }]
    expect((await trayFindAll(['home', 'down', 'work'], 'x'))?.map((x) => x.server)).toEqual(['home', 'work'])
    expect(await trayFindAll(['down'], 'x')).toBeNull()
  })
})
