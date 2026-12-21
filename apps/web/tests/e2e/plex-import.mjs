// Plex import, for one person: Rita (not an admin) opens Watch history and signs in with Plex. Her account
// opens one server, shared with her; she picks it, ticks its playlist and presses Import now. Without the
// films' library nothing comes, and the card says why; given it, the next import brings them. The card counts
// what came over and says why there's no dated history; Heat is watched on her account only, and the
// playlist is hers. Disconnect, and the card offers to sign in again; what came over stays.
// Usage: BASE_URL=… PLEX_PORT=… OUT_DIR=… node tests/e2e/plex-import.mjs
// The server is the golden fixture, started with LITHIUM_PLEX_TV at the stand-in on PLEX_PORT: plex.tv and
// the shared Plex server are one stand-in, started here.
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18803'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const port = Number(process.env.PLEX_PORT)
if (!port) throw new Error('PLEX_PORT is the stand-in Plex the server was started with')
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const same = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
}

const here = `http://127.0.0.1:${port}`
const list = (Metadata) => ({ MediaContainer: { size: Metadata.length, totalSize: Metadata.length, Metadata } })
const answers = {
  // plex.tv: a code, approved at once, for an account that opens Den (shared with it).
  '/api/v2/pins': () => ({ id: 7, code: 'RITA' }),
  '/api/v2/pins/7': () => ({ authToken: 'rita-account' }),
  '/api/v2/user': () => ({ uuid: 'u-rita', username: 'rita.plex' }),
  '/api/v2/resources': () => [
    { provides: 'server', clientIdentifier: 'srv-den', name: 'Den', owned: false, accessToken: 'den-token', connections: [{ uri: here, local: true }] },
  ],
  // Den: one film library, where Rita watched Heat and rated it, and one playlist.
  '/identity': () => ({}),
  '/library/sections': () => ({ MediaContainer: { Directory: [{ key: '1', type: 'movie', title: 'Films' }] } }),
  '/library/sections/1/all': () =>
    list([
      { ratingKey: 'heat', title: 'Heat', year: 1995, viewCount: 1, duration: 10_000, lastViewedAt: 1767261600, userRating: 8 },
      { ratingKey: 'gone', title: 'Nowhere', year: 2020 },
    ]),
  '/library/sections/1/collections': () => list([]),
  '/playlists': () => list([{ ratingKey: 'p1', title: 'Late films', leafCount: 2 }]),
  '/playlists/p1/items': () => list([{ ratingKey: 'heat' }, { ratingKey: 'gone' }]),
}
const plex = createServer((req, res) => {
  const answer = answers[new URL(req.url, here).pathname]
  res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(answer?.() ?? {}))
})
await new Promise((ok) => plex.listen(port, '127.0.0.1', ok))

const rita = await session(base, 'rita')
const alex = await session(base)
// People see the libraries an admin gives them: Rita gets the films only after a first import.
const movies = (await alex.get('/libraries')).find((l) => l.name === 'Movies')
const ritaId = (await alex.get('/users')).find((u) => u.username === 'rita').id
await alex.put(`/users/${ritaId}/libraries`, { library_ids: [] })
const heat = async (api) => {
  const listed = await api.get(`/libraries/${movies.id}/items?limit=50`)
  const film = (listed.items ?? listed).find((i) => i.title === 'Heat')
  if (!film) throw new Error('Heat is not in Movies')
  return api.get(`/items/${film.id}`)
}
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('rita')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('Watch history: the Plex card; sign in with Plex, the code shows, then the account')
  await page.goto(`${base}/settings/watch-history`)
  await page.getByRole('button', { name: /^Plex/ }).click()
  await page.getByRole('button', { name: 'Sign in with Plex' }).click()
  await page.getByText('RITA').waitFor()
  await page.getByText('Signed in to Plex as rita.plex').waitFor({ timeout: 15_000 })

  step('the server shared with her, then its playlist')
  await page.getByRole('combobox', { name: 'Plex server' }).click()
  await page.getByRole('option', { name: 'Den (shared)' }).click()
  await page.getByRole('checkbox', { name: /Late films/ }).click()
  await page.getByRole('checkbox', { name: /Late films/, checked: true }).waitFor()

  step("Import now without the films' library: nothing comes, and the card says why")
  await page.getByRole('button', { name: 'Import now' }).click()
  await page.getByText(/^Imported .*Nothing new · 2 titles in libraries they can’t see/).waitFor({ timeout: 30_000 })
  if ((await rita.get('/playlists')).some((p) => p.name === 'Late films')) throw new Error('a playlist of titles Rita can’t see came over')

  step('given the films, Import now: the counts, why no dated plays, and what Lithium lacks')
  await alex.put(`/users/${ritaId}/libraries`, { library_ids: [movies.id] })
  await page.getByRole('button', { name: 'Import now' }).click()
  await page.getByText(/^Imported .*1 watched or resumed/).waitFor({ timeout: 30_000 })
  await page.getByText(/dated plays only to the server's owner/).waitFor()
  await page.getByText('Not in Lithium (').click()
  await page.getByText('Nowhere (2020)').waitFor()
  await page.screenshot({ path: `${out}/plex-import.png` })

  step('Heat is watched on her account, not on Alex’s; the playlist is hers')
  same([(await heat(rita)).watched, (await heat(alex)).watched], [true, false], 'Heat watched (Rita, Alex)')
  const playlists = (await rita.get('/playlists')).filter((p) => p.name === 'Late films')
  same(playlists.length, 1, 'her copies of Late films')
  if ((await alex.get('/integrations')).length) throw new Error("the admin's connections list Rita's Plex")

  step('Disconnect: the card offers to sign in again; Heat stays watched')
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await page.getByRole('button', { name: 'Sign in with Plex' }).waitFor()
  same((await heat(rita)).watched, true, 'Heat watched after disconnecting')
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('plex-import: ok')
} finally {
  await browser.close()
  plex.close()
}
