// The splash: the animated logo (muted, 250 px, on black), centered: its first frame, then after 1 s
// it plays, and the splash goes at its end, or once the app is ready if later (8 s at most). Under reduced motion
// it stays on the first frame and goes as soon as the app is ready. The desktop tray's window opens without it.
// Usage: BASE_URL=http://localhost:18880 OUT_DIR=… node tests/e2e/splash.mjs
// The server's owner is `alex` ("a long password").
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18880'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const splash = (page) => page.evaluate(() => {
  const el = document.getElementById('splash')
  if (!el || el.classList.contains('gone')) return null
  const video = el.querySelector('video')
  const box = video.getBoundingClientRect()
  return { width: box.width, centerX: box.x + box.width / 2, centerY: box.y + box.height / 2, muted: video.muted, playing: !video.paused && video.currentTime > 0, ground: getComputedStyle(el).backgroundColor }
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

  const gone = (timeout) => page.waitForFunction(() => !document.getElementById('splash'), null, { timeout })
  const present = () => page.evaluate(() => !!document.getElementById('splash'))

  step('opening the app shows the first frame for 1 s, muted, 250 px, centered, on black')
  let started = Date.now()
  await page.goto(base, { waitUntil: 'commit' })
  await page.waitForFunction(() => document.querySelector('#splash video')?.readyState >= 2)
  const first = await page.evaluate(() => { const v = document.querySelector('#splash video'); return { paused: v.paused, at: v.currentTime, still: getComputedStyle(v).opacity === '0' && document.querySelector('#splash img').currentSrc } })
  if (Date.now() - started < 900 && (!first.paused || first.at > 0)) throw new Error(`the video starts before 1 s: ${JSON.stringify(first)}`)
  if (Date.now() - started < 900 && !String(first.still).endsWith('/splash.jpg')) throw new Error(`the still isn't what shows before the video: ${first.still}`)

  step('then it plays, fading in over the still once it has a frame: never a black flash between them')
  const early = await page.evaluate(() => new Promise((resolve) => {
    const look = () => {
      const v = document.querySelector('#splash video')
      if (getComputedStyle(v).opacity === '0') return requestAnimationFrame(look)
      const img = document.querySelector('#splash img')
      const [a, b] = [v, img].map((el) => el.getBoundingClientRect())
      resolve({ drawn: v.readyState >= 2 && v.currentTime > 0, under: img.complete && a.x === b.x && a.y === b.y && a.width === b.width })
    }
    look()
  }))
  if (!early.drawn || !early.under) throw new Error(`the video shows with no frame, or without the still under it: ${JSON.stringify(early)}`)
  await page.waitForFunction(() => document.querySelector('#splash video')?.currentTime > 0)
  if (Date.now() - started < 1000) throw new Error(`it played after ${Date.now() - started} ms, before 1 s`)
  const seen = await splash(page)
  if (!seen?.playing || !seen.muted) throw new Error(`the logo isn't playing, muted: ${JSON.stringify(seen)}`)
  if (seen.width !== 250) throw new Error(`the logo is ${seen.width}px wide, not 250`)
  if (Math.abs(seen.centerX - 640) > 2 || Math.abs(seen.centerY - 400) > 2) throw new Error(`the logo is off center: ${JSON.stringify(seen)}`)
  if (seen.ground !== 'rgb(0, 0, 0)') throw new Error(`the splash isn't on black: ${seen.ground}`)
  await page.screenshot({ path: `${out}/splash.png` })

  step('the app is ready first: the splash stays until the video has played to its end (1 + 4 s)')
  await page.getByRole('main').waitFor({ state: 'attached' })
  if (!(await present())) throw new Error(`the splash went with the video still playing, after ${Date.now() - started} ms`)
  await gone(7000)
  const playedFor = Date.now() - started
  console.log(`  gone after ${playedFor} ms`)
  if (playedFor < 4900) throw new Error(`the splash went before the video's end: ${playedFor} ms`)
  if (await page.evaluate(() => document.activeElement?.closest('#splash'))) throw new Error('the splash holds the focus')

  step('a slow start (the app ready at 6.5 s): the splash stays after the video until the app is ready')
  // The app's code arrives late: it can't be ready before.
  await page.route('**/assets/*.js', async (route) => { await new Promise((r) => setTimeout(r, 6500)); await route.fallback() })
  started = Date.now()
  await page.goto(base, { waitUntil: 'commit' })
  await page.waitForTimeout(5800)
  if (!(await present())) throw new Error('the splash went before the app was ready')
  await gone(3000)
  console.log(`  gone after ${Date.now() - started} ms`)
  if (Date.now() - started > 8600) throw new Error(`the splash stayed past 8 s: ${Date.now() - started} ms`)
  await page.unroute('**/assets/*.js')

  step("the video doesn't load: the splash goes as soon as the app is ready")
  await page.route('**/splash.mp4', (route) => route.abort())
  started = Date.now()
  await page.goto(base)
  await page.getByRole('main').waitFor()
  await gone(1500)
  console.log(`  gone after ${Date.now() - started} ms`)
  await page.unroute('**/splash.mp4')

  step('the system refuses to play the video (iOS in Low Power Mode): the same animation plays as an image, to its end')
  const saver = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1280, height: 800 } })
  await saver.addInitScript(() => { HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('refused', 'NotAllowedError')) })
  const refused = await saver.newPage()
  started = Date.now()
  await refused.goto(base, { waitUntil: 'commit' })
  await refused.waitForFunction(() => document.querySelector('#splash img[src$=".webp"]')?.getBoundingClientRect().width === 250)
  await refused.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 7000 })
  console.log(`  gone after ${Date.now() - started} ms`)
  if (Date.now() - started < 4900) throw new Error(`the splash went before the animation's end: ${Date.now() - started} ms`)
  await saver.close()

  step('reduced motion: the logo stays still and goes as soon as the app is ready')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  started = Date.now()
  await page.goto(base, { waitUntil: 'commit' })
  await page.waitForFunction(() => document.querySelector('#splash video')?.readyState >= 2 || !document.getElementById('splash'))
  if (await page.evaluate(() => { const v = document.querySelector('#splash video'); return v && !v.paused })) throw new Error('the video plays under reduced motion')
  await page.getByRole('main').waitFor()
  await gone(1500)
  console.log(`  gone after ${Date.now() - started} ms`)
  await page.emulateMedia({ reducedMotion: null })

  step("the desktop tray's window opens without it")
  await page.goto(`${base}/tray`, { waitUntil: 'domcontentloaded' })
  if (await page.evaluate(() => !!document.getElementById('splash'))) throw new Error('the tray window shows the splash')
  step('done')
} finally {
  await browser.close()
}
