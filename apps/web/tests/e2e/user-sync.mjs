// A person's data on every server they use: the app copies what one server has newer to the others,
// and a server that was off catches up when it's back.
// Usage (through the runner): A_URL, B_URL (both have Breaking Bad's first episode and `alex`), B_DIR
// (B's data folder, to restart it), UI_DIR, OUT_DIR.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { session, startServer } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const A = process.env.A_URL
const B = process.env.B_URL
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const password = 'a long password'
const step = (name) => console.log(`• ${name}`)

/** Waits until `check` returns something truthy (the app syncs a few seconds after a change). */
async function until(what, check, timeout = 90_000) {
  const end = Date.now() + timeout
  for (;;) {
    const value = await check().catch(() => null)
    if (value) return value
    if (Date.now() > end) throw new Error(`timed out: ${what}`)
    await new Promise((r) => setTimeout(r, 1000))
  }
}

/** Breaking Bad's S01E01 on a server. */
async function firstEpisode(api) {
  const found = await api.get('/search?q=Breaking')
  const show = (found.items ?? found).find((i) => i.kind === 'show')
  const season = (await api.get(`/items/${show.id}/children`)).find((s) => s.index_number === 1)
  return (await api.get(`/items/${season.id}/children`)).find((e) => e.index_number === 1)
}
const favoriteIds = async (api) => (await api.get('/playlists/builtin/favorites')).entries.map((e) => e.item_id)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
let restarted = null
try {
  step('sign in to both servers')
  await page.goto(`${A}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${A}/`)
  await shown(page)
  await page.goto(`${A}/connect`)
  await page.getByLabel('Server address').fill(new URL(B).host)
  await page.getByRole('button', { name: 'Connect' }).click()
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${A}/`)
  await shown(page)
  let a = await session(A)
  let b = await session(B)
  const episodeA = await firstEpisode(a)
  const episodeB = await firstEpisode(b)

  step('a language and a Favorite set on one server reach the other')
  await a.patch('/me', { audio_language: 'fre' })
  const favorites = await a.get('/playlists/builtin/favorites')
  await a.post(`/playlists/${favorites.id}/items`, { item_ids: [episodeA.id] })
  await until('the language on B', async () => (await b.get('/me')).audio_language === 'fre')
  await until('the Favorite on B', async () => (await favoriteIds(b)).includes(episodeB.id))

  step('Settings → Servers says both are up to date')
  await page.goto(`${A}/settings/servers`)
  await until('two servers up to date', async () => (await page.getByText('Your data: up to date').count()) === 2)
  await page.screenshot({ path: `${out}/user-sync-servers.png` })

  step('B is off while things change on A')
  const port = new URL(B).port
  const pid = execFileSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN']).toString().trim().split('\n')[0]
  process.kill(Number(pid), 'SIGTERM')
  await until('B down', async () => !(await fetch(`${B}/api/v1/health`).then(() => true, () => false)))
  await a.patch('/me', { audio_language: 'ger' })
  const trip = await a.post('/playlists', { name: 'Road trip' })
  await a.post(`/playlists/${trip.id}/items`, { item_ids: [episodeA.id] })

  step('B is back: it catches up')
  restarted = await startServer(process.env.B_DIR, process.env.UI_DIR, { port: Number(port) })
  b = await session(B)
  await until('the newer language on B', async () => (await b.get('/me')).audio_language === 'ger', 120_000)
  const road = await until('the playlist on B', async () => (await b.get('/playlists')).find((p) => p.name === 'Road trip'))
  const entries = (await b.get(`/playlists/${road.id}`)).entries
  if (!entries.some((e) => e.id === episodeB.id)) throw new Error('the playlist on B lacks the episode')

  step('a change on B reaches A')
  await b.del(`/playlists/${road.id}`)
  a = await session(A)
  await until('the playlist gone from A', async () => !(await a.get('/playlists')).some((p) => p.name === 'Road trip'))
  await page.screenshot({ path: `${out}/user-sync-back.png` })

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('✓ user sync test passed')
} finally {
  await browser.close()
  await restarted?.stop()
}
