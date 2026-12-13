// Discover in an app built without Lithium's TMDB key: movies come through the server, with the key
// entered in its settings (Posters and info). The key never reaches the browser.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/discover-server-key.mjs
// The UI is built without VITE_TMDB_KEY; the server has a TMDB key and a `rita` user. TMDB is live.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const direct = []
const proxied = []
page.on('request', (r) => {
  if (r.url().includes('api.themoviedb.org')) direct.push(r.url())
  if (r.url().includes('/api/v1/tmdb')) proxied.push(r.url())
})

await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('rita')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

step('Discover → Movies: rows from TMDB, through the server')
await page.goto(`${base}/discover`)
await page.getByRole('region', { name: 'Trending this week' }).waitFor({ timeout: 30000 })
await page.getByRole('navigation', { name: 'Genre' }).waitFor()
if (await page.getByText('Movies need a TMDB key').count()) throw new Error('Discover still asks for a key')
if (direct.length) throw new Error(`the app called TMDB itself: ${direct.length} requests`)
if (!proxied.length) throw new Error('nothing went through the server')
await page.screenshot({ path: `${out}/discover-server-key.png` })

step('a movie’s page opens with its details')
await page.getByRole('region', { name: 'Trending this week' }).locator('a[href^="/title/tmdb-"]').first().click()
await page.waitForURL(/\/title\/tmdb-/)
await shown(page)
await page.getByRole('heading', { level: 1 }).waitFor()
if (await page.getByText('need a TMDB key').count()) throw new Error('movie details ask for a key')

console.log('✓ Discover reads TMDB with the server’s key')
await browser.close()
