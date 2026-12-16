// Music: an album's track rows play and pause in the bar along the bottom, which keeps playing
// across pages; a song's own URL opens its album; music has no "watched"; an album links to its artist.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db BROWSERS=chrome,webkit OUT_DIR=… node tests/e2e/music.mjs
// The server has an `alex` owner account and a Music library with an album of at least 2 tracks.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome,webkit').split(',')
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, statement]).toString().trim()
const [albumId, firstTrack] = sql(
  `SELECT a.id, (SELECT t.id FROM items t WHERE t.parent_id = a.id ORDER BY t.index_number LIMIT 1) FROM items a
   WHERE a.kind = 'album' AND (SELECT count(*) FROM items t WHERE t.parent_id = a.id) >= 2 LIMIT 1`,
).split('|')
const [artistId, artistName] = sql(`SELECT p.id, p.title FROM items a JOIN items p ON p.id = a.parent_id WHERE a.id = ${Number(albumId)}`).split('|')

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers') ?? '[]')[0]?.key)

  step('a song’s own address opens its album')
  // Home's requests finish first: WebKit reports the ones a new page load cancels as errors.
  await page.waitForLoadState('networkidle')
  await page.goto(`${base}/title/s-${key}-${firstTrack}`)
  await page.waitForURL(`${base}/title/s-${key}-${albumId}`)
  await shown(page)
  // The album's own list: "Sounds like" may follow it, once the server has listened to the songs.
  const rows = page.getByRole('list').filter({ has: page.locator('button[aria-pressed]') }).first().locator('button[aria-pressed]')
  await rows.first().waitFor()
  if (await page.getByRole('button', { name: /Mark (un)?watched|Mark all watched/ }).count()) throw new Error('music shows "Mark watched"')
  if (!/\d+:\d\d/.test(await rows.first().innerText())) throw new Error('the track row shows no length')
  const firstRow = await rows.first().innerText()
  if (!/\b(MP3|FLAC|AAC|ALAC|Opus|Vorbis|WAV)\b/.test(firstRow) || /kbps/.test(firstRow)) throw new Error(`the track row should show its format and no bitrate: ${firstRow}`)

  const audio = page.locator('audio')
  const time = () => audio.evaluate((a) => a.currentTime)
  step('the first row plays in the bar')
  const first = rows.nth(0)
  const firstTitle = (await first.getAttribute('aria-label')).replace(/^Play /, '')
  await first.press('Enter')
  const bar = page.getByRole('region', { name: /^Now playing/ })
  await bar.waitFor()
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.5, null, { timeout: 20000 })
  await page.screenshot({ path: `${out}/music-${name}-playing.png` })
  if ((await first.getAttribute('aria-pressed')) !== 'true') throw new Error('the playing row isn’t marked')
  await page
    .getByRole('button', { name: `Pause ${firstTitle}` })
    .first()
    .waitFor()

  step('the same row pauses (Space)')
  await first.focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => document.querySelector('audio')?.paused === true)
  const pausedAt = await time()
  await page.waitForTimeout(700)
  if ((await time()) !== pausedAt) throw new Error('still playing after pause')
  await first.press('Enter')
  await page.waitForFunction(() => document.querySelector('audio')?.paused === false)

  step('another row switches, previous goes back')
  const second = rows.nth(1)
  const secondTitle = (await second.getAttribute('aria-label')).replace(/^(Play|Pause) /, '')
  await second.click()
  await bar.getByText(secondTitle).first().waitFor()
  await bar.getByRole('button', { name: 'Previous track' }).click()
  await bar.getByText(firstTitle).first().waitFor()
  await bar.getByRole('button', { name: 'Next track' }).click()
  await bar.getByText(secondTitle).first().waitFor()
  await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.3, null, { timeout: 20000 })

  step('it keeps playing on another page')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Discover' }).click()
  await page.waitForURL(`${base}/discover`)
  await shown(page)
  const before = await time()
  await page.waitForTimeout(1200)
  if (!((await time()) > before)) throw new Error('music stopped on navigation')
  await bar.getByText(secondTitle).first().waitFor()
  await page.screenshot({ path: `${out}/music-${name}-elsewhere.png` })

  step('closing the bar stops it')
  await bar.getByRole('button', { name: 'Stop and close the player' }).click()
  await bar.waitFor({ state: 'detached' })

  step('the album names its artist, linked to their page')
  await page.goto(`${base}/title/s-${key}-${albumId}`)
  await page.locator('main').getByRole('link', { name: artistName, exact: true }).click()
  await page.waitForURL(`${base}/title/s-${key}-${artistId}`)
  await shown(page)
  await page.getByRole('heading', { level: 1, name: artistName }).waitFor()

  if (errors.length) throw new Error(errors.join('\n'))
  await browser.close()
  console.log(`✓ [${name}] music`)
}

for (const name of browsers) await run(name)
