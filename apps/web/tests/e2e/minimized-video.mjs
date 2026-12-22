// A video playing from the queue, closed, plays on small in the bar: its picture and its title open
// it full screen again where it got to, the queue's next video follows in the bar, and the bar's
// close button stops it and clears the queue. With the videos' crossfade on, the outgoing picture
// fades out where it is, small in the bar, not over the whole page.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db CLIPS=…/clips OUT_DIR=… node tests/e2e/minimized-video.mjs
// The server has an `alex` owner account; CLIPS is a folder of two short videos, Clip 1 and Clip 2,
// added as a "Mini clips" library when missing.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const db = process.env.DB
const clips = process.env.CLIPS
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', db, statement]).toString().trim()
const step = (text) => console.log(`• ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const key = (await (await page.request.get(`${base}/api/v1/health`)).json()).public_key
  // A 2-second sound crossfade between videos (read as the next page loads).
  await page.evaluate(() => localStorage.setItem('lithium-crossfade', JSON.stringify({ seconds: 0, albums: true, videos: 2 })))
  let clipsId = sql(`SELECT id FROM libraries WHERE name = 'Mini clips'`)
  if (!clipsId) {
    const made = await page.request.post(`${base}/api/v1/libraries`, { data: { name: 'Mini clips', kind: 'other', folders: [clips] } })
    if (!made.ok()) throw new Error(`clips library: ${made.status()}`)
    clipsId = String((await made.json()).id)
    for (let i = 0; i < 40 && sql(`SELECT count(*) FROM items WHERE library_id = ${clipsId} AND kind = 'video'`) !== '2'; i++) await page.waitForTimeout(500)
  }
  const videoTime = () => page.evaluate(() => document.querySelector('video')?.currentTime ?? -1)
  const playing = (min) => page.waitForFunction((at) => { const v = document.querySelector('video'); return !!v && !v.paused && v.currentTime > at }, min, { timeout: 15000 })

  step('Play the library: the first video plays full screen')
  await page.goto(`${base}/libraries/${key}/${clipsId}`)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.getByRole('dialog', { name: /^Playing Clip 1/ }).waitFor({ timeout: 15000 })
  await playing(0.5)

  step('Close it: it plays on, small in the bar')
  await page.getByRole('button', { name: 'Close player' }).click()
  const bar = page.getByRole('region', { name: /^Playing Clip 1/ })
  await bar.waitFor()
  if (await page.getByRole('dialog', { name: /^Playing/ }).count()) throw new Error('the full player is still open')
  const before = await videoTime()
  await playing(before + 0.5)
  // The page under it works: the library's tiles are there to click.
  await page.getByRole('link', { name: /Clip 2/ }).first().waitFor()
  await page.screenshot({ path: `${out}/minimized-video-bar.png` })

  step('Its picture opens it full screen, where it got to')
  const at = await videoTime()
  await bar.getByRole('button', { name: 'Open Clip 1 full screen' }).click()
  await page.getByRole('dialog', { name: /^Playing Clip 1/ }).waitFor()
  if ((await videoTime()) < at) throw new Error(`the video started again (${await videoTime()} < ${at})`)

  step('Back puts it in the bar again; its title, by keyboard, opens it')
  await page.keyboard.press('Escape')
  await bar.waitFor()
  await bar.getByRole('button', { name: /^Clip 1/ }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: /^Playing Clip 1/ }).waitFor()
  await page.getByRole('button', { name: 'Close player' }).click()

  step('Pause and play from the bar')
  await bar.getByRole('button', { name: 'Pause Clip 1' }).click()
  await page.waitForFunction(() => document.querySelector('video')?.paused)
  await bar.getByRole('button', { name: 'Play Clip 1' }).click()
  await playing(0)

  step('At its end, the next video plays in the bar; the last one fades out there, small')
  const fading = page.locator('[data-video-fading]')
  await fading.waitFor({ state: 'attached', timeout: 20000 })
  const box = await fading.boundingBox()
  if (!box || box.height > 100) throw new Error(`the fading video covers ${box?.width}×${box?.height}, not the bar's picture`)
  const next = page.getByRole('region', { name: /^Playing Clip 2/ })
  await next.waitFor({ timeout: 20000 })
  await playing(0.3)
  if (await page.getByRole('dialog', { name: /^Playing/ }).count()) throw new Error('the next video opened full screen')

  step('The bar’s close button stops it and clears the queue')
  await next.getByRole('button', { name: 'Stop and clear the queue' }).click()
  await next.waitFor({ state: 'detached' })
  if (await page.getByRole('dialog', { name: /^Playing/ }).count()) throw new Error('the full player opened as the bar went')
  await page.waitForFunction(() => !document.querySelector('video'))

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('ok')
} finally {
  await browser.close()
}
