// Haptic feedback: in the Android phone app (a fake `window.lithiumShell`, in Chrome's phone emulation,
// with `navigator.vibrate` counted), pressing a button, a link, a poster or a switch taps once and text
// doesn't; Appearance's Haptic feedback switch is on by default, turned off stops every tap and stays
// off after a reload, and turned on taps once. A TV and a plain browser have no such switch.
// Usage: APP_URL=… SERVER=localhost:18802 BASE_URL=http://localhost:18802 USER_NAME=alex USER_PASSWORD=… OUT=… node tests/e2e/haptics.mjs
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const server = process.env.SERVER ?? 'localhost:18802'
const base = process.env.BASE_URL ?? `http://${server}`
const app = process.env.APP_URL ?? 'http://localhost:4173'
const out = process.env.OUT ?? '.'
const step = (s) => console.log('•', s)
const PHONE = {
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })

/** A page in a new context: in a platform app when `shell` is given (connected and signed in with a token), else served. */
async function open(shell, options) {
  const context = await browser.newContext(options)
  await context.addInitScript((shell) => {
    if (shell) window.lithiumShell = shell
    window.__vibrations = 0
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: () => (window.__vibrations++, true) })
  }, shell)
  const page = await context.newPage()
  if (shell) {
    await page.goto(`${app}/`)
    await page.getByRole('button', { name: /Connect to a server/ }).click()
    await page.getByLabel('Server address').fill(server)
    await page.getByRole('button', { name: 'Connect' }).click()
    await page.getByRole('heading', { name: /^Sign in to / }).waitFor()
    await page.getByLabel('Username').fill(process.env.USER_NAME)
    await page.getByLabel('Password').fill(process.env.USER_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${app}/`)
  } else {
    await page.goto(`${base}/login`)
    await page.getByLabel('Username').fill(process.env.USER_NAME)
    await page.getByLabel('Password').fill(process.env.USER_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.waitForURL(`${base}/`)
  }
  await shown(page)
  return page
}

/** Opens Appearance's Look and feel card. */
async function lookAndFeel(page, origin) {
  await page.goto(`${origin}/settings/appearance`)
  await shown(page)
  const card = page.locator('main').getByRole('button', { name: /^Look and feel/ }).first()
  if ((await card.getAttribute('aria-expanded')) !== 'true') await card.click()
  await page.getByRole('switch', { name: 'Navigation sound' }).waitFor()
}

const page = await open({ platform: 'android', tv: false, form: 'phone' }, PHONE)
const vibrations = () => page.evaluate(() => window.__vibrations)
/** Presses, then checks how many taps it gave. */
async function taps(what, press, expected) {
  const before = await vibrations()
  await press()
  // A tap's click can come a moment after the touch: wait for the taps expected, then a little for any extra.
  await page.waitForFunction((n) => window.__vibrations >= n, before + expected, { timeout: 2000 }).catch(() => {})
  await page.waitForTimeout(300)
  const got = (await vibrations()) - before
  if (got !== expected) throw new Error(`${what}: ${got} taps, expected ${expected}`)
}

step('on by default: a poster, a link and a button each tap once')
await taps('a poster', () => page.locator('[data-media]').first().tap(), 1)
await shown(page)
const tabs = page.getByRole('navigation', { name: 'Main' }).filter({ hasText: 'You' })
await taps('a tab bar link', () => tabs.getByRole('link', { name: 'Home' }).tap(), 1)
await shown(page)
await lookAndFeel(page, app)
const haptics = page.getByRole('switch', { name: 'Haptic feedback' })
if ((await haptics.getAttribute('aria-checked')) !== 'true') throw new Error('Haptic feedback is off by default')
if (!/haptics/.test((await page.locator('main').getByRole('button', { name: /^Look and feel/ }).first().textContent()) ?? '')) throw new Error('the summary doesn’t name haptics')
await taps('a button (the Ratings card)', () => page.locator('main').getByRole('button', { name: /^Ratings/ }).first().tap(), 1)

step('text doesn’t tap')
await taps('a heading', () => page.getByRole('heading', { name: 'Appearance' }).first().tap(), 0)

step('turned off: nothing taps, and it stays off after a reload')
await taps('the switch, turning it off', () => haptics.tap(), 1)
if ((await haptics.getAttribute('aria-checked')) !== 'false') throw new Error('the switch didn’t turn off')
await page.screenshot({ path: `${out}/haptics-off.png` })
await taps('another switch', () => page.getByRole('switch', { name: 'Navigation sound' }).tap(), 0)
await page.getByRole('switch', { name: 'Navigation sound' }).tap() // back as it was
await page.reload()
await lookAndFeel(page, app)
if ((await haptics.getAttribute('aria-checked')) !== 'false') throw new Error('off didn’t last a reload')
await taps('a tab bar link, off', () => tabs.getByRole('link', { name: 'Home' }).tap(), 0)
await shown(page)
await taps('a poster, off', () => page.locator('[data-media]').first().tap(), 0)

step('turned on: one tap at once')
await lookAndFeel(page, app)
await taps('the switch, turning it on', () => haptics.tap(), 1)
await page.context().close()

step('a TV has no Haptic feedback switch')
const tv = await open({ platform: 'android', tv: true }, { viewport: { width: 1920, height: 1080 } })
await lookAndFeel(tv, app)
if (await tv.getByRole('switch', { name: 'Haptic feedback' }).count()) throw new Error('a TV shows Haptic feedback')
await tv.context().close()

step('a phone browser has none either')
const phoneBrowser = await open(null, PHONE)
await lookAndFeel(phoneBrowser, base)
if (await phoneBrowser.getByRole('switch', { name: 'Haptic feedback' }).count()) throw new Error('a browser shows Haptic feedback')
await phoneBrowser.locator('[data-media]').first().tap().catch(() => {})
if (await phoneBrowser.evaluate(() => window.__vibrations)) throw new Error('a browser vibrated')
await phoneBrowser.context().close()

await browser.close()
console.log('✓ haptics')
