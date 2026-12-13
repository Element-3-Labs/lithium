// Remember on this device: a reload brings the song back where it was (paused) and the queue panel
// as it was, saved when the app is put away too; with "Where the song was" off, the song starts over; Back returns to where a page was scrolled.
// Usage: BASE_URL=http://localhost:18802 LIBRARY=Music BROWSERS=chrome OUT_DIR=… node tests/e2e/remember.mjs
// The server has `alex` / "a long password", a music library (LIBRARY) with songs of 10 s or more,
// and enough on Home to scroll.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const library = process.env.LIBRARY ?? 'Music'
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)
await page.evaluate(() => localStorage.removeItem('lithium-remember'))

const bar = page.getByRole('region', { name: /Now playing/ })
const time = () => page.evaluate(() => document.querySelector('audio')?.currentTime ?? -1)

step('a reload brings the song back where it was, paused, with the queue panel open')
await page.getByRole('link', { name: library, exact: true }).click()
await page.waitForURL(/\/libraries\//)
await shown(page)
await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
await page.waitForURL(/\/title\//)
await shown(page)
await page.getByRole('button', { name: 'Play', exact: true }).first().click()
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 1, null, { timeout: 20000 })
const title = await page.evaluate(() => navigator.mediaSession.metadata?.title)
await page.evaluate(() => (document.querySelector('audio').currentTime = 7))
await bar.getByRole('button', { name: 'Queue (Q)' }).click()
await page.getByRole('dialog', { name: 'Queue' }).waitFor()
// Saved every 2 s while it plays.
await page.waitForTimeout(2500)
await page.reload()
await page.waitForSelector('audio', { state: 'attached', timeout: 15000 }).catch(async (e) => {
  await page.screenshot({ path: `${process.env.OUT_DIR ?? '.'}/remember-reload.png` })
  throw e
})
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 6, null, { timeout: 15000 })
if ((await page.evaluate(() => navigator.mediaSession.metadata?.title)) !== title) throw new Error('another song came back')
if (!(await page.evaluate(() => document.querySelector('audio').paused))) throw new Error('the song came back playing')
const back = await time()
if (back < 7 || back > 11) throw new Error(`the song came back at ${back}, not about 9`)
await page.getByRole('dialog', { name: 'Queue' }).waitFor({ timeout: 5000 })
await page.keyboard.press('Escape')
await bar.getByRole('button', { name: /^Play / }).click()
await page.waitForFunction((at) => (document.querySelector('audio')?.currentTime ?? 0) > at + 0.5, back, { timeout: 10000 })

step('paused, it stays paused when the app opens again, even with a key or tap while it loads')
await page.evaluate(() => document.querySelector('audio').pause())
await page.waitForTimeout(2500)
const pausedTitle = await page.evaluate(() => navigator.mediaSession.metadata?.title)
// A slow server: the song's details come late, so the key press below lands while it loads.
await page.route('**/api/v1/items/*', async (route) => (await new Promise((r) => setTimeout(r, 800)), route.fallback()))
await page.reload()
await page.keyboard.press('Shift')
await bar.getByRole('button', { name: /^Play / }).waitFor({ timeout: 15000 })
await page.unroute('**/api/v1/items/*')
for (let i = 0; i < 6; i++) {
  await page.waitForTimeout(500)
  // A song playing (not the pool's silent unlock, a blob), or the bar offering Pause.
  const playing = await page.evaluate(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.src && !a.src.startsWith('blob:')))
  if (playing || (await bar.getByRole('button', { name: /^Pause / }).count())) throw new Error('the paused song started by itself')
}
if ((await page.evaluate(() => navigator.mediaSession.metadata?.title)) !== pausedTitle) throw new Error('another song came back')
await bar.getByRole('button', { name: /^Play / }).click()
await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused), null, { timeout: 10000 })

step('put away, the app saves where the song is: it comes back there even with no pagehide (iOS closes a home-screen app without one)')
await page.evaluate(() => {
  addEventListener('pagehide', (event) => event.stopImmediatePropagation(), { capture: true })
  document.querySelector('audio').pause()
})
// Paused (no more time updates), then two moves: the first is saved, the second (within 2 s) only noted.
await page.waitForTimeout(2500)
await page.evaluate(() => (document.querySelector('audio').currentTime = 3))
await page.waitForTimeout(300)
await page.evaluate(() => (document.querySelector('audio').currentTime = 8))
await page.waitForTimeout(300)
await page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
})
await page.reload()
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 2, null, { timeout: 15000 })
const putAway = await time()
if (putAway < 7.5 || putAway > 8.5) throw new Error(`the song came back at ${putAway}, not 8`)

step('with "Where the song was" off, the song starts over')
await page.goto(`${base}/settings/playback`)
await page.getByRole('button', { name: /^Remember/ }).click()
await page.getByRole('switch', { name: 'Where the song was' }).click()
await page.waitForTimeout(2500)
await page.reload()
await page.waitForSelector('audio', { state: 'attached', timeout: 15000 }).catch(async (e) => {
  await page.screenshot({ path: `${process.env.OUT_DIR ?? '.'}/remember-reload.png` })
  throw e
})
await page.waitForTimeout(1500)
if ((await time()) > 0.5) throw new Error(`the song came back at ${await time()} with the switch off`)
await page.goto(`${base}/settings/playback`)
await page.getByRole('button', { name: /^Remember/ }).click()
await page.getByRole('switch', { name: 'Where the song was' }).click()

step('Back returns to where the page was scrolled')
// Home: its rows of titles make a page long enough to scroll.
await page.goto(base + '/')
await page.locator('main a[href^="/title/"]:not([inert] a)').first().waitFor()
await page.waitForTimeout(1500)
const scrolled = Math.min(1500, await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - 50))
if (scrolled <= 600) throw new Error('Home isn’t long enough to scroll')
await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), scrolled)
await page.waitForTimeout(300)
const at = await page.evaluate(() => scrollY)
await page.evaluate(() => {
  const link = [...document.querySelectorAll('main a[href^="/title/"]:not([inert] a)')].find((a) => a.getBoundingClientRect().top > 0)
  link.click()
})
await page.waitForURL(/\/title\//)
await shown(page)
await page.waitForTimeout(800)
if ((await page.evaluate(() => scrollY)) > 5) throw new Error('a new page didn’t start at the top')
await page.goBack()
await page.waitForFunction((y) => Math.abs(scrollY - y) < 60, at, { timeout: 5000 }).catch(async () => {
  throw new Error(`Back came to ${await page.evaluate(() => scrollY)}, not ${at}`)
})

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log('✓ [chrome] remember')
await browser.close()
