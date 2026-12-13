// Offline: Alex keeps an album and a clip on this device, waits until they're there, loses the
// network, plays them from the device (no server request), and his progress reaches the server
// once the network is back.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome OUT_DIR=… node tests/e2e/offline.mjs
// The server has an `alex` owner, a Music library with an album, and a Clips library.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, statement]).toString().trim()
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
if (process.env.DEBUG) page.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 200)))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
await page.evaluate(() => fetch('/api/v1/settings/server', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ downloads: true }) }))
await page.reload()

const album = sql(`SELECT id FROM items WHERE kind = 'album' LIMIT 1`)
const clip = sql(`SELECT id FROM items WHERE kind = 'video' AND library_id = (SELECT id FROM libraries WHERE name = 'Clips') ORDER BY title LIMIT 1`)
const titleOf = (id) => page.evaluate(async (id) => (await (await fetch(`/api/v1/items/${id}`)).json()).title, id)
const [albumTitle, clipTitle] = [await titleOf(album), await titleOf(clip)]

step('an album: Keep offline downloads it to this device')
const heading = (title) => page.getByRole('heading', { level: 1, name: title }).waitFor()
await page.goto(`${base}/title/mb-${sql(`SELECT json_extract(external_ids, '$.musicbrainz') FROM items WHERE id = ${album}`)}`)
await heading(albumTitle)
await page.getByRole('button', { name: 'Keep offline' }).click()

step('a clip: its languages, subtitles and quality are asked, then it downloads')
await page.getByRole('link', { name: 'Clips', exact: true }).click()
await page.locator('main a[href^="/title/"]:not([inert] a)', { hasText: clipTitle }).first().click()
await heading(clipTitle)
await page.getByRole('button', { name: 'Keep offline' }).click()
const choices = page.getByRole('dialog', { name: `Keep “${clipTitle}” offline` })
await choices.getByRole('group', { name: 'Audio' }).getByRole('checkbox').first().waitFor()
await page.screenshot({ path: `${out}/offline-choices.png` })
await choices.getByRole('button', { name: 'Keep offline' }).click()

step('the Offline page lists both, until they are on this device')
await page.getByRole('button', { name: /profile, settings and servers/ }).click()
await page.getByRole('menuitem', { name: 'Offline' }).click()
for (const title of [albumTitle, clipTitle]) {
  const row = page.locator('li', { hasText: title })
  await row.getByText(/On this device/).waitFor({ timeout: 60000 })
}
await page.screenshot({ path: `${out}/offline-page.png` })

step('without a network, the clip plays from this device')
const requests = []
page.on('request', (r) => r.url().includes('/playback') && requests.push(r.url()))
await context.setOffline(true)
await page.locator('li', { hasText: clipTitle }).getByRole('button', { name: `Play ${clipTitle}` }).click()
await page.waitForFunction(() => {
  const video = document.querySelector('video')
  return video?.src.startsWith('blob:') && video.currentTime > 0.3
}, null, { timeout: 15000 }).catch(async (e) => {
  await page.screenshot({ path: `${out}/offline-fail.png` })
  console.log(await page.evaluate(() => ({ src: document.querySelector('video')?.src, err: document.querySelector('video')?.error?.message, text: document.querySelector('[role=dialog]')?.textContent?.slice(0, 300) })))
  throw e
})
if (requests.length) throw new Error(`asked the server to play: ${requests}`)
// The controls say it plays from this device.
await page.mouse.move(700, 450)
await page.getByText('Offline', { exact: true }).first().waitFor()
await page.screenshot({ path: `${out}/offline-player.png` })
await page.waitForTimeout(11_000)
await page.keyboard.press('Escape')

step('the album plays from this device too, in the music bar')
await page.locator('li', { hasText: albumTitle }).getByRole('button', { name: `Play ${albumTitle}` }).click()
await page.waitForFunction(() => {
  const audio = document.querySelector('audio')
  return audio?.src.startsWith('blob:') && audio.currentTime > 0.3
}, null, { timeout: 15000 })

step('back online, the progress made offline reaches the server')
await context.setOffline(false)
await page.evaluate(() => dispatchEvent(new Event('online')))
for (let i = 0; i < 40 && sql(`SELECT count(*) FROM plays WHERE item_id = ${clip}`) === '0'; i++) await page.waitForTimeout(500)
if (sql(`SELECT count(*) FROM plays WHERE item_id = ${clip}`) === '0') throw new Error('no play recorded after reconnecting')

step('Remove from this device empties it')
await page.locator('li', { hasText: clipTitle }).getByRole('button', { name: `Remove ${clipTitle} from this device` }).click()
await page.locator('li', { hasText: clipTitle }).waitFor({ state: 'detached' })

step('removed while it downloads, then kept again: no leftovers, the same count')
const albumRow = () => page.locator('li', { hasText: albumTitle })
const albumCount = Number((await albumRow().getByText(/On this device/).textContent()).match(/(\d+) titles?/)?.[1] ?? 1)
await albumRow().getByRole('button', { name: `Remove ${albumTitle} from this device` }).click()
await albumRow().waitFor({ state: 'detached' })
/** The files in this browser's offline storage. */
const opfs = () => page.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('offline', { create: true }); const out = []; for await (const [n] of d) out.push(n); return out })
// Its files go once the removal finishes (leaving the page earlier would cut it short).
for (let i = 0; (await opfs()).length; i++) {
  if (i > 40) throw new Error(`files left after removal: ${await opfs()}`)
  await page.waitForTimeout(250)
}
const albumPage = `${base}/title/mb-${sql(`SELECT json_extract(external_ids, '$.musicbrainz') FROM items WHERE id = ${album}`)}`
/** The device's offline records: `key:state`. */
const records = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('lithium-offline', 1)
        open.onsuccess = () => {
          const all = open.result.transaction('records').objectStore('records').getAll()
          all.onsuccess = () => resolve(all.result.filter((v) => v.state).map((v) => `${v.key}:${v.state}`))
        }
      }),
  )
// Downloads held back, so the removal lands while one runs.
const hold = async (route) => {
  await new Promise((r) => setTimeout(r, 8000))
  await route.continue().catch(() => {})
}
await page.route(/\/api\/v1\/download\//, hold)
await page.goto(albumPage)
await heading(albumTitle)
await page.getByRole('button', { name: 'Keep offline' }).click()
// Saved on the device and on its way (the download itself is held).
for (let i = 0; !(await records()).some((r) => /:(queued|downloading)$/.test(r)); i++) {
  if (i > 120) throw new Error(`the album never started downloading: ${await records()}`)
  await page.waitForTimeout(250)
}
await page.goto(`${base}/offline`)
await albumRow().getByText(/Downloading/).waitFor()
await albumRow().getByRole('button', { name: `Remove ${albumTitle} from this device` }).click()
await albumRow().waitFor({ state: 'detached' })
// Past the held download: the stopped run wrote nothing back.
await page.waitForTimeout(9000)
if (await albumRow().count()) throw new Error('the removed album came back')
const left = await records()
if (left.length) throw new Error(`records left after removing: ${left.join(', ')}`)
await page.unroute(/\/api\/v1\/download\//, hold)
await page.goto(albumPage)
await heading(albumTitle)
await page.getByRole('button', { name: 'Keep offline' }).click()
// Every title of it on the device again.
for (let i = 0; ; i++) {
  const now = await records()
  if (now.length === albumCount && now.every((r) => r.endsWith(':ready'))) break
  if (i > 120) throw new Error(`not kept again: ${now.join(', ')}`)
  await page.waitForTimeout(500)
}
await page.goto(`${base}/offline`)
const status = albumRow().getByText(/On this device/)
await status.waitFor({ timeout: 60000 })
const again = Number((await status.textContent()).match(/(\d+) titles?/)?.[1] ?? 1)
if (again !== albumCount) throw new Error(`kept again with ${again} titles instead of ${albumCount}`)

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log('✓ [chrome] offline')
await browser.close()
