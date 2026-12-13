// One thing plays at a time: songs left behind (kept in memory for an instant Previous) never play on
// their own, as when the system's media keys or Now Playing start the last element they knew, and
// a video starting pauses the music.
// Usage: BASE_URL=http://localhost:18880 LIBRARY=Music BROWSERS=chrome node tests/e2e/one-at-a-time.mjs
// The server has `alex` / "a long password" and a music library (LIBRARY) with an album of 4+ songs.
import { chromium, webkit } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const library = process.env.LIBRARY ?? 'Music'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')

for (const name of browsers) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  // Every element that ever played, in the page or not; how many play with sound now.
  await page.addInitScript(() => {
    window.__media = new Set()
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      window.__media.add(this)
      return play.call(this)
    }
    window.__playing = () => [...window.__media].filter((m) => !m.paused && !(m.currentSrc || '').startsWith('blob:')).length
  })
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.getByRole('link', { name: library, exact: true }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
  const bar = page.getByRole('region', { name: /Now playing/ })
  await page.waitForFunction(() => window.__playing() === 1, null, { timeout: 20000 })

  step('skipping leaves songs in memory; the system starting them plays nothing more')
  for (let i = 0; i < 2; i++) {
    await page.waitForTimeout(1200)
    await bar.getByRole('button', { name: 'Next track' }).click()
  }
  await page.waitForTimeout(2000)
  const left = await page.evaluate(async () => {
    const kept = [...window.__media].filter((m) => m.paused && m.currentSrc && !m.currentSrc.startsWith('blob:'))
    // What the system's engine does without a handler: plays the last element it knew.
    await Promise.all(kept.map((m) => m.play().catch(() => {})))
    return kept.length
  })
  if (!left) throw new Error('no song was kept in memory to test with')
  await page.waitForTimeout(800)
  const playing = await page.evaluate(() => window.__playing())
  if (playing !== 1) throw new Error(`${playing} songs play at once after the system started ${left} left behind`)

  await browser.close()
}
console.log('one at a time: all good')
