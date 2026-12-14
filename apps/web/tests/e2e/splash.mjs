// The splash: the animated logo (muted, 250 px), centered, from launch until the app shows, never longer than 2 s,
// even when the server is slow to answer. The desktop tray's window opens without it.
// Usage: BASE_URL=http://localhost:18880 OUT_DIR=… node tests/e2e/splash.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const splash = (page) => page.evaluate(() => {
  const el = document.getElementById('splash')
  if (!el || el.classList.contains('gone')) return null
  const video = el.querySelector('video')
  const box = video.getBoundingClientRect()
  return { width: box.width, centerX: box.x + box.width / 2, centerY: box.y + box.height / 2, muted: video.muted, playing: !video.paused && video.currentTime > 0 }
})

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)

  step('opening the app plays the animated logo, muted, 250 px and centered')
  // The server answers slowly: the splash shows meanwhile, but goes at 2 s.
  await page.route('**/api/**', async (route) => { await new Promise((r) => setTimeout(r, 3000)); await route.fallback() })
  const started = Date.now()
  await page.goto(base, { waitUntil: 'commit' })
  await page.waitForFunction(() => document.querySelector('#splash video')?.currentTime > 0)
  const seen = await splash(page)
  if (!seen?.playing || !seen.muted) throw new Error(`the logo isn't playing, muted: ${JSON.stringify(seen)}`)
  if (seen.width !== 250) throw new Error(`the logo is ${seen.width}px wide, not 250`)
  if (Math.abs(seen.centerX - 640) > 2 || Math.abs(seen.centerY - 400) > 2) throw new Error(`the logo is off center: ${JSON.stringify(seen)}`)
  await page.screenshot({ path: `${out}/splash.png` })

  step('a slow server: the splash is gone by 2 s anyway')
  await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 2600 })
  if (Date.now() - started > 2600) throw new Error(`the splash stayed ${Date.now() - started} ms`)
  await page.unroute('**/api/**')

  step('a quick server: the splash goes as soon as the app shows')
  const quick = Date.now()
  await page.goto(base)
  await shown(page)
  await page.getByRole('main').waitFor()
  await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 2600 })
  console.log(`  gone after ${Date.now() - quick} ms`)
  if (await page.evaluate(() => document.activeElement?.closest('#splash'))) throw new Error('the splash holds the focus')

  step("the desktop tray's window opens without it")
  await page.goto(`${base}/tray`, { waitUntil: 'domcontentloaded' })
  if (await page.evaluate(() => !!document.getElementById('splash'))) throw new Error('the tray window shows the splash')
  step('done')
} finally {
  await browser.close()
}
