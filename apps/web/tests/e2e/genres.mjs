// Genres being read: the music library's sidebar entry spins ("Reading genres") while its songs wait,
// and stops by itself once they're read.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db LIBRARY=Music OUT_DIR=… node tests/e2e/genres.mjs
// The server has `alex` / "a long password" and a music library (LIBRARY); DB is its database (sqlite3 on the PATH).
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const library = process.env.LIBRARY ?? 'Music'
const out = process.env.OUT_DIR ?? '.'
if (!db) throw new Error('DB is required')
const step = (text) => console.log(`• [chrome] ${text}`)
const sql = (query) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, query], { encoding: 'utf8' }).trim()

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

const id = sql(`SELECT id FROM libraries WHERE name = '${library.replace(/'/g, "''")}'`)
const entry = page.locator(`nav a[href$="/${id}"]`).first()

step('songs waiting for their genre: the library spins')
// As after an update: the library's songs wait to be read (the task sleeps until something wakes it).
sql(`UPDATE items SET genre_pending = 1 WHERE kind = 'track' AND library_id = ${id}`)
await page.reload()
await entry.getByText('Reading genres').waitFor({ state: 'attached', timeout: 10000 })
await page.screenshot({ path: `${out}/genres-spinning.png` })

step('read: the spinner stops by itself')
// A scan wakes the task, which reads the songs and says the library is done.
await page.getByRole('button', { name: /profile, settings and servers/ }).click()
const key = (await page.locator('[role=menu] a[href^="/server/"]').first().getAttribute('href')).split('/')[2]
await page.keyboard.press('Escape')
const scanned = await page.request.post(`${base}/api/v1/libraries/${id}/scan`)
if (!scanned.ok()) throw new Error(`scan: ${scanned.status()} (${key})`)
// (While it scans, the entry says "Scanning files": what counts is that nothing spins in the end.)
for (let i = 0; i < 60 && sql(`SELECT count(*) FROM items WHERE genre_pending != 0 AND library_id = ${id}`) !== '0'; i++) await page.waitForTimeout(500)
if (sql(`SELECT count(*) FROM items WHERE genre_pending != 0 AND library_id = ${id}`) !== '0') throw new Error('songs still waiting')
await entry.locator('.animate-spin').waitFor({ state: 'detached', timeout: 15000 })

console.log('✓ [chrome] genres')
await browser.close()
