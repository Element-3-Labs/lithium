// Instant music: the queue's next song is ready before it's needed, and the one just left stays ready
// (Next and Previous sound at once, with no new start, and no spinner while they play), a crossfade overlaps two songs then lets the first go, an album stays gapless, a click while a song plays starts no other player, and a device database that never opens doesn't hold a song.
// Usage: BASE_URL=http://localhost:18802 LIBRARY=Music BROWSERS=chrome OUT_DIR=… node tests/e2e/instant-music.mjs
// The server has `alex` / "a long password" and a music library (LIBRARY) with an album of 2+ songs of 10 s or more.
import { chromium } from 'playwright-core'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const library = process.env.LIBRARY ?? 'Music'
const step = (text) => console.log(`• [chrome] ${text}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const signIn = async (page) => {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
}
await signIn(page)
const starts = []
page.on('request', (r) => /\/files\/\d+\/playback/.test(r.url()) && starts.push(r.url()))
const playing = () => page.evaluate(() => [...document.querySelectorAll('audio')].filter((a) => !a.paused && a.currentTime > 0.02).length)
// Playing on: no spinner on Play (a song continued in an element already playing gets no `playing` event).
const noSpinner = async (when) => {
  await page.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 1.5), null, { timeout: 20000 })
  if (await page.getByRole('region', { name: /Now playing/ }).locator('.animate-spin').count()) throw new Error(`the music bar shows a spinner while the song plays, ${when}`)
}
const playAlbum = async () => {
  await page.getByRole('link', { name: library, exact: true }).click()
  await page.waitForURL(/\/libraries\//)
  await shown(page)
  await page.locator('main a[href^="/title/"]:not([inert] a)').first().click()
  await page.waitForURL(/\/title\//)
  await shown(page)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
}

step('a click while a song plays starts nothing else: macOS would take that player for the song, and say it is paused')
await page.addInitScript(() => {
  window.started = []
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    window.started.push(this.src)
    return play.call(this)
  }
})
await page.reload()
await playAlbum()
// The next song is ready by then: the pool lent two players, which a click used to replace.
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 4, null, { timeout: 20000 })
await page.evaluate(() => (window.started = []))
await page.locator('main').click({ position: { x: 2, y: 2 } })
await page.keyboard.press('Shift')
await page.waitForTimeout(500)
const extra = await page.evaluate(() => window.started)
if (extra.length) throw new Error(`a click while a song plays started ${extra.length} other players: ${extra}`)
if ((await playing()) !== 1) throw new Error('the song no longer plays after a click')

step('Next, once the next song is ready: sound at once, without starting it again')
await playAlbum()
await page.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 4, null, { timeout: 20000 })
const before = starts.length
const at = Date.now()
await page.getByRole('region', { name: /Now playing/ }).getByRole('button', { name: 'Next track' }).click()
await page.waitForFunction(() => { const a = document.querySelector('audio'); return a && !a.paused && a.currentTime > 0.02 && a.currentTime < 2 }, null, { timeout: 20000, polling: 5 })
const took = Date.now() - at
if (took > 500) throw new Error(`Next took ${took} ms`)
if (starts.length !== before) throw new Error(`Next started the song again: ${starts.slice(before)}`)
await noSpinner('after Next')

step('Previous, right after: the song just left plays again at once, from its start')
const beforePrevious = starts.length
const back = Date.now()
await page.getByRole('region', { name: /Now playing/ }).getByRole('button', { name: 'Previous track' }).click()
await page.waitForFunction(() => { const a = document.querySelector('audio'); return a && !a.paused && a.currentTime > 0.02 && a.currentTime < 2 }, null, { timeout: 20000, polling: 5 })
const backTook = Date.now() - back
if (backTook > 500) throw new Error(`Previous took ${backTook} ms`)
if (starts.length !== beforePrevious) throw new Error(`Previous started the song again: ${starts.slice(beforePrevious)}`)
await noSpinner('after Previous')

step('a 3 s crossfade: both songs play together, then the first goes')
await page.evaluate(() => localStorage.setItem('lithium-crossfade', JSON.stringify({ seconds: 3, albums: false })))
await page.reload()
await playAlbum()
let most = 0
for (const end = Date.now() + 20000; Date.now() < end && most < 2; ) {
  most = Math.max(most, await playing())
  await page.waitForTimeout(100)
}
if (most < 2) throw new Error('the songs never overlapped')
await page.waitForTimeout(3500)
if ((await page.evaluate(() => document.querySelectorAll('audio').length)) !== 1) throw new Error('the faded song stayed')
await noSpinner('after a crossfade')

step('within an album, with albums gapless: no overlap')
await page.evaluate(() => localStorage.setItem('lithium-crossfade', JSON.stringify({ seconds: 3, albums: true })))
await page.reload()
await playAlbum()
most = 0
for (const end = Date.now() + 18000; Date.now() < end; ) {
  most = Math.max(most, await playing())
  await page.waitForTimeout(100)
}
if (most > 1) throw new Error('an album song overlapped the next')

step('a device database that never opens (seen on iPhones): the song plays all the same')
{
  const stuck = await browser.newContext()
  await stuck.addInitScript(() => {
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (name, ...rest) {
      return name === 'lithium-offline' ? {} : open.call(this, name, ...rest)
    }
  })
  const other = await stuck.newPage()
  await signIn(other)
  await other.goto(page.url())
  await other.getByRole('button', { name: 'Play', exact: true }).first().click()
  await other.waitForFunction(() => (document.querySelector('audio')?.currentTime ?? 0) > 0.5, null, { timeout: 15000 })
  await stuck.close()
}

if (errors.length) throw new Error(`page errors: ${errors.join(' | ')}`)
console.log('✓ [chrome] instant music')
await browser.close()
