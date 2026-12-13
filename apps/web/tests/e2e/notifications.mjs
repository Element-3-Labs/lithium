// System notifications: off until turned on in Settings, then a new song shows one (title, artist ·
// album), only while Lithium isn't in front unless set to Always; each group has its own switch.
// Usage: BASE_URL=http://localhost:18870 LIBRARY=Music BROWSERS=chrome node tests/e2e/notifications.mjs
// The server has `alex` / "a long password" and a music library (LIBRARY) with an album of 2+ songs.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18870'
const library = process.env.LIBRARY ?? 'Music'
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
// The system's notifications, recorded; `__front` stands for whether Lithium is in front.
await context.addInitScript(() => {
  window.__notes = []
  window.__front = true
  class Recorded {
    static permission = 'granted'
    static requestPermission = async () => 'granted'
    constructor(title, options) {
      window.__notes.push({ title, body: options?.body ?? '' })
    }
  }
  window.Notification = Recorded
  document.hasFocus = () => window.__front
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const notes = () => page.evaluate(() => window.__notes)
const waitNote = (title) => page.waitForFunction((t) => window.__notes.some((n) => n.title === t), title, { timeout: 15000 })

await page.goto(`${base}/login`)
await page.getByLabel('Username').fill('alex')
await page.getByLabel('Password').fill('a long password')
await page.getByRole('button', { name: 'Sign in' }).click()
await page.waitForURL(`${base}/`)
await shown(page)

const playAlbum = async () => {
  await page.getByRole('link', { name: library, exact: true }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  // On the library's page, not the one before it (a slow machine still shows Home, whose first title may be a video).
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
}

step('off by default: playing shows nothing')
await page.evaluate(() => (window.__front = false))
await playAlbum()
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.5, null, { timeout: 20000 })
if ((await notes()).length) throw new Error(`notified while off: ${JSON.stringify(await notes())}`)

const settings = async () => {
  await page.getByRole('button', { name: /profile, settings and servers/ }).click()
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: 'Notifications' }).click()
  await page.getByRole('button', { name: /^Pop-ups on this device/ }).click()
  await page.getByRole('switch', { name: 'Show pop-ups', exact: true }).waitFor()
}
const bar = () => page.getByRole('region', { name: /Now playing/ })
const skip = async (name) => {
  await bar().getByRole('button', { name }).click()
  await page.waitForTimeout(800)
}
/** The song in the bar, and its artist · album. */
const playing = async () => ({
  title: (await bar().getAttribute('aria-label')).replace(/^Now playing: /, ''),
  names: (await bar().locator('a:not([aria-hidden])').allTextContents()).join(' · '),
})

step('turned on in Settings: the group switches appear')
await settings()
await page.getByRole('switch', { name: 'Show pop-ups', exact: true }).click()
for (const name of ['Playback', 'Casting']) await page.getByRole('switch', { name, exact: true }).waitFor()

step('a new song, while Lithium is not in front: title and artist · album')
await page.evaluate(() => (window.__front = false))
await skip('Next track')
const song2 = await playing()
await waitNote(song2.title)
const second = (await notes()).filter((n) => n.title === song2.title)
if (second.length !== 1) throw new Error(`${song2.title} notified ${second.length} times`)
if (second[0].body !== song2.names) throw new Error(`body: “${second[0].body}”, not “${song2.names}”`)

step('in front: nothing, unless set to Always')
await page.evaluate(() => {
  window.__front = true
  window.__notes = []
})
await skip('Previous track')
await page.waitForTimeout(1200)
if ((await notes()).length) throw new Error(`notified while in front: ${JSON.stringify(await notes())}`)
await page.getByRole('combobox', { name: 'Show notifications' }).click()
await page.getByRole('option', { name: 'Always' }).click()
await skip('Next track')
await waitNote(song2.title)

step('the Playback switch off: nothing')
await page.getByRole('switch', { name: 'Playback', exact: true }).click()
await page.evaluate(() => (window.__notes = []))
await skip('Previous track')
await page.waitForTimeout(1200)
if ((await notes()).length) throw new Error(`notified with Playback off: ${JSON.stringify(await notes())}`)

if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
await browser.close()
console.log('notifications: all good')
