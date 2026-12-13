// Listening history: Settings → Music apps links ListenBrainz with a token (a wrong one is
// refused), a track played to the end reaches it, past plays come in once; Last.fm is approved on
// its page and gets a loved track; turning ListenBrainz off sticks after a reload.
// Usage: LITHIUM_URL=… E2E_LISTENING_URL=<the stand-in services> BROWSER=chrome OUT_DIR=… node tests/e2e/scrobbling.mjs
// The golden fixture (owner `alex`, Daft Punk's "Aerodynamic"); the server talks to the stand-ins.
import { chromium, webkit } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.LITHIUM_URL ?? 'http://localhost:18817'
const fake = process.env.E2E_LISTENING_URL
if (!fake) throw new Error('E2E_LISTENING_URL: the stand-in services (the runner starts them)')
const name = process.env.BROWSER ?? 'chrome'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [${name}] ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const received = async () => (await fetch(`${fake}/received`)).json()
async function until(what, check, timeout = 15000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 250))
  }
  fail(`timed out: ${what}`)
}

const api = await session(base)
const find = async (parent, title) => (await api.get(`/items/${parent}/children`)).find((i) => i.title === title)
const found = await api.get(`/search?q=${encodeURIComponent('Daft Punk')}`)
const artist = (found.items ?? found).find((i) => i.kind === 'artist') ?? fail('no Daft Punk')
const album = await find(artist.id, 'Discovery')
const track = (await find(album.id, 'Aerodynamic')) ?? fail('no Aerodynamic')

const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill(PASSWORD)
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('Settings → Music apps → Listening history')
await page.goto(`${base}/settings/music-apps`)
await page.getByRole('button', { name: /^Listening history/ }).click()
const listenbrainz = page.getByRole('region', { name: 'ListenBrainz' })
const token = listenbrainz.getByRole('textbox', { name: 'User token' })

step('a wrong token is refused, the right one links ListenBrainz')
await token.fill('wrong')
await listenbrainz.getByRole('button', { name: 'Link' }).click()
await page.getByText('ListenBrainz refused this token').waitFor()
await token.fill('e2e-token')
await token.press('Enter')
await listenbrainz.getByText('alex-lb').waitFor()

step('a track played to the end reaches ListenBrainz, once')
// As the player reports it: halfway, then at the end (the player is covered by player.mjs).
await api.put(`/items/${track.id}/progress`, { position: 100, duration: 200 })
await api.put(`/items/${track.id}/progress`, { position: 199, duration: 200 })
const singles = async () => (await received()).listens.filter((l) => l.listen_type === 'single')
await until('the listen', async () => (await singles()).length === 1)
const sent = (await singles())[0].payload[0].track_metadata
if (sent.track_name !== 'Aerodynamic' || sent.artist_name !== 'Daft Punk' || sent.release_name !== 'Discovery') fail(`sent ${JSON.stringify(sent)}`)
await page.reload()
await page.getByRole('button', { name: /^Listening history/ }).click()
await listenbrainz.getByText(/last play sent/).waitFor()

step('past plays come in: two of Aerodynamic, one of a track that isn’t here')
await listenbrainz.getByRole('button', { name: 'Import past plays' }).click()
await listenbrainz.getByText('2 plays added, 1 play of tracks that aren’t in your libraries.', { exact: false }).waitFor({ timeout: 20000 })
await listenbrainz.getByRole('button', { name: 'Import past plays' }).click()
await listenbrainz.getByText(/0 plays added/).waitFor({ timeout: 20000 })
if ((await singles()).length !== 1) fail('imported plays were sent back')

step('Last.fm: approved on its page, then linked')
const lastfm = page.getByRole('region', { name: 'Last.fm' })
await lastfm.getByRole('button', { name: 'Connect Last.fm' }).click()
const [approve] = await Promise.all([context.waitForEvent('page'), lastfm.getByRole('link', { name: 'open Last.fm' }).click()])
await approve.getByText('Lithium is approved').waitFor()
await approve.close()
await lastfm.getByText('alex-fm').waitFor({ timeout: 15000 })

step('a favorite is loved on Last.fm')
const favorites = await api.get('/playlists/builtin/favorites')
await api.post(`/playlists/${favorites.id}/items`, { item_ids: [track.id] })
await until('the love', async () => (await received()).lastfm.some((c) => c.method === 'track.love' && c.track === 'Aerodynamic'))
await page.screenshot({ path: `${out}/scrobbling-${name}.png`, fullPage: true })

step('ListenBrainz off, kept after a reload')
await listenbrainz.getByRole('switch', { name: 'Send plays to ListenBrainz' }).click()
await until('saved off', async () => (await api.get('/me/scrobblers')).linked.find((l) => l.kind === 'listenbrainz')?.enabled === false)
await page.reload()
await page.getByRole('button', { name: /^Listening history/ }).click()
if (await listenbrainz.getByRole('switch', { name: 'Send plays to ListenBrainz' }).isChecked()) fail('ListenBrainz came back on')

if (errors.length) fail(`page errors: ${errors.join('; ')}`)
await browser.close()
step('done')
