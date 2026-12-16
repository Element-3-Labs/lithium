// On a phone, a page's buttons: 3 at most, filling the width, with the "⋯" at the right of the last one's
// line; and a list kept offline still shows its songs' titles. Alex opens an album and a playlist he
// keeps offline, on a phone and on a very small one.
// Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/phone-actions.mjs
// The server has an `alex` owner ("a long password") and a Music library with an album of 2+ tracks.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• [chrome] ${text}`)
const fail = (message) => {
  throw new Error(message)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const call = async (method, path, data) => {
  const r = await page.request.fetch(`${base}/api/v1${path}`, { method, data })
  if (!r.ok()) fail(`${method} ${path}: ${r.status()} ${await r.text()}`)
  return r.status() === 204 ? null : r.json()
}
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
await call('PUT', '/settings/server', { downloads: true })
const music = (await call('GET', '/libraries')).find((l) => l.kind === 'music')
const songs = await call('GET', `/libraries/${music.id}/playable`)
const playlist = await call('POST', '/playlists', { name: 'On the road' })
await call('POST', `/playlists/${playlist.id}/items`, { item_ids: songs.map((s) => s.id) })

/** The header's buttons, in lines: each fills the width, 3 at most, "⋯" last at the right edge. */
async function checkButtons(where, perLine) {
  const header = page.locator('main header').first()
  const row = header.locator('[data-arrival]').first()
  const box = await row.boundingBox()
  const buttons = []
  for (const b of await row.getByRole('button').all()) buttons.push({ name: (await b.getAttribute('aria-label')) ?? (await b.innerText()).trim(), ...(await b.boundingBox()) })
  const lines = []
  for (const b of buttons) {
    const line = lines.find((l) => Math.abs(l[0].y - b.y) < 2)
    if (line) line.push(b)
    else lines.push([b])
  }
  const said = `${where}: ${lines.map((l) => l.map((b) => `${b.name} (x ${Math.round(b.x)}–${Math.round(b.x + b.width)}, y ${Math.round(b.y)})`).join(', ')).join(' / ')}`
  if (buttons.length > 4) fail(`more than 3 buttons and the menu; ${said}`)
  if (lines.map((l) => l.length).join() !== perLine.join()) fail(`lines of ${perLine} wanted; ${said}`)
  for (const line of lines) {
    if (Math.abs(line[0].x - box.x) > 1 || Math.abs(line.at(-1).x + line.at(-1).width - box.x - box.width) > 1) fail(`a line doesn’t fill the width; ${said}`)
  }
  const more = buttons.at(-1)
  if (more.name !== 'More actions' || more.width > 64) fail(`the last isn’t a small “More actions”; ${said}`)
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (wide > 0) fail(`${where}: the page scrolls sideways by ${wide} px`)
}

step('an album: Play, Shuffle and ⋯ on one line')
const key = await page.evaluate(() => fetch('/api/v1/health').then((r) => r.json())).then((h) => h.public_key)
await page.goto(`${base}/title/s-${key}-${songs[0].album_id}`)
await shown(page)
await page.getByRole('button', { name: 'Shuffle', exact: true }).waitFor()
await checkButtons('the album', [3])

step('a playlist kept offline: Play and Shuffle, then its state and ⋯')
await page.goto(`${base}/playlists/${key}/${playlist.id}`)
await shown(page)
await page.getByRole('button', { name: 'Keep offline' }).waitFor()
await checkButtons('the playlist', [2, 2])
await page.getByRole('button', { name: 'Keep offline' }).tap()
await page.getByRole('button', { name: 'Offline: on this device' }).waitFor({ timeout: 60_000 })
await checkButtons('the playlist kept offline', [2, 2])

step('its rows: every title readable, marked offline, with its length')
const rows = page.getByRole('list', { name: 'Playlist' }).locator('li[data-row]')
async function checkRows(least) {
  if ((await rows.count()) !== songs.length) fail(`${await rows.count()} rows for ${songs.length} songs`)
  for (const [i, song] of songs.entries()) {
    const row = rows.nth(i)
    const title = row.getByText(song.title, { exact: true })
    const { width } = await title.evaluate((el) => el.getBoundingClientRect())
    if (width < least) fail(`“${song.title}” has ${Math.round(width)} px`)
    if (!(await row.innerText()).match(/\d:\d\d/)) fail(`“${song.title}” lost its length`)
    if ((await row.getByText('Offline').count()) !== 1) fail(`“${song.title}” isn’t marked offline`)
  }
}
await checkRows(120)
await page.screenshot({ path: `${out}/phone-actions-playlist.png` })

step('the ⋯ opens within the screen')
await page.getByRole('button', { name: 'More actions' }).tap()
const menu = await page.getByRole('menu').boundingBox()
if (menu.x < 0 || menu.x + menu.width > 390) fail(`the menu leaves the screen: ${JSON.stringify(menu)}`)
await page.getByRole('menuitem', { name: 'Add to queue' }).waitFor()
await page.keyboard.press('Escape')
await page.getByRole('menu').waitFor({ state: 'detached' })

step('a very small phone (320 px): the same, titles cut short at worst')
await page.setViewportSize({ width: 320, height: 640 })
// Laid out again before it's measured.
await page.waitForFunction(() => document.querySelector('main header [data-arrival]').getBoundingClientRect().width < 300)
await page.screenshot({ path: `${out}/phone-actions-small.png` })
await checkButtons('the playlist at 320 px', [2, 2])
await checkRows(70)
await page.screenshot({ path: `${out}/phone-actions-small.png` })

step('an album kept offline: its titles too')
await page.goto(`${base}/title/s-${key}-${songs[0].album_id}`)
await shown(page)
const track = page.getByRole('button', { name: `Play ${songs[0].title}`, exact: true })
await track.waitFor()
const width = await track.getByText(songs[0].title, { exact: true }).evaluate((el) => el.getBoundingClientRect().width)
if (width < 90) fail(`the album’s first title has ${Math.round(width)} px`)
// Too narrow for the three: the ⋯ stays beside the last button.
await checkButtons('the album at 320 px', [1, 2])
await page.screenshot({ path: `${out}/phone-actions-album.png` })

step('a computer keeps the words: the state’s pill reads “Offline”, buttons keep their size')
await page.setViewportSize({ width: 1440, height: 900 })
await page.goto(`${base}/playlists/${key}/${playlist.id}`)
await shown(page)
await rows.first().getByText('Offline', { exact: true }).waitFor()
const play = await page.getByRole('button', { name: 'Play', exact: true }).first().boundingBox()
if (play.width > 200) fail(`Play is ${play.width} px wide on a computer`)
await page.screenshot({ path: `${out}/phone-actions-desktop.png` })

if (errors.length) fail(`page errors: ${errors.join(' | ')}`)
await browser.close()
console.log('phone-actions: passed')
