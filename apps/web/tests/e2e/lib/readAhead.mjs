// What the read-ahead e2e scripts share (appletv-read-ahead.mjs, iphone-video-read-ahead.mjs): the bench
// film, a stand-in in front of the server that forwards everything and can hold the stream's segments,
// and the checks of a film that plays on from the cache while the server holds them.
import { createServer } from 'node:http'
import { connect } from 'node:net'

export const step = (text) => console.log(`• ${text}`)
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const SEGMENT_SECONDS = 4

/** Signed in as alex on `base`: the API, and Long Run's item and file. */
export async function benchFilm(base) {
  const { token } = await (await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alex', password: 'a long password' }) })).json()
  const api = async (method, path, body) => {
    const r = await fetch(`${base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
    return r.status === 204 ? null : r.json()
  }
  const library = (await api('GET', '/libraries')).find((l) => l.name === 'Bench films')
  const listing = await api('GET', `/libraries/${library.id}/items`)
  const film = (listing.items ?? listing).find((i) => /Long Run/.test(i.title))
  const fileId = ((await api('GET', `/items/${film.id}`)).files ?? [])[0]?.id
  if (!fileId) throw new Error('the bench film has no file')
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  return { token, api, film, fileId, key }
}

/**
 * The stand-in, on a free port of 127.0.0.1. `bitrate`: a film's playback request asks for it (the
 * person's "Play with…" choice), so the server converts it. WebSockets (the app's live events) pass through.
 */
export async function standIn(base, { bitrate } = {}) {
  const target = new URL(base)
  const state = { asked: [], holding: false, held: [] }
  const proxy = createServer(async (req, res) => {
    const segment = req.url.match(/\/seg(\d+)\.m4s/)
    if (segment) state.asked.push({ at: Date.now(), n: Number(segment[1]), by: req.headers['user-agent'] ?? '' })
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    let body = chunks.length ? Buffer.concat(chunks) : undefined
    if (bitrate && body && req.method === 'POST' && /^\/api\/v1\/files\/\d+\/playback$/.test(req.url)) body = JSON.stringify({ ...JSON.parse(body), max_bitrate: bitrate })
    const forward = async () => {
      try {
        const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => k !== 'content-length'))
        const upstream = await fetch(`${target.origin}${req.url}`, { method: req.method, headers: { ...headers, host: target.host }, body })
        res.writeHead(upstream.status, Object.fromEntries([...upstream.headers].filter(([k]) => !['content-encoding', 'transfer-encoding', 'connection', 'content-length'].includes(k))))
        res.end(Buffer.from(await upstream.arrayBuffer()))
      } catch {
        res.writeHead(502).end()
      }
    }
    if (segment && state.holding) state.held.push(forward)
    else await forward()
  })
  proxy.on('upgrade', (req, socket, head) => {
    const upstream = connect(Number(target.port), target.hostname, () => {
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${k === 'host' ? target.host : v}`).join('\r\n')}\r\n\r\n`)
      upstream.write(head)
      upstream.pipe(socket).pipe(upstream)
    })
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  })
  await new Promise((ok) => proxy.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${proxy.address().port}`, state, close: () => proxy.close() }
}

/** The open app on the server that `pick` matches, once it reports (90 s at most). */
export async function openApp(api, pick) {
  for (let i = 0; ; i++) {
    const app = (await api('GET', '/apps')).find(pick)
    if (app) return app
    if (i > 90) throw new Error(`the app never reported to the server: ${JSON.stringify(await api('GET', '/apps'))}`)
    await sleep(1000)
  }
}

/**
 * The film plays (started by the caller) through the cache: loaded minutes ahead within a minute,
 * then 60 s of play while the server holds every segment, and no stall logged. `shot(name)` takes a screenshot.
 */
export async function playsOnFromTheCache({ api, app, stand, shot }) {
  // A report is the position at `at`: while not paused, it runs on from there.
  const report = async () => (await api('GET', '/apps')).find((a) => a.id === app.id)?.report
  const position = async () => {
    const p = (await report())?.playing
    return p ? p.position + (p.paused ? 0 : (Date.now() - p.at) / 1000) : 0
  }
  for (let i = 0; (await position()) < 2; i++) {
    if (i > 60) {
      shot('not-started')
      throw new Error(`the film never started: ${stand.state.asked.length} segments asked, the app reports ${JSON.stringify(await report())}`)
    }
    await sleep(1000)
  }

  step('within a minute of play, the stream is loaded minutes past the position')
  let ahead = 0
  for (let i = 0; i < 60 && ahead < 120; i++) {
    await sleep(1000)
    const last = Math.max(...stand.state.asked.map((a) => a.n), 0)
    ahead = (last + 1) * SEGMENT_SECONDS - (await position())
  }
  console.log(`  ${Math.round(ahead)} s loaded past the position`)
  if (ahead < 120) throw new Error(`only ${Math.round(ahead)} s loaded ahead: the cache isn't reading ahead (segments asked by ${[...new Set(stand.state.asked.map((a) => a.by))].join(' | ')})`)
  shot('playing')

  step('the server stops answering segments for 60 s: the film plays on')
  stand.state.holding = true
  const before = await position()
  await sleep(60_000)
  const after = await position()
  stand.state.holding = false
  const waiting = stand.state.held.splice(0)
  for (const forward of waiting) void forward()
  console.log(`  played ${Math.round(after - before)} s while the server held ${waiting.length} segment requests`)
  if (after - before < 45) throw new Error(`the film moved only ${Math.round(after - before)} s in the minute the server held segments`)

  step('no stall was reported for it')
  const stalls = (await api('GET', '/server/logs')).filter((l) => l.message === 'playback stalled')
  if (stalls.length) throw new Error(`stalls: ${stalls.map((l) => JSON.stringify(l.fields)).join(' | ')}`)
}
