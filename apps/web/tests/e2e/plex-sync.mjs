// Plex sync: an admin opens the Plex card, ticks a playlist and syncs: the copy lists what Lithium has in
// Plex's order. Reordered in Plex, with a track put in the middle, the next sync follows; a song added in
// Lithium stays, last. "Override from Plex (Claudy)…" makes the playlist again as Plex has it. A Plex that
// doesn't answer says so on the card instead of loading for ever.
// Usage: BASE_URL=http://localhost:18803 OUT_DIR=… node tests/e2e/plex-sync.mjs
// The server is the golden fixture (owner `alex`, Daft Punk's Discovery and Muse's Origin of Symmetry). The
// stand-in Plex is started here; the connection is made through the API, as signing in happens at plex.tv.
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18803'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const same = (got, want, what) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)
}

// Plex: one person, one music library, one playlist whose order the steps change.
const track = (ratingKey, title, parentTitle, grandparentTitle) => ({ ratingKey, title, parentTitle, grandparentTitle })
const tracks = [
  track('omt', 'One More Time', 'Discovery', 'Daft Punk'),
  track('aero', 'Aerodynamic', 'Discovery', 'Daft Punk'),
  track('love', 'Digital Love', 'Discovery', 'Daft Punk'),
  track('born', 'New Born', 'Origin of Symmetry', 'Muse'),
  track('gone', 'Nowhere', 'Nothing', 'Nobody'),
]
let order = ['born', 'gone', 'omt', 'aero']
const list = (Metadata) => ({ MediaContainer: { size: Metadata.length, totalSize: Metadata.length, Metadata } })
const answers = {
  '/api/v2/user': () => ({ uuid: 'u-alex', username: 'alex' }),
  '/api/v2/home/users': () => ({ users: [{ uuid: 'u-alex', title: 'alex', admin: true }] }),
  '/library/sections': () => ({ MediaContainer: { Directory: [{ key: '3', type: 'artist', title: 'Music' }] } }),
  '/library/sections/3/all': () => list(tracks),
  '/library/sections/3/collections': () => list([]),
  '/accounts': () => ({ MediaContainer: { Account: [{ id: 1, name: 'alex' }] } }),
  '/status/sessions/history/all': () => list([]),
  '/playlists': () => list([{ ratingKey: 'p9', title: 'Best of the best', leafCount: order.length }]),
  '/playlists/p9/items': () => list(order.map((ratingKey) => ({ ratingKey }))),
}
const plex = createServer((req, res) => {
  const answer = answers[new URL(req.url, 'http://plex').pathname]
  res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(answer?.() ?? {}))
})
await new Promise((ok) => plex.listen(0, '127.0.0.1', ok))
const plexUrl = `http://127.0.0.1:${plex.address().port}`

const api = await session(base)
const alex = (await api.get('/users')).find((u) => u.username === 'alex')
const connection = await api.post('/integrations', { kind: 'plex', name: 'Claudy', url: plexUrl, secret: 'plex-e2e-token', options: { plex_tv: plexUrl, playlist_keys: [] } })
const copies = async () => (await api.get('/playlists')).filter((p) => p.name === 'Best of the best')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key

  const openCard = async () => {
    await page.goto(`${base}/server/${encodeURIComponent(key)}/settings/connections`)
    await page.getByRole('button', { name: /^Plex/ }).click()
    await page.getByText('Connected to Claudy').waitFor()
  }
  /** Runs `act`, then waits for the sync it started to be done. */
  const synced = async (act) => {
    const before = (await api.get('/integrations')).find((c) => c.id === connection.id).last_sync_at
    // The times are in seconds: a second sync within one would look like the first.
    await page.waitForTimeout(1100)
    await act()
    for (const until = Date.now() + 30_000; Date.now() < until; await page.waitForTimeout(200)) {
      const now = (await api.get('/integrations')).find((c) => c.id === connection.id)
      if (now.last_error) throw new Error(`the sync failed: ${now.last_error}`)
      if (!now.syncing && !now.overriding && now.last_sync_at !== before) return now.last_result.counts
    }
    throw new Error('the sync never ended')
  }
  /** The playlist's titles, as its page lists them. */
  const listed = async (count) => {
    await page.goto(`${base}/playlists`)
    await page.getByRole('link', { name: /Best of the best/ }).first().click()
    const rows = page.getByRole('button', { name: /^Play from here: / })
    await rows.nth(count - 1).waitFor()
    return rows.evaluateAll((all) => all.map((b) => b.getAttribute('aria-label').replace('Play from here: ', '')))
  }

  step('the Plex card: no playlist chosen yet; tick one')
  await openCard()
  await page.getByText('None chosen yet: no playlist comes over.').waitFor()
  const account = page.getByRole('combobox', { name: 'Lithium account for alex' })
  if (!(await account.textContent()).includes(alex.display_name)) throw new Error(`alex isn't mapped to ${alex.display_name}`)
  // Ticked once the server has kept it.
  await page.getByRole('checkbox', { name: /Best of the best/ }).click()
  await page.getByRole('checkbox', { name: /Best of the best/, checked: true }).waitFor()
  await page.getByText('None chosen yet: no playlist comes over.').waitFor({ state: 'hidden' })

  step("Sync now: the copy is in Plex's order, without the track Lithium lacks")
  const first = await synced(() => page.getByRole('button', { name: 'Sync now' }).click())
  same([first['playlist items'], first['playlist items missing']], [3, 1], 'the counts')
  same(await listed(3), ['New Born', 'One More Time', 'Aerodynamic'], 'the copied playlist')

  step('reordered in Plex with a track put in the middle, and a song added in Lithium: the next sync follows, the Lithium one last')
  const [copy] = await copies()
  const found = await api.get('/search?q=Muse')
  const muse = (found.items ?? found).find((i) => i.kind === 'artist')
  const [origin] = await api.get(`/items/${muse.id}/children`)
  const bliss = (await api.get(`/items/${origin.id}/children`)).find((i) => i.title === 'Bliss')
  await api.post(`/playlists/${copy.id}/items`, { item_ids: [bliss.id] })
  order = ['aero', 'love', 'gone', 'born', 'omt']
  await openCard()
  await synced(() => page.getByRole('button', { name: 'Sync now' }).click())
  same(await listed(5), ['Aerodynamic', 'Digital Love', 'New Born', 'One More Time', 'Bliss'], 'the reordered playlist')
  await page.screenshot({ path: `${out}/plex-sync-playlist.png` })

  step('“Override from Plex (Claudy)…”, from the keyboard: the playlist is made again as Plex has it')
  order = ['omt', 'born', 'aero']
  await openCard()
  const override = page.getByRole('button', { name: 'Override from Plex (Claudy)…', exact: true })
  await override.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('alertdialog', { name: 'Replace Lithium’s data with Claudy?' })
  await dialog.getByRole('list', { name: 'What is erased' }).getByText(/1 playlist/).waitFor()
  await page.keyboard.type('Claudy')
  await page.screenshot({ path: `${out}/plex-sync-override.png` })
  await synced(() => dialog.getByRole('button', { name: /^Erase and/ }).click())
  same(await listed(3), ['One More Time', 'New Born', 'Aerodynamic'], 'the playlist after the override')
  if ((await copies()).length !== 1) throw new Error('the playlist is not there once')

  step("an address that doesn't answer: the card says so within 15 s")
  // TEST-NET-1: no machine has this address.
  await api.patch(`/integrations/${connection.id}`, { url: 'http://192.0.2.1:32400' })
  await openCard()
  await page.getByText(/Plex can't be reached/).waitFor({ timeout: 15_000 }).catch(async (e) => {
    await page.screenshot({ path: `${out}/plex-sync-unreachable.png`, fullPage: true })
    throw e
  })
  if (await page.getByText('Reading Plex’s playlists…').isVisible()) throw new Error('the playlists still load')

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  step('done')
} finally {
  await browser.close()
  plex.close()
}
