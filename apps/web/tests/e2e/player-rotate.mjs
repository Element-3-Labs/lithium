// A phone turned on its side while a video plays: the video keeps playing (a landscape phone is wider
// than the phone layout, which used to swap the page, and the player with it), then back upright.
// Chrome only. Usage: BASE_URL=http://localhost:18802 OUT_DIR=… node tests/e2e/player-rotate.mjs
// The server has "Breaking Bad" season 1 and an `alex` / "a long password" account.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const playingPast = (page, seconds) =>
  page.waitForFunction((s) => {
    const v = document.querySelector('video')
    return v && !v.paused && v.currentTime > s
  }, seconds, { timeout: 30_000 })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
// An iPhone 14: 390 × 844 upright, 844 wide on its side (over the 768 px phone line).
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

try {
  step('sign in on a phone')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('play an episode')
  await page.goto(`${base}/title/thetvdb-81189~1e1`)
  await page.locator('main').getByRole('button', { name: /^(Resume|Play|From the start)\b/ }).first().click()
  const player = page.getByRole('dialog', { name: /^Playing / })
  await playingPast(page, 1)
  // The same element all along: a page swapped under the player would make a new one.
  await page.evaluate(() => (document.querySelector('video').dataset.rotate = 'kept'))

  for (const [width, height, side] of [[844, 390, 'on its side'], [390, 844, 'upright again']]) {
    step(`turn the phone ${side}: the video keeps playing`)
    const before = await page.evaluate(() => document.querySelector('video').currentTime)
    await page.setViewportSize({ width, height })
    // Past the layout's settling time (250 ms), with room to spare.
    await page.waitForTimeout(1500)
    await player.waitFor({ state: 'visible' })
    await playingPast(page, before + 0.5)
    const kept = await page.evaluate(() => document.querySelector('video')?.dataset.rotate)
    if (kept !== 'kept') throw new Error(`the player was made again ${side}`)
    await page.screenshot({ path: `${out}/player-rotate-${width}x${height}.png` })
  }

  step('closed, the wider layout follows the window again')
  await page.setViewportSize({ width: 844, height: 390 })
  await page.keyboard.press('Escape')
  await player.waitFor({ state: 'hidden' })
  await page.locator('[data-page]').first().waitFor({ state: 'detached', timeout: 5000 })

  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('player-rotate: ok')
} finally {
  await browser.close()
}
