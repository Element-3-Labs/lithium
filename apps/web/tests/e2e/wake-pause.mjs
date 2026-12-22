// Waking the computer: a song or a film playing when it went to sleep pauses, nothing starts on its
// own right after (headphones reconnecting send "play"), and Play from the person plays again.
// A sleep is faked as macOS shows it to the page: the wall clock jumps, the monotonic one doesn't.
// Usage: BASE_URL=http://localhost:18802 ITEM=<a film's id> OUT_DIR=… node tests/e2e/wake-pause.mjs
// The server has `alex` / "a long password", a music library "Music" and the film ITEM.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const item = process.env.ITEM
const out = process.env.OUT_DIR ?? '.'
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

const playing = (tag) => page.evaluate((tag) => [...document.querySelectorAll(tag)].some((m) => !m.paused), tag)
/** Ten minutes of sleep: the wall clock moves on, the page's monotonic clock doesn't. */
const sleep = () =>
  page.evaluate(() => {
    const now = Date.now
    const skew = 600_000
    Date.now = () => now() + skew
  })

try {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('a song plays; the computer sleeps and wakes: the song is paused')
  await page.getByRole('link', { name: 'Music', exact: true }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
  await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 1), null, { timeout: 20_000 })
  await sleep()
  await page.waitForFunction(() => ![...document.querySelectorAll('audio')].some((a) => !a.paused), null, { timeout: 5_000 })
  const bar = page.getByRole('region', { name: /Now playing/ })
  await bar.getByRole('button', { name: /^Play / }).waitFor()
  await page.screenshot({ path: `${out}/wake-pause-song.png` })

  step('right after waking, a "play" from outside (headphones reconnecting) starts nothing')
  await page.evaluate(() => [...document.querySelectorAll('audio')].find((a) => a.currentTime > 1)?.play().catch(() => {}))
  await page.waitForTimeout(1_000)
  if (await playing('audio')) throw new Error('the song started again on its own after waking')

  step('Play from the person plays again')
  await bar.getByRole('button', { name: /^Play / }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused), null, { timeout: 10_000 })
  await bar.getByRole('button', { name: /^Pause / }).click()

  if (item) {
    step('a film plays; the computer sleeps and wakes: the film is paused')
    const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
    await page.goto(`${base}/title/s-${key}-${item}`)
    await shown(page)
    await page.locator('main').getByRole('button', { name: 'Play', exact: true }).first().click()
    await page.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => !v.paused && v.currentTime > 1), null, { timeout: 30_000 }).catch(async (e) => {
      await page.screenshot({ path: `${out}/wake-pause-film-failed.png` })
      throw e
    })
    await sleep()
    await page.waitForFunction(() => ![...document.querySelectorAll('video')].some((v) => !v.paused), null, { timeout: 5_000 })
    await page.screenshot({ path: `${out}/wake-pause-film.png` })
  }

  if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
  console.log('✓ [chrome] wake pause')
} finally {
  await browser.close()
}
