import { describe, expect, it } from 'vitest'
import { createClient } from '../src/api'
import { type AppCommand, type AppPlaying, catalog, type Command, type Ctx, openAll, playbackCommands, serverCommands, titleCommands } from '../src/commands'

type Call = { method: string; path: string; body?: unknown }

/** A server answering `routes` (`"GET /downloads"` → JSON), recording what it was asked. */
function fakeServer(key: string, admin: boolean, routes: Record<string, unknown>) {
  const calls: Call[] = []
  const api = createClient('http://lithium.test', 'token', async (input) => {
    const request = input as Request
    const url = new URL(request.url)
    const path = url.pathname.replace('/api/v1', '') + url.search
    const text = await request.text()
    calls.push({ method: request.method, path, body: text ? JSON.parse(text) : undefined })
    const route = `${request.method} ${url.pathname.replace('/api/v1', '')}`
    const body = route in routes ? routes[route] : request.method === 'GET' ? [] : {}
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  return { server: { key, name: key === 'k' ? 'Den' : key, admin, api }, calls }
}

/** An app that records the commands it gets. */
function fakeApp(playing: AppPlaying | null) {
  const sent: AppCommand[] = []
  return { app: { server: 'k', id: 1, send: async (c: AppCommand) => (sent.push(c), 'ok'), playing: async () => playing }, sent }
}

const find = (rows: Command[], label: string) => {
  const row = rows.find((r) => r.label === label)
  if (!row) throw new Error(`no ${label} in ${rows.map((r) => r.label).join(', ')}`)
  return row
}

const download = { id: 7, name: 'Sintel.2010', state: 'downloading', progress: 0.5, download_speed: 1_000_000, upload_speed: 0, eta_seconds: 90, queue_position: 2 }

describe('server commands', () => {
  it('are only offered to admins', () => {
    const user = fakeServer('k', false, {})
    expect(serverCommands({ servers: [user.server], app: null })).toEqual([])
    const admin = fakeServer('k', true, {})
    expect(serverCommands({ servers: [admin.server], app: null }).map((c) => c.label)).toEqual(['Downloads', 'Requests', 'Jobs', 'Server stats', 'Libraries', 'Wanted'])
  })

  it('pause a download, and ask before removing its files', async () => {
    const { server, calls } = fakeServer('k', true, { 'GET /downloads': { downloads: [download] } })
    const rows = await find(serverCommands({ servers: [server], app: null }), 'Downloads').open!('')
    const row = find(rows, 'Sintel.2010')
    expect(row.detail).toContain('50%')
    const actions = await row.open!('')
    expect(actions.map((a) => a.label)).toEqual(['Pause', 'Move to top', 'Remove', 'Remove with its files'])
    await find(actions, 'Pause').run!()
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/downloads/7/pause' })
    const files = find(actions, 'Remove with its files')
    expect(files.confirm).toBeTruthy()
    expect(files.danger).toBe(true)
    await files.run!()
    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/downloads/7?delete_files=true' })
  })

  it('refuse a request with the reason given', async () => {
    const request = { id: 3, title: 'Heat', year: 1995, kind: 'movie', user_name: 'Sam', state: 'pending', provider_id: '949', user_id: 2, created_at: '' }
    const { server, calls } = fakeServer('k', true, { 'GET /requests': [request] })
    const [row] = await find(serverCommands({ servers: [server], app: null }), 'Requests').open!('')
    expect(calls[0]!.path).toBe('/requests?scope=all&status=pending')
    const why = find(await row!.open!(''), 'Refuse with a reason…')
    expect(why.ask).toBeTruthy()
    await why.run!('Not in 4K')
    expect(calls.at(-1)).toEqual({ method: 'POST', path: '/requests/3/refuse', body: { reason: 'Not in 4K' } })
  })

  it('offer what each job allows', async () => {
    const job = { id: 'scan', name: 'Library scan', state: 'paused', controls: ['cancel', 'pause'], left: 4, done: 1, started_at: 0 }
    const { server, calls } = fakeServer('k', true, { 'GET /activity': { jobs: [job, { ...job, id: 'art', name: 'Artwork', state: 'running', controls: [] }], finished: [] } })
    const rows = await find(serverCommands({ servers: [server], app: null }), 'Jobs').open!('')
    expect(find(rows, 'Artwork').open).toBeUndefined()
    const actions = await find(rows, 'Library scan').open!('')
    expect(actions.map((a) => a.label)).toEqual(['Resume', 'Cancel'])
    await actions[0]!.run!()
    expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/activity/scan/resume' })
  })

  it('open one kind across servers, each named', async () => {
    const den = fakeServer('k', true, { 'GET /downloads': { downloads: [download] } })
    const loft = fakeServer('loft', true, { 'GET /downloads': { downloads: [{ ...download, id: 8 }] } })
    const rows = await openAll({ servers: [den.server, loft.server], app: null }, 'downloads')
    expect(rows.filter((r) => r.label === 'Sintel.2010').map((r) => r.group)).toEqual(['Downloads · Den', 'Downloads · loft'])
  })
})

const song: AppPlaying = { ref: 's-k-11', title: 'Out of It', kind: 'music', position: 10, at: 0, duration: 200, paused: true, volume: 1, can: { next: true, previous: false, seek: true }, queue: ['s-k-10', 's-k-11', 's-k-12'], index: 1, shuffled: false, repeat: 'off' }

describe('playback commands', () => {
  it('follow what plays, labelled like the app’s own', () => {
    const { server } = fakeServer('k', false, {})
    const { app } = fakeApp(song)
    const labels = playbackCommands({ servers: [server], app }, song).map((c) => c.label)
    expect(labels).toEqual(['Play music', 'Next track', 'Repeat all', 'Shuffle on', 'Louder', 'Softer', 'Queue', 'Clear the rest of the queue', 'Move playback', 'Stop'])
    expect(playbackCommands({ servers: [server], app }, null)).toEqual([])
  })

  it('move the queue to another app, then stop here', async () => {
    const { server, calls } = fakeServer('k', false, {
      'GET /apps': [
        { id: 1, device: 'This Mac', mine: true, this_app: false },
        { id: 9, device: 'Living room', mine: true, this_app: false },
      ],
      'POST /apps/9/command': { ok: true, message: 'Playing' },
    })
    const { app, sent } = fakeApp(song)
    const ctx: Ctx = { servers: [server], app }
    const devices = await find(playbackCommands(ctx, song), 'Move playback').open!('')
    expect(devices.map((d) => d.label)).toEqual(['Living room'])
    expect(await devices[0]!.run!()).toBe('Playing on Living room')
    expect(calls.at(-1)).toEqual({ method: 'POST', path: '/apps/9/command', body: { type: 'play', items: song.queue, index: 1, position: 10 } })
    expect(sent).toEqual([{ type: 'player', command: 'stop' }])
  })

  it('add an album to the queue without replacing it', async () => {
    const { server } = fakeServer('k', false, { 'GET /items/5/playable': [{ id: 50 }, { id: 51 }] })
    const { app, sent } = fakeApp(song)
    const album = { id: 5, kind: 'album', title: 'Out of It', position: 0, watched: false } as never
    const actions = titleCommands({ servers: [server], app }, server, album)
    expect(actions.map((a) => a.label)).toEqual(['Tracks', 'Play', 'Shuffle', 'Play next', 'Add to queue', 'Open in Lithium'])
    await find(actions, 'Add to queue').run!()
    expect(sent).toEqual([{ type: 'queue', action: 'append', refs: ['s-k-50', 's-k-51'] }])
    // What plays closes the palette or Raycast; marking watched doesn't.
    expect(actions.filter((a) => a.closes).map((a) => a.label)).toEqual(['Play', 'Shuffle', 'Play next', 'Add to queue', 'Open in Lithium'])
  })

  it('play a movie by opening it to play, and say when no app is open', async () => {
    const { server } = fakeServer('k', false, {})
    const { app, sent } = fakeApp(null)
    const movie = { id: 4, kind: 'movie', title: 'Sintel', position: 30, watched: false } as never
    const actions = titleCommands({ servers: [server], app }, server, movie)
    expect(actions.map((a) => a.label)).toEqual(['Resume', 'Play from the beginning', 'Mark watched', 'Open in Lithium'])
    expect(actions.find((a) => a.label === 'Mark watched')?.closes).toBeUndefined()
    await actions[0]!.run!()
    expect(sent).toEqual([{ type: 'navigate', path: '/title/s-k-4?do=play' }])
    await expect(titleCommands({ servers: [server], app: null }, server, movie)[0]!.run!()).rejects.toThrow('No Lithium app is open')
  })
})

describe('browsing music', () => {
  it('goes from an artist to its albums, and an album to its tracks', async () => {
    const { server, calls } = fakeServer('k', false, {
      'GET /items/1/children': [{ id: 5, kind: 'album', title: 'Out of It', year: 2003, position: 0, watched: false }],
      'GET /items/5/children': [{ id: 50, kind: 'track', title: 'Overreacting', index_number: 1, length: 247, position: 0, watched: false }],
    })
    const ctx: Ctx = { servers: [server], app: null }
    const artist = { id: 1, kind: 'artist', title: 'Brad Sucks', position: 0, watched: false } as never
    const albums = await find(titleCommands(ctx, server, artist), 'Albums').open!('')
    expect(albums.map((a) => [a.label, a.hint, a.group])).toEqual([['Out of It', '2003', 'Albums · Brad Sucks']])
    const tracks = await find(await albums[0]!.open!(''), 'Tracks').open!('')
    expect(tracks.map((t) => [t.label, t.hint])).toEqual([['Overreacting', '1 · 4:07']])
    expect((await tracks[0]!.open!('')).map((a) => a.label)).toEqual(['Play', 'Play next', 'Add to queue', 'Open in Lithium'])
    expect(calls.map((c) => c.path)).toEqual(['/items/1/children', '/items/5/children'])
  })
})

describe('the whole catalog', () => {
  it('has the library for everyone', () => {
    const { server } = fakeServer('k', false, {})
    expect(catalog({ servers: [server], app: null }, null).map((c) => c.label)).toEqual(['Continue watching', 'Recently added'])
  })
})
