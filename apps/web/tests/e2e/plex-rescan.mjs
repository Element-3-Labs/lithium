// Plex rescan: the server's Plex (a stand-in, whose Movies library is the Films folder) is asked to scan The
// Matrix's folder, alone, once its download is in Films. Alex then turns "Rescan Plex after each download" off
// on the Plex card, from the keyboard; it stays off after a reload, and the next download (Heat) asks Plex
// nothing.
// Usage: BASE_URL=… SEEDER_URL=… FILMS=<an empty folder> OUT_DIR=… node tests/e2e/plex-rescan.mjs
// The server is the golden fixture (owner `alex`, a TMDB key: the films are looked up there); the seeder is a
// second server. The feed, the tracker and the films are the script's own (lib/torrents.mjs).
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { film, seeder, signIn, swarm, until } from './lib/torrents.mjs'

const base = process.env.BASE_URL
const films = process.env.FILMS
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

// Plex: a Movies library in the Films folder; every refresh asked is kept.
const refreshes = []
const plex = createServer((req, res) => {
  const url = new URL(req.url, 'http://plex')
  const refresh = url.pathname.match(/^\/library\/sections\/(\w+)\/refresh$/)
  if (refresh) refreshes.push({ section: refresh[1], path: url.searchParams.get('path') })
  const answer = url.pathname === '/library/sections' ? { MediaContainer: { Directory: [{ key: '1', type: 'movie', title: 'Movies', Location: [{ path: films }] }] } } : {}
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
})
await new Promise((ok) => plex.listen(0, '127.0.0.1', ok))
const plexUrl = `http://127.0.0.1:${plex.address().port}`

const net = await swarm()
const make = (name, options) => net.torrent(film(join(out, 'made', `${name}.mp4`), options))
const matrix = make('The.Matrix.1999.1080p.WEB-DL.x264-LITH', { seconds: 6 })
const heat = make('Heat.1995.1080p.WEB-DL.x264-LITH', { seconds: 6, hue: 270 })
const source = await seeder(process.env.SEEDER_URL, net)
await source.seed(matrix, heat)

const api = await session(base)
const library = await api.post('/libraries', { name: 'Films', kind: 'movies', folders: [films] })
await api.post('/integrations', { kind: 'plex', name: 'Claudy', url: plexUrl, secret: 'plex-e2e-token', options: { plex_tv: plexUrl, playlist_keys: [] } })
const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

/** `provider_id` wanted in Films, its `torrent` grabbed: done once it's in the library. */
async function download(provider_id, torrent) {
  const wanted = await api.post('/wanted', { library_id: library.id, kind: 'movie', provider_id, search: false })
  const grabbed = await api.post('/downloads', { link: torrent.link, wanted_id: wanted.id })
  return until(`${torrent.name} is in Films`, async () => {
    const d = (await api.get('/downloads')).downloads.find((d) => d.id === grabbed.id)
    if (d?.import_error) fail(`${torrent.name} wasn't imported: ${d.import_error}`)
    return d?.imported_at && d
  }, 90_000)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
try {
  step('The Matrix downloads into Films: Plex scans its folder, in Movies, and nothing else')
  await download('603', matrix)
  const folder = join(films, 'The Matrix (1999)')
  await until('Plex is asked to scan The Matrix', () => refreshes.length > 0, 10_000)
  await new Promise((r) => setTimeout(r, 500))
  if (JSON.stringify(refreshes) !== JSON.stringify([{ section: '1', path: folder }])) fail(`Plex was asked ${JSON.stringify(refreshes)}, not to scan ${folder}`)

  step('on the Plex card, "Rescan Plex after each download" is on; Alex turns it off from the keyboard')
  const page = await signIn(browser, base, errors)
  const openCard = async () => {
    await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/connections`)
    await page.getByRole('button', { name: /^Plex/ }).click()
    await page.getByText('Connected to Claudy').waitFor()
  }
  await openCard()
  const rescan = page.getByRole('switch', { name: 'Rescan Plex after each download' })
  await page.getByRole('heading', { name: 'After each download' }).waitFor()
  if ((await rescan.getAttribute('aria-checked')) !== 'true') fail('the rescan should start on')
  await rescan.focus()
  await page.keyboard.press('Space')
  await until('the option is saved off', async () => (await api.get('/integrations')).find((c) => c.kind === 'plex')?.options?.rescan === false)
  await page.screenshot({ path: `${out}/plex-rescan.png` })
  await openCard()
  if ((await rescan.getAttribute('aria-checked')) !== 'false') fail('the rescan should stay off after a reload')

  step('Heat downloads into Films: Plex is asked nothing more')
  await download('949', heat)
  await new Promise((r) => setTimeout(r, 1500))
  if (refreshes.length !== 1) fail(`Plex was asked again: ${JSON.stringify(refreshes)}`)
  if (errors.length) fail(`page errors: ${errors.join('; ')}`)
  console.log('plex-rescan: ok')
} finally {
  await browser.close()
  plex.close()
  net.close()
}
