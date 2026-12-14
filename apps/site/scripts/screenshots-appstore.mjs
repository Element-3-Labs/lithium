// App Store screenshots of the iPhone and iPad app, at the sizes App Store Connect asks for, from
// the demo server the site's device shots use (same library, same album, same rules: README, Screenshots).
// 1. scripts/demo-media.sh <media-dir>
// 2. target/release/lithium-server --data-dir <scratch>/data --port 18900 --ui-dir apps/web/dist
// 3. BASE_URL=… MEDIA_DIR=<media-dir> OUT_DIR=<scratch>/ node scripts/screenshots-devices.mjs   (fills the library)
// 4. BASE_URL=http://localhost:18900 node scripts/screenshots-appstore.mjs
// Writes JPEGs to apps/ios/store/screenshots/ (or OUT_DIR). Only shows what the App Store build has: no
// torrent screens (Discover, Requests, Downloads).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18900'
const out = process.env.OUT_DIR ?? new URL('../../ios/store/screenshots/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const ALBUM = 'The Simple Life'
const user = { username: 'demo', password: 'a long demo password' }
const step = (t) => console.log(`• ${t}`)

// The sizes App Store Connect requires: iPhone 6.3" (1206 × 2622) and iPad 13" (2064 × 2752), upright.
const devices = [
  { name: 'iphone', viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true },
  { name: 'ipad', viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2, isMobile: false },
]

const browser = await chromium.launch({ channel: 'chrome', headless: true })
for (const d of devices) {
  const context = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: true })
  // Search also suggests titles from TVmaze, which aren't credited works.
  await context.route(/tvmaze\.com/, (r) => r.abort())
  const page = await context.newPage()
  await context.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.getElementById('splash')?.remove(); document.head.append(Object.assign(document.createElement('style'), { textContent: '[aria-label$=": open Jobs"] { display: none !important }' })) })) // no splash, no job pills in captures
  let n = 0
  const shoot = async (what) => {
    await page.waitForTimeout(2500)
    const file = `${out}${d.name}-${++n}-${what}.jpg`
    await page.screenshot({ path: file, type: 'jpeg', quality: 90 })
    step(`captured ${file.slice(out.length)}`)
  }
  const closeDialogs = async () => {
    for (let i = 0; i < 3 && (await page.getByRole('dialog').count()); i++) await page.keyboard.press('Escape'), await page.waitForTimeout(400)
  }

  step(`${d.name}: sign in`)
  await page.goto(base + '/login')
  await page.getByLabel('Username').fill(user.username)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'))
  // A set-up app: no "needs fixing" notice nor setup checklist.
  for (const name of [/^Got it/, /close|dismiss|hide/i]) await page.getByRole('button', { name }).first().click({ timeout: 2000 }).catch(() => {})

  step(`${d.name}: the album, playing`)
  await page.goto(`${base}/music`)
  await page.locator('main').getByRole('link', { name: /^Music/ }).first().click()
  await page.locator('main').getByRole('link', { name: /Josh Woodward/ }).first().click()
  await page.locator('main').getByRole('link', { name: /The Simple Life/ }).first().click()
  await page.getByRole('heading', { name: ALBUM }).waitFor()
  await page.getByRole('button', { name: /^Play / }).first().click()
  await page.waitForFunction(() => (document.querySelector('audio')?.duration ?? 0) > 60)
  await page.evaluate(() => (document.querySelector('audio').currentTime = 83))
  // A phone opens the full player on Play; a tablet keeps the music bar.
  const bar = page.getByRole('region', { name: /^Now playing/ })
  if (!(await page.getByRole('dialog').count())) {
    await bar.locator('button[aria-describedby]').click()
    await page.getByRole('dialog').waitFor()
  }
  await shoot('player')
  await page.getByRole('button', { name: 'Lyrics' }).click()
  await page.evaluate(() => (document.querySelector('audio').currentTime = 70))
  await shoot('lyrics')
  await closeDialogs()
  await page.evaluate(() => scrollTo(0, 0))
  await shoot('album')

  step(`${d.name}: Home, the films, a film`)
  // Through the app's own links: a page load would stop the music.
  await page.getByRole('link', { name: 'Home', exact: true }).last().click()
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /^Got it/ }).first().click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(() => scrollTo(0, 0))
  await shoot('home')
  await page.getByRole('link', { name: /^Video$|^Films$/ }).last().click()
  // Home shows Sintel too: wait to leave it.
  await page.waitForURL((u) => u.pathname !== '/')
  // Into Films: the Video hub also lists Discover and Calendar, which the App Store build hides.
  if (new URL(page.url()).pathname === '/video') {
    await page.locator('main').getByRole('link', { name: /^Films/ }).filter({ visible: true }).first().click()
  }
  await page.waitForURL(/\/libraries\//)
  await page.getByRole('heading', { name: 'Films' }).waitFor()
  await shoot('films')
  await page.locator('main').getByRole('link', { name: /Sintel/ }).filter({ visible: true }).first().click()
  await page.getByRole('heading', { name: 'Sintel' }).waitFor()
  await page.evaluate(() => scrollTo(0, 0))
  await shoot('film')
  await context.close()
}
await browser.close()
console.log('done')
